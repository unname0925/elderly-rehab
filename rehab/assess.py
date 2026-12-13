"""Step 6: rule-based quality check of one repetition.

Each error has a code, a short on-screen cue, and an arrow (anchor joint, direction).
ERRORS is in priority order: the first error found is the one shown and the rep's label.
"""
from .config import RuleConfig
from .datatypes import Assessment, Calibration, RepEvent

ARM_SUPPORT = "arm_support"
INCOMPLETE_STAND = "incomplete_stand"
NOT_SEATED = "not_seated"
NOT_UPRIGHT = "not_upright"
LOW_LEAN = "low_lean"
FAST_LOWERING = "fast_lowering"

ERRORS = [ARM_SUPPORT, INCOMPLETE_STAND, NOT_SEATED, NOT_UPRIGHT, LOW_LEAN, FAST_LOWERING]
LABELS = ["correct", *ERRORS]          # label vocabulary for annotation and evaluation

CUES = {
    ARM_SUPPORT: "Hands on opposite shoulders",
    INCOMPLETE_STAND: "Stand up tall",
    NOT_SEATED: "Sit all the way back down",
    NOT_UPRIGHT: "Chest up, look forward",
    LOW_LEAN: "Nose over toes",
    FAST_LOWERING: "Control the lowering",
}

# (anchor joint, direction). Directions: up, down, forward, back (relative to facing).
ARROWS = {
    INCOMPLETE_STAND: ("hip", "up"),
    NOT_SEATED: ("hip", "down"),
    NOT_UPRIGHT: ("shoulder", "back"),
    LOW_LEAN: ("shoulder", "forward"),
    ARM_SUPPORT: ("wrist", "up"),
}


def assess(rep: RepEvent, rules: RuleConfig, calib: Calibration | None = None,
           mode: str = "train") -> Assessment:
    """mode 'train' checks every rule; 'test' (30 s chair stand) skips the speed rule."""
    found: set[str] = set()

    if rep.max_wrist_ratio is not None and rep.max_wrist_ratio > rules.max_wrist_shoulder_ratio:
        found.add(ARM_SUPPORT)

    knee_req = rules.full_stand_knee
    hip_req = rules.full_stand_hip
    if calib is not None:
        # MediaPipe tends to under-read straight knees by ~5 deg: never ask for more
        # than this user actually reached when standing still during calibration.
        knee_req = min(knee_req, calib.stand_knee - rules.stand_calib_tolerance)
        if calib.stand_hip is not None:
            hip_req = min(hip_req, calib.stand_hip - rules.stand_calib_tolerance)
    bent_trunk_at_top = (rep.reached_stand and rep.lean_at_top is not None
                         and rep.lean_at_top > rules.max_lean_at_top)
    # Bending forward at the top also closes the hip angle. With straight knees that is
    # "chest up" (not_upright), not "stand up tall", so the hip check is skipped then.
    hip_short = rep.peak_hip > 0 and rep.peak_hip < hip_req and not bent_trunk_at_top
    if not rep.reached_stand or rep.peak_knee < knee_req or hip_short:
        found.add(INCOMPLETE_STAND)

    if not rep.reached_seat or (rep.min_seat_gap is not None
                                and rep.min_seat_gap > rules.seat_gap_ratio):
        found.add(NOT_SEATED)

    if bent_trunk_at_top:
        found.add(NOT_UPRIGHT)

    if rep.max_lean_rising is not None and rep.max_lean_rising < rules.min_forward_lean:
        found.add(LOW_LEAN)

    if (mode == "train" and rep.reached_seat and rep.lowering_s is not None
            and rep.lowering_s < rules.min_lowering_s):
        found.add(FAST_LOWERING)

    return Assessment(rep, [e for e in ERRORS if e in found])
