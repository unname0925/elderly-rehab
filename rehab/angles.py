"""Step 4: joint angles from landmarks, plus One Euro smoothing.

theta = arccos( BA . BC / (|BA| |BC|) ), computed on PIXEL coordinates (x, y only;
MediaPipe's z is too noisy from a single camera).
"""
import math

import numpy as np

from .config import Config
from .datatypes import FrameFeatures, PoseFrame
from .landmarks import NOSE, SIDE_IDX, SidePicker


def joint_angle(a, b, c) -> float:
    """Angle ABC at vertex b in degrees, in [0, 180]."""
    ba = np.subtract(a, b, dtype=np.float64)
    bc = np.subtract(c, b, dtype=np.float64)
    denom = np.linalg.norm(ba) * np.linalg.norm(bc)
    if denom < 1e-9:
        return float("nan")
    cos = np.dot(ba, bc) / denom
    return float(np.degrees(np.arccos(np.clip(cos, -1.0, 1.0))))


def trunk_lean(shoulder, hip) -> float:
    """Angle between the hip->shoulder line and vertical, degrees (0 = upright).

    Image y grows downward, so 'up' is (0, -1)."""
    v = np.subtract(shoulder, hip, dtype=np.float64)
    n = np.linalg.norm(v)
    if n < 1e-9:
        return float("nan")
    return float(np.degrees(np.arccos(np.clip(-v[1] / n, -1.0, 1.0))))


class OneEuro:
    """One Euro filter (Casiez et al. 2012): little lag when moving, little jitter when still."""

    def __init__(self, min_cutoff: float = 1.0, beta: float = 0.02, d_cutoff: float = 1.0):
        self.min_cutoff, self.beta, self.d_cutoff = min_cutoff, beta, d_cutoff
        self.reset()

    def reset(self) -> None:
        self.x: float | None = None
        self.dx = 0.0
        self.t: float | None = None

    @staticmethod
    def _alpha(cutoff: float, dt: float) -> float:
        r = 2 * math.pi * cutoff * dt
        return r / (r + 1)

    def __call__(self, x: float, t: float) -> float:
        if self.x is None or self.t is None:
            self.x, self.t = x, t
            return x
        dt = max(t - self.t, 1e-3)
        self.t = t
        dx = (x - self.x) / dt
        self.dx += self._alpha(self.d_cutoff, dt) * (dx - self.dx)
        cutoff = self.min_cutoff + self.beta * abs(self.dx)
        self.x += self._alpha(cutoff, dt) * (x - self.x)
        return self.x


class FeatureExtractor:
    """PoseFrame (or None) -> FrameFeatures for the side facing the camera."""

    def __init__(self, cfg: Config):
        self.vis = cfg.pose.visibility_valid
        self.far_vis = cfg.pose.far_side_visibility
        self.side_picker = SidePicker(cfg.pose.side_switch_margin)
        s = cfg.smoothing
        self.filters = {k: OneEuro(s.min_cutoff, s.beta, s.d_cutoff)
                        for k in ("knee", "hip", "trunk")}

    def _reset_filters(self) -> None:
        for f in self.filters.values():
            f.reset()

    def update(self, pose: PoseFrame | None, frame_idx: int, t: float) -> FrameFeatures:
        if pose is None:
            self._reset_filters()
            return FrameFeatures(frame_idx, t, valid=False)

        prev_side = self.side_picker.side
        side = self.side_picker.update(pose)
        if prev_side is not None and side != prev_side:
            self._reset_filters()
        idx = SIDE_IDX[side]
        P, V = pose.points, pose.visibility

        def ok(name: str) -> bool:
            return V[idx[name]] >= self.vis

        def pt(name: str):
            return tuple(P[idx[name]])

        joints = {name: pt(name) for name in idx if ok(name)}
        if V[NOSE] >= self.vis:
            joints["nose"] = tuple(P[NOSE])
        # Far-side limbs, for drawing only (often occluded and guessed in a side view).
        far = SIDE_IDX["right" if side == "left" else "left"]
        for name, i in far.items():
            if V[i] >= self.far_vis:
                joints["far_" + name] = tuple(P[i])

        feats = FrameFeatures(frame_idx, t, valid=False, side=side, joints=joints)
        feats.facing = self._facing(joints)

        if not (ok("hip") and ok("knee") and ok("ankle")):
            self._reset_filters()
            return feats

        knee = joint_angle(pt("hip"), pt("knee"), pt("ankle"))
        if math.isnan(knee):                 # overlapping points: angle undefined
            self._reset_filters()
            return feats
        feats.valid = True
        feats.knee = self.filters["knee"](knee, t)
        feats.hip_y = float(P[idx["hip"]][1])
        if ok("shoulder"):
            hip = joint_angle(pt("shoulder"), pt("hip"), pt("knee"))
            lean = trunk_lean(pt("shoulder"), pt("hip"))
            if not math.isnan(hip):
                feats.hip = self.filters["hip"](hip, t)
            if not math.isnan(lean):
                feats.trunk_lean = self.filters["trunk"](lean, t)
            feats.body_px = float(P[idx["ankle"]][1] - P[idx["shoulder"]][1])
            torso = float(np.linalg.norm(np.subtract(pt("shoulder"), pt("hip"))))
            if ok("wrist") and torso > 1e-6:
                feats.wrist_ratio = float(np.linalg.norm(np.subtract(pt("wrist"), pt("shoulder")))) / torso
        return feats

    @staticmethod
    def _facing(joints: dict) -> int:
        """+1 if the person faces image-right, -1 if image-left."""
        if "foot" in joints and "heel" in joints:
            return 1 if joints["foot"][0] >= joints["heel"][0] else -1
        if "nose" in joints and "shoulder" in joints:
            return 1 if joints["nose"][0] >= joints["shoulder"][0] else -1
        return 1
