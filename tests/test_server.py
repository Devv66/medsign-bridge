import math
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import server


class MockTranslateTests(unittest.TestCase):
    def test_known_scenario_segments_and_low_confidence_flag(self):
        segments = server.mock_translate("chest-pain")
        self.assertEqual(len(segments), 4)
        low = [s for s in segments if s["low_confidence"]]
        self.assertEqual(len(low), 1)
        self.assertIn("penicillin", low[0]["text"])

    def test_unknown_scenario_falls_back(self):
        self.assertTrue(server.mock_translate("nope"))


class SummaryTests(unittest.TestCase):
    def test_summary_extracts_fields_with_sources(self):
        summary = server.build_summary(server.mock_translate("chest-pain"))
        self.assertIn("chest pain", [i["value"] for i in summary["symptoms"]])
        self.assertIn("left side", [i["value"] for i in summary["locations"]])
        self.assertIn("penicillin", [i["value"] for i in summary["allergies"]])
        self.assertTrue(summary["medication"])
        for items in summary.values():
            for item in items:
                self.assertTrue(item["source"])

    def test_summary_dedupes(self):
        seg = [{"text": "I have a fever. The fever is bad.", "confidence": 0.9}]
        summary = server.build_summary(seg)
        self.assertEqual(len(summary["symptoms"]), 1)


class NormalizeTests(unittest.TestCase):
    def test_legacy_log_confidence_and_nested_prediction(self):
        raw = [[{"prediction": "I have a fever.",
                 "timestamp_start_sec": 0.0, "timestamp_end_sec": 2.0,
                 "confidence": math.log(0.8)}]]
        segments = server.normalize_segments(raw)
        self.assertEqual(len(segments), 1)
        self.assertAlmostEqual(segments[0]["confidence"], 0.8, places=6)
        self.assertFalse(segments[0]["low_confidence"])

    def test_missing_confidence_stays_unknown_not_100_percent(self):
        segments = server.normalize_segments(
            [{"text": "Hello.", "start": 0, "end": 1}])
        self.assertIsNone(segments[0]["confidence"])
        self.assertTrue(segments[0]["low_confidence"])

    def test_v1_segment_shape(self):
        raw = [{"text": "Hello.", "start": 0, "end": 1, "confidence": 0.5}]
        segments = server.normalize_segments(raw)
        self.assertTrue(segments[0]["low_confidence"])


class TranslateModeTests(unittest.TestCase):
    def test_mock_mode_needs_no_key(self):
        segments, source = server.translate({"scenario": "fever"})
        self.assertEqual(source, "mock")
        self.assertTrue(segments)


if __name__ == "__main__":
    unittest.main()


class SafetyRuleTests(unittest.TestCase):
    def test_negated_findings_stay_out_of_summary(self):
        for text in ("I have no chest pain.",
                     "I am not allergic to penicillin.",
                     "No fever since yesterday.",
                     "I do not take medicine for blood pressure."):
            summary = server.build_summary([{"text": text, "confidence": 0.9}])
            self.assertEqual(summary["symptoms"], [], text)
            self.assertEqual(summary["allergies"], [], text)
            self.assertEqual(summary["medication"], [], text)

    def test_word_boundaries_do_not_double_count(self):
        summary = server.build_summary(
            [{"text": "My throat hurts.", "confidence": 0.9}])
        self.assertEqual([i["value"] for i in summary["symptoms"]], ["hurts"])

    def test_low_confidence_threshold(self):
        segments = server.flag_segments(
            [{"text": "x", "confidence": c} for c in (0.61, 0.75, 0.9)])
        self.assertEqual([s["low_confidence"] for s in segments],
                         [True, False, False])


class RobustnessTests(unittest.TestCase):
    def test_summary_ignores_bad_segments(self):
        summary = server.build_summary([None, {}, {"text": 3}, {"text": "I have a fever."}])
        self.assertEqual([i["value"] for i in summary["symptoms"]], ["fever"])

    def test_normalize_empty_and_junk(self):
        self.assertEqual(server.normalize_segments(None), [])
        self.assertEqual(server.normalize_segments([None, "x", {"text": ""}]), [])


class SecurityHeaderTests(unittest.TestCase):
    """Every response, static or API, carries the security header set;
    API responses are never cached (they can carry patient text)."""

    def _wsgi_get(self, path):
        import io
        import wsgi

        captured = {}

        def start_response(status, headers):
            captured["status"] = status
            captured["headers"] = dict(headers)

        environ = {
            "REQUEST_METHOD": "GET",
            "PATH_INFO": path,
            "CONTENT_LENGTH": "0",
            "wsgi.input": io.BytesIO(b""),
        }
        body = b"".join(wsgi.application(environ, start_response))
        return captured["status"], captured["headers"], body

    def test_api_health_headers_and_no_store(self):
        status, headers, _ = self._wsgi_get("/api/health")
        self.assertEqual(status, "200 OK")
        self.assertEqual(headers["Cache-Control"], "no-store")
        self.assertEqual(headers["X-Content-Type-Options"], "nosniff")
        self.assertEqual(headers["Referrer-Policy"], "no-referrer")
        self.assertIn("camera=(self)", headers["Permissions-Policy"])
        self.assertIn("default-src 'self'", headers["Content-Security-Policy"])
        self.assertIn("frame-ancestors 'none'", headers["Content-Security-Policy"])

    def test_static_page_headers(self):
        status, headers, body = self._wsgi_get("/")
        self.assertEqual(status, "200 OK")
        self.assertEqual(headers["Cache-Control"], "no-cache")
        self.assertIn("script-src 'self'", headers["Content-Security-Policy"])
        self.assertIn(b"MedSign Bridge", body)

    def test_server_and_wsgi_share_header_set(self):
        # wsgi.py imports the constants from server.py, so the hosted and
        # standalone deployments cannot drift apart.
        import wsgi

        self.assertIs(wsgi.SECURITY_HEADERS, server.SECURITY_HEADERS)
        self.assertEqual(server.API_CACHE_CONTROL, "no-store")


class RateLimitTests(unittest.TestCase):
    def test_allows_up_to_limit_then_blocks_with_retry_after(self):
        limiter = server.RateLimiter(limit=3, window=60)
        for _ in range(3):
            allowed, _ = limiter.check("1.2.3.4", now=100.0)
            self.assertTrue(allowed)
        allowed, retry_after = limiter.check("1.2.3.4", now=100.0)
        self.assertFalse(allowed)
        self.assertGreater(retry_after, 0)
        self.assertLessEqual(retry_after, 61)

    def test_window_resets_and_clients_are_isolated(self):
        limiter = server.RateLimiter(limit=1, window=60)
        self.assertTrue(limiter.check("a", now=0.0)[0])
        self.assertFalse(limiter.check("a", now=10.0)[0])
        self.assertTrue(limiter.check("b", now=10.0)[0])
        self.assertTrue(limiter.check("a", now=61.0)[0])

    def test_wsgi_translate_returns_429_when_over_limit(self):
        import io
        import wsgi

        original = wsgi.TRANSLATE_LIMITER
        wsgi.TRANSLATE_LIMITER = server.RateLimiter(limit=0, window=60)
        try:
            captured = {}

            def start_response(status, headers):
                captured["status"] = status
                captured["headers"] = dict(headers)

            body = b'{"scenario": "fever"}'
            environ = {
                "REQUEST_METHOD": "POST",
                "PATH_INFO": "/api/translate",
                "CONTENT_LENGTH": str(len(body)),
                "REMOTE_ADDR": "203.0.113.9",
                "wsgi.input": io.BytesIO(body),
            }
            payload = b"".join(wsgi.application(environ, start_response))
        finally:
            wsgi.TRANSLATE_LIMITER = original
        self.assertEqual(captured["status"], "429 Too Many Requests")
        self.assertIn("Retry-After", captured["headers"])
        self.assertIn(b"Too many", payload)
