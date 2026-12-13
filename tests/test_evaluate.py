import evaluate
from helpers import frames, hold, rep


def test_person_of():
    assert evaluate.person_of("p1_low_lean") == "p1"
    assert evaluate.person_of("pX_correct") == "pX"
    assert evaluate.person_of("p12_correct_2") == "p12"
    assert evaluate.person_of("arm_support") is None
    assert evaluate.person_of("demo") is None


def test_error_clips_use_the_same_persons_correct_clip():
    correct = frames(hold(95, 2) + rep() * 3)
    # Never stands up fully: calibrating from this clip alone would call 150 deg "standing".
    partial = frames(hold(95, 2) + rep(stand=150) * 3)
    stems = ["p1_correct", "p1_incomplete_stand", "p2_incomplete_stand", "solo"]
    data = {"p1_correct": correct, "p1_incomplete_stand": partial,
            "p2_incomplete_stand": partial, "solo": partial}

    cal = evaluate.pick_calibrations(stems, data, "person")
    assert cal["p1_incomplete_stand"][1] == "p1_correct"
    assert cal["p1_incomplete_stand"][0].stand_knee > 165
    assert cal["p2_incomplete_stand"][1] == "p2_incomplete_stand"   # no correct clip: fall back
    assert cal["solo"][1] == "solo"

    per_clip = evaluate.pick_calibrations(stems, data, "clip")
    assert per_clip["p1_incomplete_stand"][1] == "p1_incomplete_stand"
    assert per_clip["p1_incomplete_stand"][0].stand_knee < 155


def test_partial_stands_are_caught_with_person_calibration():
    from rehab.config import Config
    cfg = Config()
    correct = frames(hold(95, 2) + rep() * 3)
    partial = frames(hold(95, 2) + rep(stand=150) * 3)
    cal = evaluate.pick_calibrations(["p1_correct", "p1_x"], {"p1_correct": correct, "p1_x": partial},
                                     "person")
    preds, _ = evaluate.score(partial, cal["p1_x"][0], cfg)
    assert len(preds) == 3
    assert all(p["label"] == "incomplete_stand" for p in preds)
