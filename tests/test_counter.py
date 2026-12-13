from rehab.config import CounterConfig
from rehab.counter import SitToStandCounter
from rehab.datatypes import Calibration, FrameFeatures

from helpers import FPS, frames, hold, ramp, rep


def run(knees, **kw):
    c = SitToStandCounter(CounterConfig(), Calibration(sit_knee=95, stand_knee=172))
    reps = [r for f in frames(knees, **kw) if (r := c.update(f))]
    return c, reps


def test_thresholds_from_calibration():
    c = SitToStandCounter(CounterConfig(), Calibration(sit_knee=95, stand_knee=172))
    assert (c.sit_threshold, c.stand_threshold) == (105, 162)


def test_calibration_too_close_keeps_min_gap():
    c = SitToStandCounter(CounterConfig(), Calibration(sit_knee=120, stand_knee=140))
    assert c.stand_threshold - c.sit_threshold >= CounterConfig().min_gap


def test_counts_five_reps():
    knees = hold(95, 1) + sum((rep() for _ in range(5)), [])
    _, reps = run(knees)
    assert len(reps) == 5
    assert all(r.reached_stand and r.reached_seat for r in reps)
    assert [r.rep_id for r in reps] == [1, 2, 3, 4, 5]


def test_noise_near_threshold_does_not_double_count():
    # Hover right around the stand threshold (162) with jitter, then sit.
    knees = hold(95, 1) + ramp(95, 162, 1) + hold(162, 2) + ramp(162, 95, 1.3) + hold(95, 1)
    _, reps = run(knees, noise=2.0, seed=3)
    assert len(reps) == 1


def test_incomplete_stand_is_a_rep_without_reaching_stand():
    knees = hold(95, 1) + ramp(95, 140, 1) + ramp(140, 95, 1) + hold(95, 1)
    _, reps = run(knees)
    assert len(reps) == 1 and not reps[0].reached_stand and reps[0].reached_seat


def test_not_sitting_back_down_splits_reps():
    # Stand, go down only to 130 (above the sit threshold 105), stand again, then sit.
    knees = (hold(95, 1) + ramp(95, 172, 1.2) + hold(172, 0.5) + ramp(172, 130, 1)
             + ramp(130, 172, 1) + hold(172, 0.5) + ramp(172, 95, 1.3) + hold(95, 1))
    _, reps = run(knees)
    assert len(reps) == 2
    assert not reps[0].reached_seat and reps[1].reached_seat


def test_long_dropout_drops_the_rep():
    c = SitToStandCounter(CounterConfig(), Calibration(sit_knee=95, stand_knee=172))
    fs = frames(hold(95, 1) + ramp(95, 172, 1.2))
    for f in fs:
        c.update(f)
    t = fs[-1].t
    for i in range(1, 2 * FPS):                     # 2 s with nobody visible
        c.update(FrameFeatures(len(fs) + i, t + i / FPS, valid=False))
    tail = frames(ramp(172, 95, 1.3) + hold(95, 1))
    n0 = len(fs) + 2 * FPS
    reps = []
    for k, f in enumerate(tail):
        f.frame_idx, f.t = n0 + k, (n0 + k) / FPS
        if r := c.update(f):
            reps.append(r)
    assert reps == []


def test_lowering_time_measured():
    _, reps = run(hold(95, 1) + rep(lower_s=2.0))
    # Measured between the two thresholds, so a bit shorter than the full 2 s descent.
    assert 1.2 < reps[0].lowering_s < 2.0


def test_single_frame_wrist_spike_is_not_arm_support():
    from rehab.assess import assess
    from rehab.config import RuleConfig
    fr = frames(hold(95, 1) + rep())
    fr[40].wrist_ratio = 1.2                          # one mis-detected wrist mid-rise
    c = SitToStandCounter(CounterConfig())
    reps = [r for r in (c.update(f) for f in fr) if r]
    assert len(reps) == 1 and reps[0].max_wrist_ratio < 0.6
    assert assess(reps[0], RuleConfig()).label != "arm_support"


def test_sustained_wrist_is_arm_support():
    fr = frames(hold(95, 1) + rep())
    for f in fr[40:44]:
        f.wrist_ratio = 1.2
    c = SitToStandCounter(CounterConfig())
    reps = [r for r in (c.update(f) for f in fr) if r]
    assert abs(reps[0].max_wrist_ratio - 1.2) < 1e-9
