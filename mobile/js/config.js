/**
 * Single source of truth for the mobile assessment core.
 *
 * Values mirror the Python reference implementation (rehab/config.py) so the
 * two can be compared with golden tests. Values marked (est.) have no published
 * source and must be tuned on recorded videos.
 *
 * IMPORTANT: v1 is a general wellness / exercise-form product. It must not be
 * marketed as diagnosing, treating, or predicting disease. See docs/privacy.md.
 */

export const CONFIG = {
  version: "1.0.0-mobile-spike",

  pose: {
    model: "lite", // lite | full
    minDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5,
    visibilityValid: 0.5,
    sideSwitchMargin: 0.2,
    // Mobile quality gates. These are product guardrails, not clinical claims.
    minBodyHeightRatio: 0.35,
    maxBodyHeightRatio: 0.95,
    minLuma: 45,
    minValidRatio: 0.8,
  },

  smoothing: {
    minCutoff: 1.0,
    beta: 0.02,
    dCutoff: 1.0,
  },

  counter: {
    sitThreshold: 115.0, // (est.) default before calibration
    standThreshold: 155.0, // (est.) default before calibration
    calibMargin: 10.0, // Cobo et al. 2020 (adapted; verify on device)
    minGap: 25.0,
    debounceFrames: 3,
    reversalDeg: 15.0,
    maxInvalidS: 1.0,
    minRepS: 0.5,
    maxRepS: 10.0,
  },

  rules: {
    fullStandKnee: 165.0, // (est.)
    fullStandHip: 160.0, // (est.)
    standCalibTolerance: 5.0,
    seatGapRatio: 0.05, // (est.)
    minForwardLean: 25.0, // (est.); normal older-adult lift-off is larger
    maxLeanAtTop: 15.0, // (est.)
    maxWristShoulderRatio: 0.6, // (est.)
    minLoweringS: 0.8, // training mode only
  },

  testMode: {
    durationS: 30.0,
    countdownS: 3.0,
    stopOnArmSupport: true,
    halfwayBonus: true,
  },

  // Five-repetition sit-to-stand (5xSTS), AWGS 2019. Source: Chen L-K et al.,
  // "Asian Working Group for Sarcopenia: 2019 Consensus Update on Sarcopenia
  // Diagnosis and Treatment", J Am Med Dir Assoc 2020 — completing 5 chair
  // stands in >= 12 s marks low physical performance (research cutoff).
  // Timing protocol used here: the timer starts when the 3 s countdown ends
  // and stops at the 5th seat-return. The UI must present the cutoff as a
  // self-check reference only, never as a sarcopenia screen or diagnosis
  // (see docs/privacy-and-claims.md).
  fiveMode: {
    targetReps: 5,
    countdownS: 3.0,
    cutoffS: 12.0, // AWGS 2019 low-physical-performance cutoff (>= 12 s)
    safetyCapS: 60.0, // (est.) hard cap so the timed test always ends
    // Same spirit as the CDC 30 s test: a stand assisted by the arms makes
    // the time meaningless, so the session stops and stays unfinished.
    stopOnArmSupport: true,
  },

  safety: {
    // Minimum usable frames in each still calibration phase (~0.33 s at 30 fps).
    minCalibFrames: 10,
  },

  feedback: {
    cueHoldS: 2.0,
    checkHoldS: 1.5,
    targetRepsTrain: 8,
    // Live coaching while the movement is happening (posture only, display
    // only; never written into the session record). Without it the screen has
    // nothing to say until a repetition has already finished.
    liveCoach: true,
    liveDwellS: 0.45, // (est.) a different line must persist this long before it replaces the shown one
    liveGraceS: 0.8, // (est.) ignore "lean forward" during the first moments of a rise
  },

  // Frame-composition guidance (FEAT-02). Values are geometric proportions of
  // the camera frame plus a visibility floor, so they do not depend on the
  // phone's resolution. Timeouts below are product guardrails marked (est.).
  tracking: {
    bottomY: 0.95, // ankle below this fraction of the frame -> too close
    topY: 0.02, // head above this fraction -> too close
    sideMargin: 0.08, // hip/shoulder nearer than this to a side edge
    lowVisibility: 0.5, // mean visibility of shoulder/hip/knee/ankle
    maxLostS: 2.0, // (est.) continuous tracking loss that invalidates a test
    voiceCooldownS: 5.0, // (est.) never repeat the same spoken hint sooner
  },

  training: {
    // (est.) Most home chairs have armrests. In training mode, arm support is
    // neutral information rather than a red correction, unless a clinician
    // turns the strict prescription on. assess.js (and the golden vectors) are
    // unchanged: the rule still emits arm_support, only the presentation
    // differs.
    strictArm: false,
    // (est.) "A little counts as success": 3 controlled reps already earn
    // positive feedback. The 8-rep target stays as the longer-term goal.
    successReps: 3,
  },

  quickMode: {
    longPressMs: 3000, // (est.) hold the settings icon this long to unlock
    // (est.) Reuse a saved calibration for this many days before asking again.
    calibMaxAgeDays: 28,
  },

  session: {
    minFramesForConfidence: 30,
    validRatioHigh: 0.9,
    validRatioMedium: 0.75,
  },

  // CDC STEADI 30-second chair stand: a score BELOW these is below average.
  // Age bands 60-94 only. Do not extend without a source.
  cdc30sNorms: [
    { lo: 60, hi: 64, men: 14, women: 12 },
    { lo: 65, hi: 69, men: 12, women: 11 },
    { lo: 70, hi: 74, men: 12, women: 10 },
    { lo: 75, hi: 79, men: 11, women: 10 },
    { lo: 80, hi: 84, men: 10, women: 9 },
    { lo: 85, hi: 89, men: 8, women: 8 },
    { lo: 90, hi: 94, men: 7, women: 4 },
  ],
};

/** AWGS 2019 5xSTS cutoff: a completion time >= cutoffS marks low performance. */
export function fiveLowPerformance(timeS) {
  if (!Number.isFinite(timeS)) return null;
  return timeS >= CONFIG.fiveMode.cutoffS;
}

export function cdcBelowAverage(age, sex, score) {
  if (!Number.isFinite(age) || !sex) return null;
  const row = CONFIG.cdc30sNorms.find((r) => age >= r.lo && age <= r.hi);
  if (!row) return null;
  const threshold = String(sex).toLowerCase().startsWith("m") ? row.men : row.women;
  return score < threshold;
}

export function cdcReference(age, sex) {
  if (!Number.isFinite(age) || !sex) return null;
  const row = CONFIG.cdc30sNorms.find((r) => age >= r.lo && age <= r.hi);
  if (!row) return null;
  return {
    ageLow: row.lo,
    ageHigh: row.hi,
    below: String(sex).toLowerCase().startsWith("m") ? row.men : row.women,
  };
}
