# Evaluation — measured numbers, honest limits

Run it yourself: `python3 eval/run_eval.py` and
`python3 -m unittest discover -s tests` (12 tests).

## What we measured (22 Dec 2026)

The deterministic code rules we control, on 28 hand-labeled transcript
cases (symptoms, body location, duration, allergies, medication,
including negation cases like "no chest pain" and "not allergic to
penicillin", plus non-medical lines that must produce nothing):

- Summary extraction: 40 of 40 labeled items found, 0 false alarms.
- Negated findings ("no chest pain", "not allergic...") never enter
  the summary as reported findings.
- Low-confidence flagging: every segment under 0.75 confidence is
  flagged for patient review before anything is shown to the doctor;
  segments at or above 0.75 are not flagged.

## Honest limits

- The labeled set is small (28 cases) and written by the author. It
  proves the rules behave as designed on these cases, not that summary
  extraction is clinically complete. Keyword rules will miss phrasings
  outside the list; that is why every summary item keeps the signed
  sentence it came from, and the confirmed transcript stays the record.
- This does not measure Sign-Speak translation accuracy. Model quality
  numbers are Sign-Speak's own (IRIS 5 glance: short-utterance BLEURT
  79.9 in their docs). Live-clip accuracy against reference text will
  be measured once the API key is live, using licensed ASL clips with
  known reference sentences, and reported here either way.
- MedSign Bridge is a communication aid, not a medical device. It
  makes no diagnosis and does not replace a qualified interpreter.

## Privacy design

- Emergency cards work offline with no AI and no connection.
- Signed video goes from the browser to our small server to the
  Sign-Speak API for translation only. The server stores no video,
  transcript, or summary, and logs only mode/model/segment count.
- The API key lives in a server environment variable, never in the
  browser, the repo, or this document.
- Nothing reaches the doctor's screen until the patient confirms the
  translation; low-confidence phrases are marked for re-checking.
- "Clear everything" wipes the visit from the page immediately.

## Live clip test (22 Dec 2026)

One licensed ASL clip through the live app (mode live, iris.5.glance):
FLEURS-ASL (Google, CC BY-SA 4.0), 9.8 seconds.

- Reference: "MS is a disease that affects the central nervous system,
  which is made up of the brain, the spinal cord and the optic nerve."
- Live output, 1 segment (0.375s-4.171s): "The MS is affecting the
  surface of the CNS."
- Honest read: the core meaning survived (MS affecting the CNS) but
  the second half (brain, spinal cord, optic nerve) was dropped and
  "surface" is wrong. Word overlap with the reference is 4 of 24
  reference words. One clip is not an accuracy measure; it shows why
  the patient confirm step exists before anything reaches the doctor.
- The API returned no per-segment confidence for this job, so the
  low-confidence flag had nothing to judge. Reported as-is.
