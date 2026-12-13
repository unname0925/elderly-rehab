/**
 * Live coaching while a repetition is in progress (training mode only).
 *
 * assess.js can only speak once a repetition has ended, which is too late for
 * the person already sitting on the chair: during the movement the screen had
 * nothing to say. This module turns the same smoothed features into one short
 * instruction for the phase the counter is in, so the display always answers
 * "what do I do now?".
 *
 * Display only. Nothing here reaches Session/assess, so per-rep labels,
 * summary counts and the golden vectors are unchanged.
 */
import { UNKNOWN, SIT, RISING, STAND, LOWERING } from "./counter.js";

export const COACH = Object.freeze({
  START: "coach_start",
  RISE: "coach_rise",
  LEAN: "coach_lean",
  UPRIGHT: "coach_upright",
  SEAT: "coach_seat",
  LOWER: "coach_lower",
  ARMS: "coach_arms",
});

/** Wording mirrors CUES in assess.js so one mistake is described one way. */
export const COACH_TEXT = Object.freeze({
  [COACH.START]: "雙手抱胸，慢慢站起來。",
  [COACH.RISE]: "繼續站起來。",
  [COACH.LEAN]: "身體往前傾，鼻子超過腳尖。",
  [COACH.UPRIGHT]: "挺胸，看前方。",
  [COACH.SEAT]: "慢慢坐回椅子。",
  [COACH.LOWER]: "慢慢坐下，控制速度。",
  [COACH.ARMS]: "雙手抱肩，不要用手撐。",
});

/**
 * [anchor joint, direction] — same shape as ARROWS in assess.js. "up" for the
 * stand-up prompts gives the elder a clear direction even before any error.
 */
export const COACH_ARROW = Object.freeze({
  [COACH.START]: ["hip", "up"],
  [COACH.RISE]: ["hip", "up"],
  [COACH.LEAN]: ["shoulder", "forward"],
  [COACH.UPRIGHT]: ["shoulder", "back"],
  [COACH.SEAT]: ["hip", "down"],
  [COACH.LOWER]: ["hip", "down"],
  [COACH.ARMS]: ["wrist", "up"],
});

/**
 * Stateful because two of the decisions need history inside one phase:
 * the biggest forward lean so far in the rise (a body straightens as it comes
 * up, so the instantaneous lean is not the lift-off lean) and how long the
 * current phase has lasted (grace period before saying "lean forward").
 */
export class LiveCoach {
  constructor(config) {
    this.config = config;
    this.reset();
  }

  reset() {
    this.phase = null;
    this.phaseT0 = 0;
    this.riseMaxLean = null;
  }

  /**
   * @param {object} input
   * @param {string} input.counterState SIT/RISING/STAND/LOWERING/UNKNOWN
   * @param {object|null} input.features FrameFeatures (smoothed)
   * @param {boolean} [input.strictArm] correct arm support (clinician setting)
   * @param {number} [input.t] seconds on the session clock
   * @returns {{key: string, text: string, arrow: string[]}|null}
   */
  update({ counterState, features, strictArm = false, t = 0 } = {}) {
    const rules = this.config.rules;
    const fb = this.config.feedback;

    if (counterState !== this.phase) {
      this.phase = counterState;
      this.phaseT0 = t;
      this.riseMaxLean = null;
    }

    // Occluded joints: say nothing rather than coach a guess. The tracking
    // guard owns that message.
    if (!features || !features.valid) return null;

    if (counterState === RISING && features.trunkLean !== null && features.trunkLean !== undefined) {
      this.riseMaxLean =
        this.riseMaxLean === null
          ? features.trunkLean
          : Math.max(this.riseMaxLean, features.trunkLean);
    }

    // Arm support is the one correction that outranks position: it changes
    // which muscles do the work. Only shown when the clinician asked for it.
    if (
      strictArm &&
      features.wristRatio !== null &&
      features.wristRatio !== undefined &&
      features.wristRatio > rules.maxWristShoulderRatio
    ) {
      return cue(COACH.ARMS);
    }

    switch (counterState) {
      case SIT:
      case UNKNOWN:
        return cue(COACH.START);
      case RISING: {
        const graceDone = t - this.phaseT0 >= fb.liveGraceS;
        if (graceDone && this.riseMaxLean !== null && this.riseMaxLean < rules.minForwardLean) {
          return cue(COACH.LEAN);
        }
        return cue(COACH.RISE);
      }
      case STAND:
        if (features.trunkLean !== null && features.trunkLean !== undefined && features.trunkLean > rules.maxLeanAtTop) {
          return cue(COACH.UPRIGHT);
        }
        return cue(COACH.SEAT);
      case LOWERING:
        return cue(COACH.LOWER);
      default:
        return null;
    }
  }
}

function cue(key) {
  return { key, text: COACH_TEXT[key], arrow: COACH_ARROW[key] ?? null };
}
