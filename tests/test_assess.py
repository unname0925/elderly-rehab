import pytest

from rehab.assess import (ARM_SUPPORT, FAST_LOWERING, INCOMPLETE_STAND, LOW_LEAN, NOT_SEATED,
                          NOT_UPRIGHT, assess)
from rehab.config import RuleConfig, cdc_below_average
from rehab.datatypes import Calibration, RepEvent


def good_rep(**kw) -> RepEvent:
    base = dict(rep_id=1, start_frame=0, end_frame=90, start_t=0, end_t=3, reached_stand=True,
                reached_seat=True, peak_knee=172, peak_hip=170, max_lean_rising=38,
                lean_at_top=5, max_wrist_ratio=0.35, lowering_s=1.2, min_seat_gap=0.01)
    base.update(kw)
    return RepEvent(**base)


CAL = Calibration(sit_knee=95, stand_knee=172, stand_hip=170)


def test_good_rep_is_correct():
    a = assess(good_rep(), RuleConfig(), CAL)
    assert a.correct and a.label == "correct"


@pytest.mark.parametrize("kw, code", [
    (dict(max_wrist_ratio=0.9), ARM_SUPPORT),
    (dict(reached_stand=False, peak_knee=140), INCOMPLETE_STAND),
    (dict(peak_knee=150), INCOMPLETE_STAND),
    (dict(reached_seat=False), NOT_SEATED),
    (dict(min_seat_gap=0.12), NOT_SEATED),
    (dict(lean_at_top=25), NOT_UPRIGHT),
    (dict(max_lean_rising=12), LOW_LEAN),
    (dict(lowering_s=0.4), FAST_LOWERING),
])
def test_each_error(kw, code):
    assert assess(good_rep(**kw), RuleConfig(), CAL).label == code


def test_priority_order():
    a = assess(good_rep(max_wrist_ratio=0.9, lowering_s=0.3), RuleConfig(), CAL)
    assert a.errors == [ARM_SUPPORT, FAST_LOWERING]


def test_test_mode_ignores_speed():
    assert assess(good_rep(lowering_s=0.3), RuleConfig(), CAL, mode="test").correct


def test_calibration_relaxes_full_stand_for_underestimated_knees():
    cal = Calibration(sit_knee=95, stand_knee=163, stand_hip=170)   # MediaPipe reads ~163 when straight
    assert assess(good_rep(peak_knee=160), RuleConfig(), cal).correct
    assert not assess(good_rep(peak_knee=160), RuleConfig(), None).correct


def test_cdc_norms():
    assert cdc_below_average(67, "m", 11) is True
    assert cdc_below_average(67, "m", 12) is False
    assert cdc_below_average(67, "f", 11) is False
    assert cdc_below_average(50, "f", 5) is None


def test_bent_over_at_top_is_not_upright_not_incomplete():
    # Straight knees but trunk bent forward: the hip angle is small because of the bend.
    a = assess(good_rep(peak_knee=178, peak_hip=150, lean_at_top=22), RuleConfig(), CAL)
    assert a.errors == [NOT_UPRIGHT]


def test_bent_knees_are_still_incomplete_even_when_bent_over():
    a = assess(good_rep(peak_knee=150, peak_hip=150, lean_at_top=22), RuleConfig(), CAL)
    assert a.label == INCOMPLETE_STAND


def test_upright_trunk_with_short_hip_is_incomplete():
    assert assess(good_rep(peak_hip=150, lean_at_top=5), RuleConfig(), CAL).label == INCOMPLETE_STAND


def test_thresholds_match_first_recordings():
    # Young member's first clips: correct reps leaned 19-31 deg and lowered in 0.58-0.92 s
    # (between thresholds); deliberate mistakes leaned 3-10 deg / dropped in 0.20-0.28 s.
    r = RuleConfig()
    assert assess(good_rep(max_lean_rising=19, lowering_s=0.58), r, CAL).correct
    assert assess(good_rep(max_lean_rising=10), r, CAL).label == LOW_LEAN
    assert assess(good_rep(lowering_s=0.28), r, CAL).label == FAST_LOWERING
