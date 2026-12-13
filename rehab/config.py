"""All tunable thresholds live here. Tune them on our own recorded videos.

Values marked (est.) have no published source; they are starting points only.
See the project plan, section "Sit-to-stand rules", for the references.
"""
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = ROOT / "models"


@dataclass
class PoseConfig:
    model: str = "full"                    # lite | full | heavy
    min_detection_confidence: float = 0.5
    min_tracking_confidence: float = 0.5
    visibility_valid: float = 0.5          # landmark counts as valid
    side_switch_margin: float = 0.2        # summed-visibility gap needed to switch side
    far_side_visibility: float = 0.3       # (est.) far-side limbs drawn faintly above this;
                                           # display only, never used for angles or rules

    @property
    def model_path(self) -> Path:
        return MODELS_DIR / f"pose_landmarker_{self.model}.task"


@dataclass
class SmoothingConfig:
    # One Euro filter on angles (degrees). Lower min_cutoff = smoother but more lag.
    min_cutoff: float = 1.0
    beta: float = 0.02
    d_cutoff: float = 1.0


@dataclass
class CounterConfig:
    # Hysteresis thresholds on the knee angle. Overwritten by calibration:
    #   sit_threshold   = seated knee angle   + calib_margin
    #   stand_threshold = standing knee angle - calib_margin
    sit_threshold: float = 115.0           # (est.) default before calibration
    stand_threshold: float = 155.0         # (est.) default before calibration
    calib_margin: float = 10.0             # Cobo et al. 2020
    min_gap: float = 25.0                  # keep thresholds at least this far apart
    debounce_frames: int = 3               # new state must hold this many valid frames
    reversal_deg: float = 15.0             # direction change that ends a half-done phase
    max_invalid_s: float = 1.0             # lose tracking longer than this -> drop the rep
    min_rep_s: float = 0.5
    max_rep_s: float = 10.0


@dataclass
class RuleConfig:
    full_stand_knee: float = 165.0         # (est.) peak knee angle at the top
    full_stand_hip: float = 160.0          # (est.) peak hip angle (shoulder-hip-knee)
    stand_calib_tolerance: float = 5.0     # accept peak >= calibrated standing angle - this
    seat_gap_ratio: float = 0.05           # (est.) hip within 5% of body height of seat level
    min_forward_lean: float = 15.0         # (est.) peak trunk lean while rising. Elderly ~38-42;
                                           # first recording (1 young member): correct 19-31,
                                           # deliberate low lean 3-10
    max_lean_at_top: float = 15.0          # (est.) trunk lean when standing
    max_wrist_shoulder_ratio: float = 0.6  # (est.) wrist-shoulder distance / torso length
    min_lowering_s: float = 0.45           # (est.) training mode only; measured between the two
                                           # hysteresis thresholds, so shorter than the full
                                           # descent. First recording: controlled 0.58-0.92,
                                           # deliberate drop 0.20-0.28


@dataclass
class FeedbackConfig:
    cue_hold_s: float = 2.0                # keep a cue on screen at least this long
    check_hold_s: float = 1.5              # keep the green check this long
    font_scale: float = 2.0                # 1.5-2.5 readable from 2-3 m
    window_name: str = "Elderly Rehab - Sit to Stand"


@dataclass
class TestModeConfig:
    duration_s: float = 30.0               # CDC STEADI 30-second chair stand


@dataclass
class VideoInputConfig:
    # Recorded videos (gui.py) are brought to the live-camera standard before analysis,
    # whatever the phone recorded (e.g. 1080x1920 @ 60 fps): same frame rate as the
    # camera, so debounce and timing rules behave the same, and ~3x faster.
    max_side: int = 1280                   # long side, px (1280x720 / 720x1280); never upscaled
    max_fps: float = 30.0                  # higher rates keep every n-th frame (60 -> 30)


@dataclass
class Config:
    pose: PoseConfig = field(default_factory=PoseConfig)
    smoothing: SmoothingConfig = field(default_factory=SmoothingConfig)
    counter: CounterConfig = field(default_factory=CounterConfig)
    rules: RuleConfig = field(default_factory=RuleConfig)
    feedback: FeedbackConfig = field(default_factory=FeedbackConfig)
    test_mode: TestModeConfig = field(default_factory=TestModeConfig)
    video_input: VideoInputConfig = field(default_factory=VideoInputConfig)


# CDC STEADI 30-Second Chair Stand: a score BELOW these is below average.
# (age_low, age_high): (men, women)
CDC_30S_NORMS = {
    (60, 64): (14, 12),
    (65, 69): (12, 11),
    (70, 74): (12, 10),
    (75, 79): (11, 10),
    (80, 84): (10, 9),
    (85, 89): (8, 8),
    (90, 94): (7, 4),
}


def cdc_below_average(age: int, sex: str, score: int) -> bool | None:
    """True if the score is below average for age/sex, None if age is out of the table."""
    for (lo, hi), (men, women) in CDC_30S_NORMS.items():
        if lo <= age <= hi:
            return score < (men if sex.lower().startswith("m") else women)
    return None
