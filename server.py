"""MedSign Bridge prototype server.

Zero dependencies, Python 3 standard library only, so it runs on a small
machine and on Termux.

Modes:
  mock  (default)  No API key needed. Returns canned translation segments so
                   the full patient/doctor flow can be tried and demoed.
                   The UI labels this clearly; it is never passed off as a
                   live translation.
  live             Calls the Sign-Speak API with the key from the
                   SIGN_SPEAK_API_KEY environment variable. The key stays on
                   the server and is never sent to the browser.

Live flavours (the two Sign-Speak APIs accept different keys):
  v1      POST https://api.sign-speak.com/v1/sign/translations
          Authorization: Bearer <key>. Background job: 202, then poll.
          Request/response field names follow docs.sign-speak.com and the
          homepage example as read on 2026-12-18. They are UNVERIFIED until
          a real key runs the Quickstart; confirm before the demo.
  legacy  POST https://api.sign-speak.com/recognize-sign
          X-api-key: <key>, base64 video payload, BLOCKING request class.
"""

import base64
import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"
HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8787"))
MAX_BODY_BYTES = 30 * 1024 * 1024  # a short signing clip, base64 included
MODE = os.environ.get("SIGN_SPEAK_MODE", "mock").lower()
FLAVOR = os.environ.get("SIGN_SPEAK_API_FLAVOR", "v1").lower()
MODEL = os.environ.get("SIGN_SPEAK_MODEL", "iris.5.glance")
API_KEY = os.environ.get("SIGN_SPEAK_API_KEY", "")
# Per-client cap on /api/translate so the public endpoint cannot drain
# API credits. In-memory per process: on serverless hosts each instance
# counts separately, so this is a brake, not a hard global quota.
RATE_LIMIT_MAX = int(os.environ.get("RATE_LIMIT_MAX", "10"))
RATE_LIMIT_WINDOW = float(os.environ.get("RATE_LIMIT_WINDOW_SECONDS", "60"))


class RateLimiter:
    """Fixed-window counter keyed by client address."""

    def __init__(self, limit, window):
        self.limit = limit
        self.window = window
        self._hits = {}
        self._lock = threading.Lock()

    def check(self, key, now=None):
        """Return (allowed, retry_after_seconds)."""
        now = time.monotonic() if now is None else now
        with self._lock:
            start, count = self._hits.get(key, (now, 0))
            if now - start >= self.window:
                start, count = now, 0
            if count >= self.limit:
                return False, max(1, int(self.window - (now - start)) + 1)
            self._hits[key] = (start, count + 1)
            return True, 0


TRANSLATE_LIMITER = RateLimiter(RATE_LIMIT_MAX, RATE_LIMIT_WINDOW)

# Mock scenarios: what a signer would have signed, as IRIS-style segments.
# One segment is deliberately low confidence so the confirm flow is visible.
MOCK_SCENARIOS = {
    "chest-pain": [
        {"text": "I have chest pain since this morning.", "start": 0.0, "end": 3.4, "confidence": 0.93},
        {"text": "The pain is on the left side and it is getting worse.", "start": 3.6, "end": 7.8, "confidence": 0.88},
        {"text": "I am allergic to penicillin.", "start": 8.0, "end": 10.6, "confidence": 0.61},
        {"text": "I take medicine for blood pressure every day.", "start": 10.8, "end": 14.2, "confidence": 0.9},
    ],
    "fever": [
        {"text": "I have had a fever for three days.", "start": 0.0, "end": 3.1, "confidence": 0.91},
        {"text": "My throat hurts and I cannot swallow well.", "start": 3.3, "end": 6.9, "confidence": 0.84},
        {"text": "I have asthma and I use an inhaler.", "start": 7.1, "end": 10.0, "confidence": 0.87},
    ],
    "injury": [
        {"text": "I fell yesterday and hurt my right knee.", "start": 0.0, "end": 3.8, "confidence": 0.9},
        {"text": "It is swollen and I cannot walk on it.", "start": 4.0, "end": 7.2, "confidence": 0.86},
    ],
}

LOW_CONFIDENCE = 0.75

# Security headers sent on every response, static and API alike.
# The page loads no external assets, fonts, or trackers, so the CSP can
# stay locked to same-origin; blob: media covers the camera preview.
# Camera is allowed for this origin only; everything else sensitive is off.
SECURITY_HEADERS = {
    "Content-Security-Policy": (
        "default-src 'self'; script-src 'self'; style-src 'self'; "
        "img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; "
        "object-src 'none'; base-uri 'none'; form-action 'self'; "
        "frame-ancestors 'none'"
    ),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": (
        "camera=(self), microphone=(), geolocation=(), payment=(), usb=()"
    ),
}
# API responses can carry patient text, so they are never cached anywhere.
API_CACHE_CONTROL = "no-store"
# Static files revalidate so a redesign is never masked by a stale copy.
STATIC_CACHE_CONTROL = "no-cache"

# Deterministic keyword rules for the visit summary. This is structuring,
# not diagnosis: every field keeps the transcript line it came from so a
# human can check it.
SYMPTOMS = ["chest pain", "pain", "fever", "headache", "dizzy", "nausea",
            "vomiting", "cough", "bleeding", "swollen", "short of breath",
            "cannot breathe", "hurt", "hurts", "burn", "rash"]
LOCATIONS = ["chest", "head", "throat", "stomach", "back", "left side",
             "right side", "arm", "leg", "knee", "shoulder", "neck"]
DURATIONS = ["since this morning", "since yesterday", "for three days",
             "for two days", "for a week", "all day", "last night",
             "this morning", "yesterday"]
ALLERGY_RE = re.compile(r"allergic to ([a-zA-Z][a-zA-Z -]*)", re.IGNORECASE)
MEDICATION_RE = re.compile(
    r"(?:take|taking|use|using) (?:medicine|medication) for ([a-zA-Z][a-zA-Z -]*?)(?: every| daily|\.|$)"
    r"|(?:take|taking|use|using) (?:an? )?([a-zA-Z][a-zA-Z -]*?)(?: every| daily|\.|$)",
    re.IGNORECASE,
)


def build_summary(segments):
    summary = {"symptoms": [], "locations": [], "durations": [],
               "allergies": [], "medication": []}
    seen = set()

    def add(field, value, source):
        key = (field, value.lower())
        # Skip a short hit already covered by a longer one ("pain" inside
        # "chest pain") so the summary stays readable.
        covered = any(
            f == field and value.lower() in existing and value.lower() != existing
            for f, existing in seen
        )
        if key not in seen and not covered:
            seen.add(key)
            summary[field].append({"value": value, "source": source})

    for seg in segments or []:
        if not isinstance(seg, dict):
            continue
        text = seg.get("text")
        if not isinstance(text, str) or not text.strip():
            continue
        low = text.lower()

        def negated(start):
            # A denied finding must not enter the summary as reported:
            # "no chest pain", "not allergic to penicillin". Only look at
            # the few words right before the match, in the same clause.
            before = low[:start].rsplit(".", 1)[-1].rsplit(",", 1)[-1]
            words = before.split()[-4:]
            return any(w in ("no", "not", "never", "without") for w in words)

        for field, words in (("symptoms", SYMPTOMS), ("locations", LOCATIONS),
                             ("durations", DURATIONS)):
            for word in words:
                # Word boundaries so "hurts" does not also count as "hurt"
                # and "headache" does not also count as the location "head"
                # unless the signer actually said the word.
                match = re.search(r"\b" + re.escape(word) + r"\b", low)
                if match and not (field == "symptoms" and negated(match.start())):
                    add(field, word, text)
        match = ALLERGY_RE.search(text)
        if match and not negated(match.start()):
            add("allergies", match.group(1).strip().rstrip("."), text)
        match = MEDICATION_RE.search(text)
        if match and not negated(match.start()):
            value = match.group(1) or match.group(2)
            add("medication", value.strip().rstrip("."), text)
    return summary


def flag_segments(segments):
    for seg in segments:
        confidence = seg.get("confidence")
        # Missing confidence stays unknown (None). It is flagged for a
        # careful check instead of being presented as certain.
        seg["low_confidence"] = confidence is None or confidence < LOW_CONFIDENCE
    return segments


def mock_translate(scenario):
    segments = [dict(s) for s in MOCK_SCENARIOS.get(scenario, MOCK_SCENARIOS["chest-pain"])]
    return flag_segments(segments)


def http_json(url, payload, headers, timeout=120):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST")
    req.add_header("Content-Type", "application/json")
    for name, value in headers.items():
        req.add_header(name, value)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.status, json.loads(resp.read().decode("utf-8") or "{}")


def http_get_json(url, headers, timeout=30):
    req = urllib.request.Request(url, method="GET")
    for name, value in headers.items():
        req.add_header(name, value)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.status, json.loads(resp.read().decode("utf-8") or "{}")


def normalize_segments(raw):
    """Accept the segment shapes seen in the docs and return one shape."""
    segments = []
    for item in raw or []:
        if isinstance(item, list):  # legacy prediction regions nest a list
            segments.extend(normalize_segments(item))
            continue
        if not isinstance(item, dict):
            continue
        text = item.get("text") or item.get("prediction") or ""
        if not text:
            continue
        confidence = item.get("confidence")
        if confidence is not None and confidence < 0:
            # Legacy API reports log-confidence; EXP() recovers 0-1.
            import math
            confidence = math.exp(confidence)
        segments.append({
            "text": text,
            "start": item.get("start", item.get("timestamp_start_sec", 0)),
            "end": item.get("end", item.get("timestamp_end_sec", 0)),
            "confidence": confidence,  # None when the API reports none; never invent 100%
        })
    return flag_segments(segments)


def live_translate_v1(video_url):
    """Docs Quickstart flow: POST returns 202 queued, poll GET until
    status is completed/failed/canceled. Result has text and segments."""
    if not video_url:
        raise ValueError("v1 flow needs a public video URL")
    headers = {"Authorization": "Bearer " + API_KEY}
    status, body = http_json(
        "https://api.sign-speak.com/v1/sign/translations",
        {
            "model": MODEL,
            "input": {"url": video_url},
            "sign_language": "ase",
            "language": "en",
        },
        headers,
    )
    job_url = body.get("url") or (
        "https://api.sign-speak.com/v1/sign/translations/" + str(body.get("id", ""))
    )
    for _ in range(90):
        if body.get("status") in ("completed", "succeeded", "done"):
            break
        if body.get("status") in ("failed", "error", "canceled"):
            raise RuntimeError("Sign-Speak job failed: " + json.dumps(body)[:300])
        time.sleep(2)
        status, body = http_get_json(job_url, headers)
    result = body.get("result") or body
    segments = normalize_segments(result.get("segments") or result.get("prediction"))
    if not segments and result.get("text"):
        segments = normalize_segments([{"text": result["text"]}])
    return segments


def live_translate_legacy(video_base64):
    if not video_base64:
        raise ValueError("legacy flow needs a base64 video payload")
    _, body = http_json(
        "https://api.sign-speak.com/recognize-sign",
        {
            "payload": video_base64,
            "request_class": "BLOCKING",
            "model": MODEL,
            "single_recognition_mode": False,
            "hint": "Patient describing symptoms to a doctor.",
        },
        {"X-api-key": API_KEY},
    )
    return normalize_segments(body.get("prediction"))


def translate(payload):
    if MODE != "live":
        return mock_translate(payload.get("scenario", "chest-pain")), "mock"
    if not API_KEY:
        raise RuntimeError("SIGN_SPEAK_MODE=live but SIGN_SPEAK_API_KEY is not set")
    if FLAVOR != "legacy" and payload.get("video_base64") and not payload.get("video_url"):
        raise ValueError(
            "This server is in v1 mode, which takes a public video URL. "
            "Paste a clip URL, or set SIGN_SPEAK_API_FLAVOR=legacy to upload "
            "a recorded clip directly."
        )
    if FLAVOR == "legacy":
        video = payload.get("video_base64", "")
        if "," in video:  # strip data: URL prefix from the browser
            video = video.split(",", 1)[1]
        try:
            base64.b64decode(video, validate=True)
        except Exception:
            raise ValueError("The uploaded clip could not be read as video data.")
        return live_translate_legacy(video), "live-legacy"
    return live_translate_v1(payload.get("video_url", "")), "live-v1"


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print("%s %s" % (self.command, self.path))

    def send_security_headers(self, cache_control):
        for name, value in SECURITY_HEADERS.items():
            self.send_header(name, value)
        self.send_header("Cache-Control", cache_control)

    def send_json(self, status, obj, extra_headers=None):
        data = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_security_headers(API_CACHE_CONTROL)
        for name, value in (extra_headers or {}).items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self.path = self.path.split("?", 1)[0]
        if self.path == "/api/health":
            self.send_json(200, {"ok": True, "mode": MODE, "flavor": FLAVOR,
                                 "model": MODEL, "key_set": bool(API_KEY)})
            return
        name = "index.html" if self.path in ("/", "") else self.path.lstrip("/")
        target = (STATIC / name).resolve()
        if STATIC.resolve() not in target.parents and target != STATIC.resolve():
            self.send_json(404, {"error": "not found"})
            return
        if not target.is_file():
            self.send_json(404, {"error": "not found"})
            return
        types = {".html": "text/html", ".js": "text/javascript",
                 ".css": "text/css"}
        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", types.get(target.suffix, "text/plain"))
        self.send_security_headers(STATIC_CACHE_CONTROL)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length > MAX_BODY_BYTES:
            self.send_json(413, {"error": "Clip is too large. Keep it under about 20 MB, or use a shorter clip."})
            return
        try:
            payload = json.loads(self.rfile.read(length) or b"{}")
        except json.JSONDecodeError:
            self.send_json(400, {"error": "invalid JSON"})
            return
        if self.path == "/api/translate":
            forwarded = self.headers.get("X-Forwarded-For", "")
            client = forwarded.split(",")[0].strip() or self.client_address[0]
            allowed, retry_after = TRANSLATE_LIMITER.check(client)
            if not allowed:
                self.send_json(429, {"error": "Too many translation requests. Wait a minute and try again. Emergency cards still work."},
                               {"Retry-After": str(retry_after)})
                return
            try:
                segments, source = translate(payload)
            except ValueError as exc:
                # Bad/missing input is the caller's error, not an upstream 502.
                self.send_json(400, {"error": str(exc)})
                return
            except RuntimeError as exc:
                self.send_json(502, {"error": str(exc)})
                return
            except urllib.error.HTTPError as exc:
                self.send_json(502, {"error": "Sign-Speak HTTP %s" % exc.code})
                return
            except (urllib.error.URLError, TimeoutError, OSError):
                self.send_json(502, {"error": "Could not reach the Sign-Speak API. Emergency cards still work."})
                return
            # Log shape only, never the key or the video.
            print("translate source=%s model=%s segments=%d"
                  % (source, MODEL, len(segments)))
            self.send_json(200, {"source": source, "model": MODEL,
                                 "segments": segments,
                                 "summary": build_summary(segments)})
            return
        if self.path == "/api/summary":
            segments = payload.get("segments", [])
            self.send_json(200, {"summary": build_summary(segments)})
            return
        self.send_json(404, {"error": "not found"})


if __name__ == "__main__":
    print("MedSign Bridge on http://%s:%d (mode=%s flavor=%s model=%s)"
          % (HOST, PORT, MODE, FLAVOR, MODEL))
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
