"""Measured evaluation of the deterministic parts of MedSign Bridge.

This evaluates only the code rules we control: visit-summary extraction
from confirmed transcript lines, and low-confidence flagging. It does NOT
measure Sign-Speak translation accuracy and makes no clinical claim.
Translation quality numbers come from the Sign-Speak model documentation
(IRIS 5) and, once a key is live, from signed-clip runs against reference
text (see EVALUATION.md).
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import server

# Each case: transcript lines a patient confirmed, and the summary fields a
# human reviewer marked as present. Fields not listed must stay empty:
# inventing a symptom, allergy, or medication is counted as a false alarm.
CASES = [
    (["I have chest pain since this morning."],
     {"symptoms": ["chest pain"], "locations": ["chest"],
      "durations": ["since this morning"]}),
    (["I have had a fever for three days."],
     {"symptoms": ["fever"], "durations": ["for three days"]}),
    (["I am allergic to penicillin."],
     {"allergies": ["penicillin"]}),
    (["I take medicine for blood pressure every day."],
     {"medication": ["blood pressure"]}),
    (["My throat hurts and I cannot swallow well."],
     {"symptoms": ["hurts"], "locations": ["throat"]}),
    (["I fell yesterday and hurt my right knee."],
     {"symptoms": ["hurt"], "locations": ["knee"],
      "durations": ["yesterday"]}),
    (["It is swollen and I cannot walk on it."],
     {"symptoms": ["swollen"]}),
    (["I feel dizzy and I have a headache."],
     {"symptoms": ["dizzy", "headache"]}),
    (["I have been vomiting all day."],
     {"symptoms": ["vomiting"], "durations": ["all day"]}),
    (["I am short of breath since last night."],
     {"symptoms": ["short of breath"], "durations": ["last night"]}),
    (["There is bleeding from my arm."],
     {"symptoms": ["bleeding"], "locations": ["arm"]}),
    (["I have a rash on my neck and shoulder."],
     {"symptoms": ["rash"], "locations": ["neck", "shoulder"]}),
    (["I use an inhaler every day."],
     {"medication": ["inhaler"]}),
    (["I am allergic to peanuts and shellfish."],
     {"allergies": ["peanuts and shellfish"]}),
    (["My stomach hurts since yesterday."],
     {"symptoms": ["hurts"], "locations": ["stomach"],
      "durations": ["since yesterday"]}),
    (["I have a cough for a week."],
     {"symptoms": ["cough"], "durations": ["for a week"]}),
    (["The pain is on the left side."],
     {"symptoms": ["pain"], "locations": ["left side"]}),
    (["I cannot breathe well."],
     {"symptoms": ["cannot breathe"]}),
    (["I burned my hand. It is a burn on my arm."],
     {"symptoms": ["burn"], "locations": ["arm"]}),
    (["I feel nausea since this morning."],
     {"symptoms": ["nausea"], "durations": ["since this morning"]}),
    # Negation cases: a denied symptom or allergy must not enter the
    # summary as if the patient reported it.
    (["I have no chest pain."], {"locations": ["chest"]}),
    (["I am not allergic to penicillin."], {}),
    (["No fever since yesterday."],
     {"durations": ["since yesterday"]}),
    (["I do not take medicine for blood pressure."], {}),
    # Negative cases: nothing medical to extract. Any field filled here is
    # a false alarm, the failure mode that matters most in a clinic.
    (["Hello, thank you for seeing me today."], {}),
    (["My name is Ahmed and I am twenty five years old."], {}),
    (["I came with my sister. She is waiting outside."], {}),
    (["Please write it down for me."], {}),
]

FIELDS = ["symptoms", "locations", "durations", "allergies", "medication"]


def run():
    per_field = {f: {"hit": 0, "miss": 0, "false_alarm": 0} for f in FIELDS}
    for lines, expected in CASES:
        segments = [{"text": t, "confidence": 0.9} for t in lines]
        summary = server.build_summary(segments)
        for field in FIELDS:
            got = [i["value"].lower() for i in summary[field]]
            want = [v.lower() for v in expected.get(field, [])]
            for value in want:
                if value in got:
                    per_field[field]["hit"] += 1
                else:
                    per_field[field]["miss"] += 1
            for value in got:
                if value not in want:
                    per_field[field]["false_alarm"] += 1
    total_hit = sum(v["hit"] for v in per_field.values())
    total_miss = sum(v["miss"] for v in per_field.values())
    total_false = sum(v["false_alarm"] for v in per_field.values())
    print("Summary extraction evaluation (%d labeled cases)" % len(CASES))
    for field in FIELDS:
        v = per_field[field]
        print("  %-12s found %d, missed %d, false alarms %d"
              % (field, v["hit"], v["miss"], v["false_alarm"]))
    print("  TOTAL        found %d of %d labeled items, false alarms %d"
          % (total_hit, total_hit + total_miss, total_false))

    # Low-confidence flagging: every segment under the threshold must be
    # flagged for patient review, none at or above it.
    probes = [0.4, 0.61, 0.74, 0.75, 0.88, 0.99]
    segments = server.flag_segments(
        [{"text": "x", "confidence": c} for c in probes])
    flagged = [s["confidence"] for s in segments if s["low_confidence"]]
    expected_flagged = [c for c in probes if c < server.LOW_CONFIDENCE]
    print("Low-confidence flagging: flagged %s, expected %s, %s"
          % (flagged, expected_flagged,
             "OK" if flagged == expected_flagged else "MISMATCH"))
    return total_hit, total_miss, total_false, flagged == expected_flagged


if __name__ == "__main__":
    hit, miss, false_alarms, flag_ok = run()
    sys.exit(0 if flag_ok else 1)
