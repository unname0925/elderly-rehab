/**
 * Rule-based quality check of one repetition.
 *
 * ERRORS is in priority order: the first error found is the label and the cue
 * shown on screen. All errors are kept for the report.
 *
 * v1 wording is deliberately "exercise form feedback", not diagnosis. The
 * Chinese cues are for older adults; English is kept for code and reports.
 */
import { Assessment } from "./types.js";

export const ARM_SUPPORT = "arm_support";
export const INCOMPLETE_STAND = "incomplete_stand";
export const NOT_SEATED = "not_seated";
export const NOT_UPRIGHT = "not_upright";
export const LOW_LEAN = "low_lean";
export const FAST_LOWERING = "fast_lowering";

export const ERRORS = [
  ARM_SUPPORT,
  INCOMPLETE_STAND,
  NOT_SEATED,
  NOT_UPRIGHT,
  LOW_LEAN,
  FAST_LOWERING,
];

export const LABELS = ["correct", ...ERRORS];

export const CUES = {
  [ARM_SUPPORT]: "雙手抱肩，不要用手撐",
  [INCOMPLETE_STAND]: "再站直一點",
  [NOT_SEATED]: "慢慢坐回椅子",
  [NOT_UPRIGHT]: "挺胸，看前方",
  [LOW_LEAN]: "身體往前傾，鼻子超過腳尖",
  [FAST_LOWERING]: "慢慢坐下，控制速度",
};

export const CUES_EN = {
  [ARM_SUPPORT]: "Hands on opposite shoulders",
  [INCOMPLETE_STAND]: "Stand up tall",
  [NOT_SEATED]: "Sit all the way back down",
  [NOT_UPRIGHT]: "Chest up, look forward",
  [LOW_LEAN]: "Nose over toes",
  [FAST_LOWERING]: "Control the lowering",
};

/** (anchor joint, direction). Directions: up, down, forward, back (relative to facing). */
export const ARROWS = {
  [INCOMPLETE_STAND]: ["hip", "up"],
  [NOT_SEATED]: ["hip", "down"],
  [NOT_UPRIGHT]: ["shoulder", "back"],
  [LOW_LEAN]: ["shoulder", "forward"],
  [ARM_SUPPORT]: ["wrist", "up"],
};

export function assess(rep, rules, calib = null, mode = "train") {
  const found = new Set();

  if (rep.maxWristRatio !== null && rep.maxWristRatio > rules.maxWristShoulderRatio) {
    found.add(ARM_SUPPORT);
  }

  let kneeReq = rules.fullStandKnee;
  let hipReq = rules.fullStandHip;
  if (calib) {
    // MediaPipe tends to under-read straight knees: never ask for more than
    // this user actually reached while standing still during calibration.
    kneeReq = Math.min(kneeReq, calib.standKnee - rules.standCalibTolerance);
    if (calib.standHip !== null) {
      hipReq = Math.min(hipReq, calib.standHip - rules.standCalibTolerance);
    }
  }
  if (
    !rep.reachedStand ||
    rep.peakKnee < kneeReq ||
    (rep.peakHip > 0 && rep.peakHip < hipReq)
  ) {
    found.add(INCOMPLETE_STAND);
  }

  if (
    !rep.reachedSeat ||
    (rep.minSeatGap !== null && rep.minSeatGap > rules.seatGapRatio)
  ) {
    found.add(NOT_SEATED);
  }

  if (rep.reachedStand && rep.leanAtTop !== null && rep.leanAtTop > rules.maxLeanAtTop) {
    found.add(NOT_UPRIGHT);
  }

  if (rep.maxLeanRising !== null && rep.maxLeanRising < rules.minForwardLean) {
    found.add(LOW_LEAN);
  }

  if (
    mode === "train" &&
    rep.reachedSeat &&
    rep.loweringS !== null &&
    rep.loweringS < rules.minLoweringS
  ) {
    found.add(FAST_LOWERING);
  }

  return new Assessment(rep, ERRORS.filter((e) => found.has(e)));
}
