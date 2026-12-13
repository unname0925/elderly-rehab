/** Session-level aggregation and report data. No UI, no storage. */
import { CUES, ERRORS } from "./assess.js";
import {
  CONFIG,
  cdcBelowAverage,
  cdcReference,
  fiveLowPerformance,
} from "../config.js";

/**
 * Canonical stop-reason strings, keyed by meaning. app.js finishes sessions
 * with these and summary() derives `completed` from them, so no mode-specific
 * string is hard-coded in more than one place.
 */
export const STOP_REASONS = {
  testComplete: "30 秒完成",
  fiveComplete: "五次坐站完成",
  testArmSupport: "手臂支撐，測試停止",
  fiveArmSupport: "手臂支撐，測驗停止",
  // Tracking was lost for longer than CONFIG.tracking.maxLostS. These are NOT
  // protocol completions: missing data must never be scored as a low result
  // (see summary(): completed=false, and score must stay null).
  testLostTracking: "追蹤中斷，測驗中止",
  fiveLostTracking: "追蹤中斷，測驗中止",
};

/**
 * Stop reasons that mean "the full standardized protocol ran to completion",
 * keyed by mode. A mode without an entry (e.g. train) has no protocol, so its
 * sessions are always completed. Keep in sync with STOP_REASONS.
 */
const PROTOCOL_COMPLETE_REASONS = {
  test: [STOP_REASONS.testComplete],
  "5xSTS": [STOP_REASONS.fiveComplete],
};

export class Session {
  constructor(mode = "train") {
    this.mode = mode;
    this.items = [];
    this.startT = null;
    this.endT = null;
    this.validFrames = 0;
    this.totalFrames = 0;
    this.armSupportStop = false;
    this.halfwayBonus = 0;
    this.stopReason = "";
    // Set by the caller when the tracking guard aborts a standardized test.
    this.trackingLost = false;
  }

  add(assessment) {
    this.items.push(assessment);
  }

  get reps() {
    return this.items.length;
  }

  get correct() {
    return this.items.filter((a) => a.correct).length;
  }

  get fullStands() {
    return this.items.filter((a) => a.rep.reachedStand).length;
  }

  /** Reps where the arms were used to push up (arm_support in the rules). */
  get armSupportReps() {
    return this.items.filter((a) => a.errors.includes("arm_support")).length;
  }

  errorCounts() {
    const counts = {};
    for (const code of ERRORS) counts[code] = 0;
    for (const a of this.items) {
      for (const e of a.errors) counts[e] = (counts[e] ?? 0) + 1;
    }
    return counts;
  }

  topTip() {
    const counts = this.errorCounts();
    let best = null;
    let bestCount = 0;
    for (const code of ERRORS) {
      if (counts[code] > bestCount) {
        best = code;
        bestCount = counts[code];
      }
    }
    return best ? CUES[best] : null;
  }

  get validRatio() {
    return this.totalFrames ? this.validFrames / this.totalFrames : 0;
  }

  get confidence() {
    const s = CONFIG.session;
    if (this.totalFrames < s.minFramesForConfidence) return "low";
    if (this.validRatio >= s.validRatioHigh) return "high";
    if (this.validRatio >= s.validRatioMedium) return "medium";
    return "low";
  }

  summary({ age = null, sex = null } = {}) {
    const counts = this.errorCounts();
    // Score: an artificial 0 only exists for the CDC arm-support rule, which
    // defines that outcome. Lost tracking has no result at all (null), never 0.
    const score =
      this.mode === "test"
        ? this.armSupportStop
          ? 0
          : this.trackingLost
            ? null
            : this.fullStands + this.halfwayBonus
        : null;
    // A standardized result (30 s score, 5xSTS time) is only meaningful when
    // the full protocol ran. An early user stop, the safety cap, an
    // arm-support stop, or lost tracking is not a valid result. Which stop
    // reason counts as "completed" is decided per mode, not by a hard-coded
    // string.
    const completeReasons = PROTOCOL_COMPLETE_REASONS[this.mode];
    const completed = completeReasons ? completeReasons.includes(this.stopReason) : true;
    const validForNorms = completed && !this.armSupportStop && !this.trackingLost;
    const ref = this.mode === "test" && validForNorms ? cdcReference(age, sex) : null;
    const below =
      this.mode === "test" && validForNorms ? cdcBelowAverage(age, sex, score) : null;
    // 5xSTS result: total time from timer start (startT, set when the countdown
    // ends) to the 5th seat-return (endT, pinned to that rep's endT by the
    // caller). Only a completed, arm-support-free session gets a time.
    const timeS =
      this.mode === "5xSTS" && validForNorms && this.startT !== null && this.endT !== null
        ? this.endT - this.startT
        : null;
    return {
      mode: this.mode,
      completed,
      reps: this.reps,
      correct: this.correct,
      fullStands: this.fullStands,
      armSupportReps: this.armSupportReps,
      errors: counts,
      topTip: this.topTip(),
      validRatio: Number(this.validRatio.toFixed(3)),
      confidence: this.confidence,
      armSupportStop: this.armSupportStop,
      trackingLost: this.trackingLost,
      halfwayBonus: this.halfwayBonus,
      score,
      timeS,
      lowPerformance: timeS !== null ? fiveLowPerformance(timeS) : null,
      cdc: ref,
      belowAverage: below,
      stopReason: this.stopReason,
      durationS: this.startT !== null && this.endT !== null ? this.endT - this.startT : null,
      // Per-rep labels (error code or "correct") for the printable timeline
      // (FEAT-06). Small strings only; never frames or coordinates.
      repLabels: this.items.map((a) => a.label),
    };
  }

  toJSON() {
    return {
      mode: this.mode,
      items: this.items.map((a) => ({
        repId: a.rep.repId,
        startFrame: a.rep.startFrame,
        endFrame: a.rep.endFrame,
        startT: a.rep.startT,
        endT: a.rep.endT,
        label: a.label,
        errors: a.errors,
        armSupport: a.errors.includes("arm_support"),
        // Same flag under the name the feature spec uses (FEAT-03).
        hasArmSupport: a.errors.includes("arm_support"),
        reachedStand: a.rep.reachedStand,
        reachedSeat: a.rep.reachedSeat,
        peakKnee: a.rep.peakKnee,
        peakHip: a.rep.peakHip,
        maxLeanRising: a.rep.maxLeanRising,
        leanAtTop: a.rep.leanAtTop,
        maxWristRatio: a.rep.maxWristRatio,
        loweringS: a.rep.loweringS,
        minSeatGap: a.rep.minSeatGap,
      })),
      validFrames: this.validFrames,
      totalFrames: this.totalFrames,
      armSupportStop: this.armSupportStop,
      trackingLost: this.trackingLost,
      halfwayBonus: this.halfwayBonus,
      stopReason: this.stopReason,
    };
  }
}
