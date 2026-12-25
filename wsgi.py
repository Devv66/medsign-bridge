"""WSGI entrypoint for hosts that do not run a long-lived server process.

The standalone server (`python3 server.py`) stays the primary way to run
MedSign Bridge. This module exposes the same routes as a WSGI application
so serverless hosts (Vercel) can serve the UI and API without code changes
elsewhere. Environment variables are read by server.py at import time, so
SIGN_SPEAK_MODE / SIGN_SPEAK_API_KEY set in the host dashboard apply here
exactly as they do for the standalone server. The key never reaches the
browser.
"""

from __future__ import annotations

import json
import urllib.error
from pathlib import Path

from server import (
    API_CACHE_CONTROL,
    FLAVOR,
    MAX_BODY_BYTES,
    MODE,
    MODEL,
    API_KEY,
    SECURITY_HEADERS,
    TRANSLATE_LIMITER,
    STATIC,
    STATIC_CACHE_CONTROL,
    build_summary,
    translate,
)

STATUS_TEXT = {
    200: "200 OK",
    400: "400 Bad Request",
    404: "404 Not Found",
    405: "405 Method Not Allowed",
    413: "413 Payload Too Large",
    429: "429 Too Many Requests",
    502: "502 Bad Gateway",
}

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
}


def _respond(start_response, status, body, content_type, cache_control, extra_headers=None):
    # Same security header set as the standalone server (server.py), so the
    # hosted deployment is never weaker than the local one.
    headers = [
        ("Content-Type", content_type),
        ("Content-Length", str(len(body))),
        ("Cache-Control", cache_control),
    ]
    headers.extend(SECURITY_HEADERS.items())
    headers.extend((extra_headers or {}).items())
    start_response(STATUS_TEXT[status], headers)
    return [body]


def _json(start_response, status, data, extra_headers=None):
    # API responses can carry patient text: never cached anywhere.
    return _respond(
        start_response,
        status,
        json.dumps(data).encode(),
        "application/json",
        API_CACHE_CONTROL,
        extra_headers,
    )


def _static(start_response, path):
    name = "index.html" if path in ("/", "") else path.lstrip("/")
    target = (STATIC / name).resolve()
    if STATIC.resolve() not in target.parents or not target.is_file():
        return _json(start_response, 404, {"error": "not found"})
    return _respond(
        start_response,
        200,
        target.read_bytes(),
        CONTENT_TYPES.get(target.suffix, "text/plain; charset=utf-8"),
        STATIC_CACHE_CONTROL,
    )


def _read_payload(environ):
    try:
        length = int(environ.get("CONTENT_LENGTH") or 0)
    except ValueError:
        length = 0
    if length > MAX_BODY_BYTES:
        return None, 413, {
            "error": "Clip is too large. Keep it under about 20 MB, "
            "or use a shorter clip."
        }
    raw = environ["wsgi.input"].read(length) if length else b"{}"
    try:
        return json.loads(raw or b"{}"), None, None
    except (json.JSONDecodeError, UnicodeDecodeError):
        return None, 400, {"error": "invalid JSON"}


def application(environ, start_response):
    method = environ.get("REQUEST_METHOD", "GET")
    path = environ.get("PATH_INFO", "/")

    if method == "GET" and path == "/api/health":
        return _json(
            start_response,
            200,
            {
                "ok": True,
                "mode": MODE,
                "flavor": FLAVOR,
                "model": MODEL,
                "key_set": bool(API_KEY),
            },
        )

    if method == "GET":
        return _static(start_response, path)

    if method != "POST":
        return _json(start_response, 405, {"error": "method not allowed"})

    payload, error_status, error = _read_payload(environ)
    if error is not None:
        return _json(start_response, error_status, error)

    if path == "/api/translate":
        forwarded = environ.get("HTTP_X_FORWARDED_FOR", "")
        client = forwarded.split(",")[0].strip() or environ.get("REMOTE_ADDR", "unknown")
        allowed, retry_after = TRANSLATE_LIMITER.check(client)
        if not allowed:
            return _json(
                start_response,
                429,
                {"error": "Too many translation requests. Wait a minute and try again. Emergency cards still work."},
                {"Retry-After": str(retry_after)},
            )
        try:
            segments, source = translate(payload)
        except ValueError as exc:
            return _json(start_response, 400, {"error": str(exc)})
        except RuntimeError as exc:
            return _json(start_response, 502, {"error": str(exc)})
        except urllib.error.HTTPError as exc:
            return _json(
                start_response, 502, {"error": "Sign-Speak HTTP %s" % exc.code}
            )
        except (urllib.error.URLError, TimeoutError, OSError):
            return _json(
                start_response,
                502,
                {
                    "error": "Could not reach the Sign-Speak API. "
                    "Emergency cards still work."
                },
            )
        return _json(
            start_response,
            200,
            {
                "source": source,
                "model": MODEL,
                "segments": segments,
                "summary": build_summary(segments),
            },
        )

    if path == "/api/summary":
        return _json(
            start_response,
            200,
            {"summary": build_summary(payload.get("segments", []))},
        )

    return _json(start_response, 404, {"error": "not found"})


# Vercel looks for `app`; PythonAnywhere looks for `application`.
app = application
