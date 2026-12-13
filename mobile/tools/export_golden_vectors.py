#!/usr/bin/env python3
"""Export golden-vector fixtures for Python <-> JS cross-validation.

This is the "two implementations, one spec" machine check (mobile/README.md
"next step" 1, docs/product-vision-and-agent-plan.md 6.3):

  1. Re-implements the deterministic synthetic landmark generator from
     mobile/js/core/synthetic.js 1:1 in pure stdlib Python (json/math only;
     no numpy, no mediapipe in THIS file).
  2. Renders two scenarios into per-frame 33-point pixel landmarks, rounded
     to 6 decimals so the committed JSON is byte-stable across runs.
  3. Feeds the SAME rounded landmarks through the real Python reference
     engine -- rehab.angles.FeatureExtractor -> rehab.counter.SitToStandCounter
     -> rehab.assess.assess -- as read-only imports. No mediapipe, no video:
     rehab.datatypes.PoseFrame objects are built directly from the landmark
     data. Calibration uses the exact values mobile/js/tests/core.test.js
     uses (sitKnee 92, standKnee 172, standHip 170, seatHipY 485, bodyPx 458).
  4. Writes one fixture per scenario to mobile/js/tests/fixtures/ containing
     the landmark sequence plus the Python engine's expected per-frame
     features, rep boundaries (start/end frame), and assessments (error codes
     in priority order).

The JS side (mobile/js/tests/golden.test.js) replays the landmark JSON
through the same entry path the app uses (AssessmentPipeline: features ->
counter -> assess) and compares:
  - per-frame angles within +/-2 deg (plus hipY/bodyPx within 1 px and
    wristRatio within 0.02),
  - rep start/end frames within +/-2 frames,
  - assessment error codes exactly equal, order-sensitive.

Numeric determinism notes
-------------------------
* Landmarks are generated ONLY in this script. The JS test consumes the
  fixture bytes, so libm differences between Python's math.sin/cos and
  JS Math.sin/cos are normalised away by design: both engines see
  bit-identical inputs (JSON round-trips IEEE doubles exactly).
* The two engines can still differ in the last ulp
  (np.linalg.norm vs Math.hypot). A built-in margin audit verifies that
  every decision quantity in every scenario sits far (> 1e-6) from the rule
  threshold it is compared against, so a last-ulp difference can never flip
  a comparison and change a label or a rep boundary.
* This file itself uses only the standard library; the numpy import happens
  inside rehab.angles/rehab.datatypes, which are pre-existing project
  dependencies and are imported, never modified.

Usage:
    python3 mobile/tools/export_golden_vectors.py                 # regenerate
    python3 mobile/tools/export_golden_vectors.py --out-dir DIR   # elsewhere
"""
import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from rehab.assess import assess as py_assess          # read-only import
from rehab.angles import FeatureExtractor             # read-only import
from rehab.config import Config                       # read-only import
from rehab.counter import SitToStandCounter           # read-only import
from rehab.datatypes import Calibration, PoseFrame    # read-only import

# --------------------------------------------------------------------------
# Constants mirrored 1:1 from mobile/js/core/synthetic.js
# --------------------------------------------------------------------------
W, H = 1280, 720
GROUND_Y = 640
ANKLE_X = 640
TORSO, THIGH, SHIN = 160, 150, 150

NOSE = 0
LEFT = {"shoulder": 11, "elbow": 13, "wrist": 15, "hip": 23,
        "knee": 25, "ankle": 27, "heel": 29, "foot": 31}
RIGHT = {"shoulder": 12, "elbow": 14, "wrist": 16, "hip": 24,
         "knee": 26, "ankle": 28, "heel": 30, "foot": 32}

VIS_DEFAULT = 0.2
VIS_NEAR = 0.95
VIS_FAR = 0.25
NEAR_JOINTS = [LEFT[k] for k in
               ("shoulder", "elbow", "wrist", "hip", "knee", "ankle", "heel", "foot")] + [NOSE]
FAR_JOINTS = [RIGHT[k] for k in ("shoulder", "elbow", "wrist", "hip", "knee", "ankle")]

FPS = 30
POINT_DECIMALS = 6

# Calibration used by mobile/js/tests/core.test.js (CALIB) -- both sides of
# the golden comparison must use exactly these values.
CALIBRATION = {
    "sitKnee": 92.0,
    "standKnee": 172.0,
    "standHip": 170.0,
    "seatHipY": 485.0,
    "bodyPx": 458.0,
}

TOLERANCES = {
    "angleDeg": 2.0,
    "repFrames": 2,
    "hipYPx": 1.0,
    "bodyPxPx": 1.0,
    "wristRatio": 0.02,
    "assessments": "exact (order-sensitive)",
}

DEMO_LABELS = ["correct", "correct", "incomplete_stand", "arm_support",
               "low_lean", "not_upright", "fast_lowering"]

# --------------------------------------------------------------------------
# 1:1 port of synthetic.js helpers
# --------------------------------------------------------------------------


def lerp(a, b, u):
    """Same operation order as JS lerp(): a + (b - a) * u."""
    return a + (b - a) * u


def smooth(u):
    """Smoothstep, same operation order as JS smooth(): u*u*(3 - 2*u)."""
    return u * u * (3 - 2 * u)


def key_at(keys, t):
    """Port of JS keyAt(): piecewise smoothstep interpolation between keys.

    Returns the three fields syntheticPose() consumes. wristFar switches at
    the midpoint of a segment (u < 0.5 -> previous key's flag), exactly as in
    synthetic.js. Unset fields fall back to lean 0 / wristFar false via the
    same "??" defaults.
    """
    if t <= keys[0]["t"]:
        k0 = keys[0]
        return {"knee": k0["knee"], "lean": k0.get("lean", 0.0),
                "wristFar": k0.get("wristFar", False)}
    for i in range(1, len(keys)):
        if t <= keys[i]["t"]:
            a, b = keys[i - 1], keys[i]
            u = 1.0 if b["t"] == a["t"] else (t - a["t"]) / (b["t"] - a["t"])
            e = smooth(u)
            return {
                "knee": lerp(a["knee"], b["knee"], e),
                "lean": lerp(a.get("lean", 0.0), b.get("lean", 0.0), e),
                "wristFar": a.get("wristFar", False) if u < 0.5 else b.get("wristFar", False),
            }
    last = keys[-1]
    return {"knee": last["knee"], "lean": last.get("lean", 0.0),
            "wristFar": last.get("wristFar", False)}


def synthetic_pose(frame_idx, t, knee, lean=0.0, wrist_far=False):
    """Port of JS syntheticPose(): build a 33-point side-view pose.

    The ankle and shin stay fixed, so hip height is a usable "did they sit
    all the way back down" signal; with a vertical shin,
    hip = knee - (cos(t), sin(t)) * thigh for t = knee - 90 deg, which yields
    exactly the requested knee angle (hip-knee-ankle) and hip angle
    = knee - lean.
    """
    points = [[ANKLE_X, 360] for _ in range(33)]
    visibility = [VIS_DEFAULT] * 33

    ankle = [ANKLE_X, GROUND_Y]
    knee_pt = [ankle[0], ankle[1] - SHIN]
    thigh_rad = ((knee - 90) * math.pi) / 180.0
    hip = [knee_pt[0] - math.cos(thigh_rad) * THIGH,
           knee_pt[1] - math.sin(thigh_rad) * THIGH]

    lean_rad = (lean * math.pi) / 180.0
    shoulder = [hip[0] + math.sin(lean_rad) * TORSO,
                hip[1] - math.cos(lean_rad) * TORSO]

    heel = [ankle[0] - 12, ankle[1] + 18]
    foot = [ankle[0] + 58, ankle[1] + 18]

    if wrist_far:
        wrist = [knee_pt[0] + 10, knee_pt[1] - 10]
    else:
        wrist = [shoulder[0] + 18, shoulder[1] + 22]
    elbow = [(shoulder[0] + wrist[0]) / 2 + (35 if wrist_far else 45),
             (shoulder[1] + wrist[1]) / 2 + 25]
    nose = [shoulder[0] + 18, shoulder[1] - 28]

    points[LEFT["shoulder"]] = shoulder
    points[LEFT["elbow"]] = elbow
    points[LEFT["wrist"]] = wrist
    points[LEFT["hip"]] = hip
    points[LEFT["knee"]] = knee_pt
    points[LEFT["ankle"]] = ankle
    points[LEFT["heel"]] = heel
    points[LEFT["foot"]] = foot
    points[NOSE] = nose

    # Far side: slightly offset, low visibility so SidePicker stays on the
    # near side. (heel/foot of the far side keep the default point, as in
    # synthetic.js.)
    points[RIGHT["shoulder"]] = [shoulder[0] - 12, shoulder[1] + 4]
    points[RIGHT["hip"]] = [hip[0] - 8, hip[1] + 2]
    points[RIGHT["knee"]] = [knee_pt[0] - 8, knee_pt[1] + 4]
    points[RIGHT["ankle"]] = [ankle[0] - 6, ankle[1] + 2]
    points[RIGHT["elbow"]] = [elbow[0] - 10, elbow[1] + 4]
    points[RIGHT["wrist"]] = [wrist[0] - 8, wrist[1] + 4]

    for i in NEAR_JOINTS:
        visibility[i] = VIS_NEAR
    for i in FAR_JOINTS:
        visibility[i] = VIS_FAR

    return points, visibility


def r6(x):
    """Round for the committed fixture; None passes through (null in JSON)."""
    return None if x is None else round(float(x), POINT_DECIMALS)


def build_landmarks(keys, dropout_windows=(), side_windows=()):
    """Render the keyframe script into per-frame landmark records.

    t = frame / FPS (stored in the fixture, so both engines use the exact
    same timestamps; the JS test never re-derives them).

    Windows are inclusive on both ends (t0 <= t <= t1):
      * dropout window: all 33 visibilities -> 0.0 (features invalid, the
        FSM holds state through short dropouts and drops the rep after
        maxInvalidS = 1.0 s),
      * side window: near(left) joints + nose -> 0.3, far(right) -> 0.9 so
        SidePicker switches sides while seated (filters reset on the switch).
    Dropout windows are applied last and win if they ever overlap.
    """
    frames = []
    n_frames = math.floor(keys[-1]["t"] * FPS) + 1
    for frame in range(n_frames):
        t = frame / FPS
        k = key_at(keys, t)
        points, visibility = synthetic_pose(frame, t, k["knee"], k["lean"], k["wristFar"])

        for (t0, t1) in side_windows:
            if t0 <= t <= t1:
                for i in NEAR_JOINTS:
                    visibility[i] = 0.3
                for i in FAR_JOINTS:
                    visibility[i] = 0.9
        for (t0, t1) in dropout_windows:
            if t0 <= t <= t1:
                visibility = [0.0] * 33

        frames.append({
            "frame": frame,
            "t": t,
            "points": [[r6(x), r6(y)] for (x, y) in points],
            "visibility": [r6(v) for v in visibility],
        })
    return frames


# --------------------------------------------------------------------------
# Run the real Python reference engine (read-only) over the fixture landmarks
# --------------------------------------------------------------------------


def run_python_engine(frames, modes):
    cfg = Config()
    calib = Calibration(sit_knee=CALIBRATION["sitKnee"],
                        stand_knee=CALIBRATION["standKnee"],
                        stand_hip=CALIBRATION["standHip"],
                        seat_hip_y=CALIBRATION["seatHipY"],
                        body_px=CALIBRATION["bodyPx"])
    extractor = FeatureExtractor(cfg)
    counter = SitToStandCounter(cfg.counter, calib)

    features = []
    reps = []
    for fr in frames:
        pose = PoseFrame(frame_idx=fr["frame"], t=fr["t"], width=W, height=H,
                         points=fr["points"], visibility=fr["visibility"])
        f = extractor.update(pose, fr["frame"], fr["t"])
        features.append({
            "frame": f.frame_idx,
            "t": fr["t"],
            "valid": bool(f.valid),
            "side": f.side,
            "facing": int(f.facing),
            "knee": r6(f.knee),
            "hip": r6(f.hip),
            "trunkLean": r6(f.trunk_lean),
            "wristRatio": r6(f.wrist_ratio),
            "hipY": r6(f.hip_y),
            "bodyPx": r6(f.body_px),
        })
        rep = counter.update(f)
        if rep is not None:
            reps.append(rep)

    def rep_json(rep):
        return {
            "repId": rep.rep_id,
            "startFrame": rep.start_frame,
            "endFrame": rep.end_frame,
            "startT": r6(rep.start_t),
            "endT": r6(rep.end_t),
            "durationS": r6(rep.duration),
            "reachedStand": bool(rep.reached_stand),
            "reachedSeat": bool(rep.reached_seat),
            "peakKnee": r6(rep.peak_knee),
            "peakHip": r6(rep.peak_hip),
            "maxLeanRising": r6(rep.max_lean_rising),
            "leanAtTop": r6(rep.lean_at_top),
            "maxWristRatio": r6(rep.max_wrist_ratio),
            "loweringS": r6(rep.lowering_s),
            "minSeatGap": r6(rep.min_seat_gap),
        }

    assessments = {}
    for mode in modes:
        assessments[mode] = []
        for rep in reps:
            a = py_assess(rep, cfg.rules, calib, mode)
            assessments[mode].append({"repId": rep.rep_id, "label": a.label,
                                      "errors": list(a.errors)})
    return features, [rep_json(r) for r in reps], assessments, counter, calib, cfg


# --------------------------------------------------------------------------
# Margin audit: no decision quantity may sit near its threshold, so a
# last-ulp engine difference can never flip a comparison.
# --------------------------------------------------------------------------


def audit_scenario(name, features, reps, assessments, counter, calib, cfg):
    problems = []
    margins = {}

    sit_t, stand_t = counter.sit_threshold, counter.stand_threshold
    d_sit = min((abs(f["knee"] - sit_t) for f in features if f["knee"] is not None), default=1.0)
    d_stand = min((abs(f["knee"] - stand_t) for f in features if f["knee"] is not None), default=1.0)
    margins["knee_vs_sit_threshold"] = d_sit
    margins["knee_vs_stand_threshold"] = d_stand

    # (SidePicker score margins are audited separately in audit_side_scores,
    # which needs the raw visibility arrays.)
    knee_req = min(cfg.rules.full_stand_knee, calib.stand_knee - cfg.rules.stand_calib_tolerance)
    hip_req = cfg.rules.full_stand_hip
    if calib.stand_hip is not None:
        hip_req = min(hip_req, calib.stand_hip - cfg.rules.stand_calib_tolerance)

    def margin(key, value, threshold):
        margins[key] = min(margins.get(key, float("inf")), abs(value - threshold))

    for rep in reps:
        margin("rep_duration_min", rep["durationS"], cfg.counter.min_rep_s)
        margin("rep_duration_max", rep["durationS"], cfg.counter.max_rep_s)
        if rep["reachedStand"]:
            margin("peak_knee_vs_knee_req", rep["peakKnee"], knee_req)
        if rep["peakHip"] > 0:
            margin("peak_hip_vs_hip_req", rep["peakHip"], hip_req)
        if rep["maxLeanRising"] is not None:
            margin("max_lean_rising_vs_min", rep["maxLeanRising"], cfg.rules.min_forward_lean)
        if rep["leanAtTop"] is not None:
            margin("lean_at_top_vs_max", rep["leanAtTop"], cfg.rules.max_lean_at_top)
        if rep["maxWristRatio"] is not None:
            margin("wrist_ratio_vs_max", rep["maxWristRatio"], cfg.rules.max_wrist_shoulder_ratio)
        if rep["minSeatGap"] is not None:
            margin("seat_gap_vs_ratio", rep["minSeatGap"], cfg.rules.seat_gap_ratio)
        if rep["loweringS"] is not None:
            margin("lowering_s_vs_min", rep["loweringS"], cfg.rules.min_lowering_s)

    for key, value in margins.items():
        if value < 1e-6:
            problems.append(f"{name}: decision quantity '{key}' is only {value:.3e} "
                            f"from its threshold -> redesign the scenario keyframes")
    return margins, problems


def audit_side_scores(name, frames, margin_cfg):
    """Minimum distance of the SidePicker score gap to its switch margin."""
    worst = float("inf")
    for fr in frames:
        v = fr["visibility"]
        left = sum(v[i] for i in (11, 23, 25, 27))
        right = sum(v[i] for i in (12, 24, 26, 28))
        gap = abs(left - right)
        worst = min(worst, abs(gap - margin_cfg), gap if gap > margin_cfg else worst)
    return worst


# --------------------------------------------------------------------------
# Scenarios
# --------------------------------------------------------------------------

# The 30 s demo script, copied verbatim from mobile/js/core/synthetic.js
# (DEMO_KEYS). Reps: correct, correct, incomplete_stand, arm_support,
# low_lean, not_upright, fast_lowering.
DEMO_KEYS = [
    {"t": 0.0, "knee": 92, "lean": 8},
    {"t": 1.0, "knee": 92, "lean": 8},
    # 1 correct: controlled 1.8 s lowering
    {"t": 2.2, "knee": 172, "lean": 38},
    {"t": 2.8, "knee": 172, "lean": 0},
    {"t": 4.6, "knee": 92, "lean": 8},
    {"t": 5.4, "knee": 92, "lean": 8},
    # 2 correct
    {"t": 6.6, "knee": 172, "lean": 38},
    {"t": 7.2, "knee": 172, "lean": 0},
    {"t": 9.0, "knee": 92, "lean": 8},
    {"t": 9.8, "knee": 92, "lean": 8},
    # 3 incomplete stand (peak 140, then sink)
    {"t": 11.0, "knee": 140, "lean": 38},
    {"t": 11.6, "knee": 140, "lean": 20},
    {"t": 12.8, "knee": 92, "lean": 8},
    {"t": 13.6, "knee": 92, "lean": 8},
    # 4 arm support (correct leg motion, wrist far)
    {"t": 14.8, "knee": 172, "lean": 38, "wristFar": True},
    {"t": 15.4, "knee": 172, "lean": 0, "wristFar": True},
    {"t": 17.2, "knee": 92, "lean": 8, "wristFar": True},
    {"t": 18.0, "knee": 92, "lean": 8, "wristFar": False},
    # 5 low lean (rise with only 10 deg)
    {"t": 19.2, "knee": 172, "lean": 10},
    {"t": 19.8, "knee": 172, "lean": 0},
    {"t": 21.6, "knee": 92, "lean": 8},
    {"t": 22.4, "knee": 92, "lean": 8},
    # 6 not upright: lean 17 deg at the top but knees fully straight, so the
    # hip angle stays >= 160 and incomplete_stand does not take priority.
    {"t": 23.6, "knee": 178, "lean": 38},
    {"t": 24.4, "knee": 180, "lean": 17},
    {"t": 24.6, "knee": 150, "lean": 17},
    {"t": 25.2, "knee": 92, "lean": 8},
    {"t": 26.0, "knee": 92, "lean": 8},
    # 7 fast lowering (0.45 s from stand to sit)
    {"t": 27.2, "knee": 172, "lean": 38},
    {"t": 27.8, "knee": 172, "lean": 0},
    {"t": 28.25, "knee": 92, "lean": 8},
    {"t": 30.0, "knee": 92, "lean": 8},
]

# Edge-case script (deterministic): exercises dropout handling, an abandoned
# rep, a rebound, a side switch while seated, and a shallow seat.
EDGE_KEYS = [
    {"t": 0.0, "knee": 92, "lean": 8},
    {"t": 1.0, "knee": 92, "lean": 8},
    # Rep A: correct
    {"t": 2.2, "knee": 172, "lean": 38},
    {"t": 2.8, "knee": 172, "lean": 0},
    {"t": 4.6, "knee": 92, "lean": 8},
    {"t": 5.4, "knee": 92, "lean": 8},
    # Rep B: abandoned halfway -- rises to knee 135, never reaches STAND,
    # sinks back to the chair (rep still ends so it can be labelled).
    {"t": 6.6, "knee": 135, "lean": 35},
    {"t": 7.8, "knee": 92, "lean": 8},
    {"t": 8.6, "knee": 92, "lean": 8},
    # Rep C1: rebound -- from STAND, lowers part way (knee 128) then goes back
    # up; the rep ends at the trough with reachedSeat=False (not_seated) and
    # the next rep starts from that trough.
    {"t": 9.8, "knee": 172, "lean": 38},
    {"t": 10.4, "knee": 172, "lean": 0},
    {"t": 11.2, "knee": 128, "lean": 30},
    {"t": 12.0, "knee": 172, "lean": 0},
    {"t": 13.0, "knee": 172, "lean": 0},
    # Rep C2: slow descent back to the chair; rises from the trough with
    # little trunk lean -> low_lean.
    {"t": 14.6, "knee": 92, "lean": 8},
    {"t": 15.4, "knee": 92, "lean": 8},
    # Rep D: rising when a 1.3 s dropout (> maxInvalidS = 1.0) kills the rep:
    # no rep event is emitted for it.
    {"t": 16.2, "knee": 150, "lean": 30},
    {"t": 18.1, "knee": 92, "lean": 8},
    {"t": 18.9, "knee": 92, "lean": 8},
    # Rep E: correct; a 0.3 s dropout (< maxInvalidS) during the stand hold
    # must NOT kill the rep.
    {"t": 20.1, "knee": 172, "lean": 38},
    {"t": 20.7, "knee": 172, "lean": 0},
    {"t": 22.3, "knee": 172, "lean": 0},
    {"t": 23.9, "knee": 92, "lean": 8},
    {"t": 24.7, "knee": 92, "lean": 8},
    # Side switch while seated: the far side becomes the visible side, then
    # the near side wins again (SidePicker + filter reset, no rep in flight).
    {"t": 26.7, "knee": 92, "lean": 8},
    # Rep F: correct, back on the near side.
    {"t": 27.9, "knee": 172, "lean": 38},
    {"t": 28.5, "knee": 172, "lean": 0},
    {"t": 30.1, "knee": 92, "lean": 8},
    {"t": 30.9, "knee": 92, "lean": 8},
    # Rep G: shallow seat -- descends only to knee 101 and plateaus, so the
    # hip is still ~5% of body height above seat level when the sit threshold
    # is crossed -> not_seated via the seat-gap rule (minSeatGap).
    {"t": 32.1, "knee": 172, "lean": 38},
    {"t": 32.7, "knee": 172, "lean": 0},
    {"t": 34.3, "knee": 101, "lean": 12},
    {"t": 35.2, "knee": 101, "lean": 12},
    {"t": 36.0, "knee": 92, "lean": 8},
]

EDGE_DROPOUT_WINDOWS = [(16.4, 17.7), (20.9, 21.2)]
EDGE_SIDE_WINDOWS = [(25.1, 26.3)]
EDGE_LABELS = ["correct", "incomplete_stand", "not_seated", "low_lean",
               "correct", "correct", "not_seated"]


def make_fixture(name, description, keys, dropout_windows, side_windows, modes, known_labels):
    frames = build_landmarks(keys, dropout_windows, side_windows)
    features, reps, assessments, counter, calib, cfg = run_python_engine(frames, modes)

    margins, problems = audit_scenario(name, features, reps, assessments, counter, calib, cfg)
    side_margin = audit_side_scores(name, frames, cfg.pose.side_switch_margin)
    if side_margin < 1e-6:
        problems.append(f"{name}: SidePicker score gap is only {side_margin:.3e} "
                        f"from the switch margin ({cfg.pose.side_switch_margin})")

    labels = [a["label"] for a in assessments[modes[0]]]
    fixture = {
        "meta": {
            "scenario": name,
            "description": description,
            "generatedBy": "mobile/tools/export_golden_vectors.py",
            "engine": "Python reference (rehab.angles -> rehab.counter -> rehab.assess), no mediapipe",
            "fps": FPS,
            "width": W,
            "height": H,
            "frameCount": len(frames),
            "durationS": keys[-1]["t"],
            "modes": modes,
            "calibration": CALIBRATION,
            "thresholds": {"sit": r6(counter.sit_threshold), "stand": r6(counter.stand_threshold)},
            "tolerances": TOLERANCES,
            "dropoutWindows": [list(w) for w in dropout_windows],
            "sideSwitchWindows": [list(w) for w in side_windows],
            "knownLabels": known_labels,
            "rounding": {"pointsDecimals": POINT_DECIMALS, "visibilityDecimals": POINT_DECIMALS},
        },
        "landmarks": frames,
        "expected": {
            "features": features,
            "reps": reps,
            "assessments": assessments,
        },
    }
    return fixture, labels, margins, problems, side_margin


# --------------------------------------------------------------------------
# main
# --------------------------------------------------------------------------


def main():
    parser = argparse.ArgumentParser(description="Export golden-vector fixtures (Python <-> JS).")
    parser.add_argument("--out-dir", default=str(ROOT / "mobile" / "js" / "tests" / "fixtures"),
                        help="output directory (default: mobile/js/tests/fixtures)")
    args = parser.parse_args()
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    scenarios = [
        ("golden_demo30s",
         "30 s demo script from mobile/js/core/synthetic.js (DEMO_KEYS): 7 reps -- "
         "correct, correct, incomplete_stand, arm_support, low_lean, not_upright, fast_lowering",
         DEMO_KEYS, [], [], ["train", "test"], DEMO_LABELS),
        ("golden_edge",
         "Deterministic edge cases: correct rep; rep abandoned halfway; rebound rep "
         "(not_seated) + low_lean continuation; rep killed by a 1.3 s dropout "
         "(> maxInvalidS); correct rep surviving a 0.3 s dropout; side switch while "
         "seated; shallow seat (not_seated via seat-gap rule)",
         EDGE_KEYS, EDGE_DROPOUT_WINDOWS, EDGE_SIDE_WINDOWS, ["train"], EDGE_LABELS),
    ]

    failed = False
    for name, desc, keys, dropouts, sides, modes, known in scenarios:
        fixture, labels, margins, problems, side_margin = make_fixture(
            name, desc, keys, dropouts, sides, modes, known)

        print(f"== {name} ==")
        print(f"   frames: {fixture['meta']['frameCount']}  "
              f"duration: {fixture['meta']['durationS']} s  "
              f"thresholds: sit={fixture['meta']['thresholds']['sit']} "
              f"stand={fixture['meta']['thresholds']['stand']}")
        print(f"   reps: {len(labels)}")
        for rep, a in zip(fixture["expected"]["reps"], fixture["expected"]["assessments"][modes[0]]):
            extra = f" (+{','.join(a['errors'][1:])})" if len(a["errors"]) > 1 else ""
            print(f"     rep {a['repId']}: frames {rep['startFrame']}-{rep['endFrame']}  "
                  f"label={a['label']}{extra}")
        for mode in modes[1:]:
            print(f"   {mode} mode labels: "
                  f"{[a['label'] for a in fixture['expected']['assessments'][mode]]}")

        if labels != known:
            failed = True
            print(f"   LABEL MISMATCH vs documented scenario: expected {known}, got {labels}")
        else:
            print(f"   labels match documented sequence: {labels}")

        worst = sorted(margins.items(), key=lambda kv: kv[1])[:3]
        print("   smallest decision margins: " +
              ", ".join(f"{k}={v:.4f}" for k, v in worst) +
              f"; side-score margin={side_margin:.4f}")
        for p in problems:
            failed = True
            print(f"   AUDIT PROBLEM: {p}")

        path = out_dir / f"{name}.json"
        blob = json.dumps(fixture, separators=(",", ":"), allow_nan=False)
        path.write_text(blob, encoding="utf-8")
        digest = hashlib.sha256(blob.encode("utf-8")).hexdigest()
        print(f"   wrote {path.relative_to(ROOT)} ({path.stat().st_size / 1024:.1f} KiB) "
              f"sha256={digest[:16]}...")
        print()

    if failed:
        print("FAILED: label mismatch or margin audit problem (fixtures may be unreliable)")
        return 1
    print("OK: fixtures regenerated deterministically; all audits passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
