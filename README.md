# MedSign Bridge

A Deaf patient signs to a doctor or emergency responder and is understood in
seconds. Sign-Speak's IRIS 5 turns ASL into English text, the patient confirms
every translation before the doctor sees it, and the visit becomes a
structured summary both sides can check. One-tap emergency cards work with no
connection and no AI at all.

Built for the Sign-Speak IRIS 5 Hackathon (submit by 31 Dec 2026, 11:59 PM ET).

Not a medical device. No diagnosis, no medical advice. Not a replacement for
a qualified sign language interpreter. The app says so on screen.

## The problem

Deaf patients often face doctors and emergency staff with no interpreter
available. Writing notes back and forth is slow, and the details that matter
— where it hurts, since when, allergies, medication — get lost. Voice
assistants expect speech, so ASL users are left out. And in a clinic a wrong
translation is not an inconvenience, it is a safety risk. That is why the
patient, not the model, has the final say here.

## How it works

1. **Emergency cards.** One tap shows a large, clear phrase ("I have chest
   pain", "I am allergic to penicillin", "Please type your reply"). These are
   pre-verified text, so there is zero recognition risk, and they work
   offline.
2. **Sign to text.** The patient records with the camera, uploads a clip, or
   pastes a public clip URL. The server calls the Sign-Speak API
   (`iris.5.glance`) and gets English text as timed segments with confidence
   scores. Low-confidence phrases are flagged in red.
3. **Confirm before show.** Nothing reaches the doctor until the patient
   taps "Yes, show this to the doctor". If a phrase looks wrong, they sign
   again.
4. **Doctor reply.** The doctor types; the reply appears in large text for
   the patient and can be spoken aloud for staff.
5. **Visit summary.** Confirmed translations are structured into symptoms,
   body location, duration, allergies and medication. Every item shows the
   exact signed sentence it came from, so mistakes can be caught. Copy or
   print it. This is deterministic keyword structuring, not diagnosis.

## Architecture

```
Browser (static/index.html, app.js, styles.css)
  emergency cards | camera record / clip upload / clip URL
  confirm screen  | doctor reply + speech | visit summary
        |
        |  POST /api/translate   POST /api/summary   GET /api/health
        v
server.py  (Python 3 standard library only, no installs)
  mock mode:  canned labeled sample segments, no key needed
  live mode:  Sign-Speak API, key stays on the server
        |
        v
Sign-Speak API
  v1:     POST /v1/sign/translations  (Bearer key, background job + poll)
  legacy: POST /recognize-sign        (X-api-key, base64 video)
  model:  iris.5.glance (short utterances, best utterance BLEU in docs)
```

The two Sign-Speak APIs accept different keys, so both adapters are included
and selected with `SIGN_SPEAK_API_FLAVOR`. Segment shapes from either API are
normalized to one form (text, start, end, confidence, low-confidence flag);
the legacy log-confidence is converted back to 0-1.

Accessibility is part of the design, not an afterthought: large text, high
contrast, big tap targets, keyboard focus outlines, screen-reader labels and
live regions, and no audio-only signals — every status is also text.

Privacy: signed video goes to the Sign-Speak API only to translate it. This
app stores no video. Server logs record only the mode, model and segment
count, never the key or the video.

## Run it (mock mode, no API key needed)

```bash
python3 server.py
# open http://localhost:8787
```

Mock mode returns sample translations, clearly labeled in the UI banner and
status line, so the full flow can be tried without a key. It is never passed
off as a live translation. Python 3 standard library only, so it runs on a
small machine or Termux.

## Run it live (Sign-Speak API)

```bash
export SIGN_SPEAK_MODE=live
export SIGN_SPEAK_API_KEY=<your key>     # server only, never commit it
export SIGN_SPEAK_API_FLAVOR=v1          # v1 or legacy, matches your key
export SIGN_SPEAK_MODEL=iris.5.glance
python3 server.py
```

In v1 mode the clip is sent as a public URL; in legacy mode a recorded or
uploaded clip is sent directly as base64. The UI supports both and the server
explains the mismatch if you upload a file while in v1 mode.

To host it for judges, bind beyond localhost and put it behind HTTPS (the
camera needs a secure context):

```bash
HOST=0.0.0.0 PORT=8787 python3 server.py
```

Serverless hosts work too: `wsgi.py` exposes the same routes as a WSGI
app (`app` for Vercel, `application` for PythonAnywhere), reading the same
environment variables. On Vercel, import this repo, keep the Python preset,
and set `SIGN_SPEAK_MODE`, `SIGN_SPEAK_API_KEY`, `SIGN_SPEAK_API_FLAVOR`
and `SIGN_SPEAK_MODEL` in the project settings. Deploy in mock mode first
to check the link, then switch the mode to live.

## Tests

```bash
python3 -m unittest discover -s tests -v
```

19 tests cover mock scenarios and low-confidence flagging, summary extraction
with sources and de-duplication, segment normalization for both API shapes
(including legacy log-confidence), junk-input robustness, mock mode
needing no key, and the per-client rate limit returning 429.

## Honest limitations

- **Live v1 path is URL-only.** Three licensed FLEURS-ASL clips were run
  through the live app on 2026-12-22 (see EVALUATION.md): core meaning
  survived in all three, part of every sentence was dropped or distorted,
  and no per-segment confidence was returned. The deployed v1 connection
  accepts a public clip URL only, so camera recording and file upload are
  disabled in that mode; a public URL is a poor fit for private patient
  video, which is stated in the UI. Direct upload needs the legacy flavor.
- **ASL only.** The API recognizes American Sign Language. Pakistani Sign
  Language and other sign languages are not supported, and the app does not
  claim otherwise.
- **Recognition is not perfect.** IRIS 5 benchmarks are strong but not 100%.
  The confirm step and confidence flags exist because of this; they reduce
  risk, they do not remove it.
- **Summary extraction is keyword rules.** It can miss phrasing it does not
  know. Every field links to its source sentence so a human can verify, and
  the confirmed transcript remains the real record.
- **Rate limit is per instance.** `/api/translate` allows 10 requests per
  minute per client address (429 with Retry-After beyond that) so the
  public endpoint cannot drain API credits. The counter is in memory, so
  on serverless hosting each instance counts separately and a burst spread
  across instances may not trip it (verified live 2026-12-25: 12 rapid
  requests stayed under it); it is a brake, not a hard global quota. A
  shared store would be needed for a hard cap.
- **No realtime captions yet.** Live WebRTC translation is a stretch goal;
  this build translates short recorded/uploaded clips.
- **Demo signing footage** must come from a consenting signer or a licensed
  dataset (FLEURS-ASL, CC BY-SA 4.0, with attribution). No footage is bundled
  in this repo.

## Layout

- `server.py` — stdlib HTTP server, mock/live translation, summary rules
- `wsgi.py` — WSGI entrypoint for Vercel and similar hosts
- `static/` — accessible single-page UI
- `tests/` — unit tests
- `.env.example` — configuration template (never commit a real key)
- `LICENSE` — MIT
