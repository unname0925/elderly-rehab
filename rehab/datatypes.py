"""Plain data passed between modules. No MediaPipe objects cross module boundaries,
so every module except pose.py can be unit-tested without a camera or a model."""
from dataclasses import dataclass, field

import numpy as np

Point = tuple[float, float]


@dataclass
class PoseFrame:
    """Output of pose.py for one frame."""
    frame_idx: int
    t: float                    # seconds since start
    width: int
    height: int
    points: np.ndarray          # (33, 2) pixel coordinates (x right, y down)
    visibility: np.ndarray      # (33,) in [0, 1]


@dataclass
class FrameFeatures:
    """Per-frame measurements used by the counter and the drawing code."""
    frame_idx: int
    t: float
    valid: bool                         # all landmarks needed for the knee angle are visible
    side: str = "left"                  # body side facing the camera
    facing: int = 1                     # +1 person faces image right, -1 faces left
    knee: float | None = None           # hip-knee-ankle angle, degrees (180 = straight)
    hip: float | None = None            # shoulder-hip-knee angle, degrees
    trunk_lean: float | None = None     # shoulder-hip line vs vertical, degrees (0 = upright)
    wrist_ratio: float | None = None    # wrist-shoulder distance / torso length; None if hidden
    hip_y: float | None = None          # pixel y of the hip
    body_px: float | None = None        # shoulder-to-ankle height in pixels
    joints: dict[str, Point] = field(default_factory=dict)   # for drawing


@dataclass
class Calibration:
    """Per-user reference values from one still sit and one still stand."""
    sit_knee: float
    stand_knee: float
    stand_hip: float | None = None
    seat_hip_y: float | None = None
    body_px: float | None = None


@dataclass
class RepEvent:
    """One repetition as cut by counter.py."""
    rep_id: int
    start_frame: int
    end_frame: int
    start_t: float
    end_t: float
    reached_stand: bool = False         # crossed the stand threshold
    reached_seat: bool = False          # crossed the sit threshold on the way down
    peak_knee: float = 0.0
    peak_hip: float = 0.0
    max_lean_rising: float | None = None
    lean_at_top: float | None = None    # smallest trunk lean while standing
    max_wrist_ratio: float | None = None
    lowering_s: float | None = None
    min_seat_gap: float | None = None   # |hip_y - seat_y| / body_px at the bottom

    @property
    def duration(self) -> float:
        return self.end_t - self.start_t


@dataclass
class Assessment:
    rep: RepEvent
    errors: list[str] = field(default_factory=list)   # ordered by priority, see assess.ERRORS

    @property
    def correct(self) -> bool:
        return not self.errors

    @property
    def label(self) -> str:
        """'correct' or the highest-priority error code (used by evaluate.py)."""
        return self.errors[0] if self.errors else "correct"
