import math

import numpy as np
import pytest

from rehab.angles import FeatureExtractor, OneEuro, joint_angle, trunk_lean
from rehab.config import Config
from rehab.datatypes import PoseFrame
from rehab.landmarks import L_ANKLE, L_HIP, L_KNEE, L_SHOULDER, L_WRIST


def test_right_angle():
    assert joint_angle((0, 0), (1, 0), (1, 1)) == pytest.approx(90)


def test_straight_line():
    assert joint_angle((0, 0), (0, 1), (0, 2)) == pytest.approx(180)


def test_degenerate_is_nan():
    assert math.isnan(joint_angle((1, 1), (1, 1), (2, 2)))


def test_trunk_lean_upright_and_forward():
    assert trunk_lean((100, 0), (100, 100)) == pytest.approx(0)          # shoulder straight above hip
    assert trunk_lean((200, 0), (100, 100)) == pytest.approx(45)


def test_one_euro_smooths_jitter():
    f = OneEuro(min_cutoff=1.0, beta=0.0)
    rng = np.random.default_rng(1)
    raw = 120 + rng.normal(0, 3, 300)
    out = [f(x, i / 30) for i, x in enumerate(raw)]
    assert np.std(out[50:]) < np.std(raw[50:]) / 2


def _pose(points: dict[int, tuple[float, float]], vis: float = 0.9, w=1280, h=720) -> PoseFrame:
    P = np.zeros((33, 2))
    V = np.zeros(33)
    for i, p in points.items():
        P[i] = p
        V[i] = vis
    return PoseFrame(0, 0.0, w, h, P, V)


def test_feature_extractor_standing_side_view():
    pose = _pose({L_SHOULDER: (600, 200), L_HIP: (600, 400), L_KNEE: (600, 550),
                  L_ANKLE: (600, 700), L_WRIST: (620, 230)})
    f = FeatureExtractor(Config()).update(pose, 0, 0.0)
    assert f.valid and f.side == "left"
    assert f.knee == pytest.approx(180)
    assert f.trunk_lean == pytest.approx(0)
    assert f.wrist_ratio < 0.3


def test_feature_extractor_invalid_when_knee_hidden():
    pose = _pose({L_SHOULDER: (600, 200), L_HIP: (600, 400), L_ANKLE: (600, 700)})
    assert not FeatureExtractor(Config()).update(pose, 0, 0.0).valid


def test_far_side_is_drawn_but_not_measured():
    from rehab.landmarks import R_HIP, R_KNEE
    near = {L_SHOULDER: (600, 200), L_HIP: (600, 400), L_KNEE: (600, 550), L_ANKLE: (600, 700)}
    f0 = FeatureExtractor(Config()).update(_pose(near), 0, 0.0)
    pose = _pose(near)
    pose.points[R_HIP], pose.visibility[R_HIP] = (640, 410), 0.4      # weak but drawable
    pose.points[R_KNEE], pose.visibility[R_KNEE] = (700, 520), 0.1    # too weak: skipped
    f = FeatureExtractor(Config()).update(pose, 0, 0.0)
    assert f.side == "left"
    assert f.joints["far_hip"] == (640, 410) and "far_knee" not in f.joints
    assert (f.knee, f.hip, f.trunk_lean) == (f0.knee, f0.hip, f0.trunk_lean)
