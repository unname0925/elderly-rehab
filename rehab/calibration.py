"""Per-user calibration: seated and standing knee angle, seat height, body size.

Live (main.py): the user sits still, then stands still, for a few seconds each.
Offline (evaluate.py): estimated with percentiles from a whole video, by default the same
person's correct clip (see evaluate.py --calib).
"""
import numpy as np

from .datatypes import Calibration, FrameFeatures


class PhaseRecorder:
    """Collects valid frames during one still phase ('sit' or 'stand')."""

    def __init__(self):
        self.knee: list[float] = []
        self.hip: list[float] = []
        self.hip_y: list[float] = []
        self.body_px: list[float] = []

    def add(self, f: FrameFeatures) -> None:
        if not f.valid:
            return
        self.knee.append(f.knee)
        if f.hip is not None:
            self.hip.append(f.hip)
        self.hip_y.append(f.hip_y)
        if f.body_px is not None:
            self.body_px.append(f.body_px)

    def __len__(self) -> int:
        return len(self.knee)


def _median(xs: list[float]) -> float | None:
    return float(np.median(xs)) if xs else None


def from_phases(sit: PhaseRecorder, stand: PhaseRecorder, min_frames: int = 10) -> Calibration | None:
    """None if either phase has too few valid frames (person not fully visible)."""
    if len(sit) < min_frames or len(stand) < min_frames:
        return None
    return Calibration(
        sit_knee=_median(sit.knee),
        stand_knee=_median(stand.knee),
        stand_hip=_median(stand.hip),
        seat_hip_y=_median(sit.hip_y),
        body_px=_median(stand.body_px),
    )


def from_series(frames: list[FrameFeatures], low_pct: float = 10, high_pct: float = 90) -> Calibration | None:
    """Offline estimate for a whole recording that contains several reps."""
    valid = [f for f in frames if f.valid]
    if len(valid) < 30:
        return None
    knee = np.array([f.knee for f in valid])
    sit_knee = float(np.percentile(knee, low_pct))
    stand_knee = float(np.percentile(knee, high_pct))
    seated = [f for f in valid if f.knee <= sit_knee + 5]
    standing = [f for f in valid if f.knee >= stand_knee - 5]
    hips = [f.hip for f in standing if f.hip is not None]
    bodies = [f.body_px for f in standing if f.body_px is not None]
    return Calibration(
        sit_knee=sit_knee,
        stand_knee=stand_knee,
        stand_hip=_median(hips),
        seat_hip_y=_median([f.hip_y for f in seated]),
        body_px=_median(bodies),
    )
