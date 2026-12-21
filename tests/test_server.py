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
