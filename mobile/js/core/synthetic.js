/**
 * Deterministic synthetic poses for tests, demo mode, and store review.
 * This is not a model substitute: it only exercises the FSM, rules, and UI
 * without a camera. The geometry is intentionally simple and side-view.
 */
import { SIDE_IDX } from "./landmarks.js";

const W = 1280;
const H = 720;
const GROUND_Y = 640;
const ANKLE_X = 640;

function lerp(a, b, u) {
  return a + (b - a) * u;
}

function smooth(u) {
  return u * u * (3 - 2 * u);
}

function keyAt(keys, t) {
  if (t <= keys[0].t) return { ...keys[0] };
  for (let i = 1; i < keys.length; i += 1) {
    if (t <= keys[i].t) {
      const a = keys[i - 1];
      const b = keys[i];
      const u = b.t === a.t ? 1 : (t - a.t) / (b.t - a.t);
      const e = smooth(u);
      return {
        knee: lerp(a.knee, b.knee, e),
        lean: lerp(a.lean ?? 0, b.lean ?? 0, e),
        wristFar: u < 0.5 ? a.wristFar ?? false : b.wristFar ?? false,
      };
    }
  }
  return { ...keys[keys.length - 1] };
}

/**
 * Build a 33-point side-view pose from a desired knee angle and trunk lean.
 *
 * The ankle and shin stay fixed (foot on the floor), so the hip rises and moves
 * forward as the knee extends. That keeps the demo visually plausible and makes
 * hip height a usable signal for "did they sit all the way back down?".
 *
 * Geometry: knee angle is hip-knee-ankle. With the shin vertical,
 *   hip = knee - (cos(t), sin(t)) * thigh, t = knee - 90 deg.
 * This yields exactly the requested knee angle and hip angle = knee - lean.
 */
export function syntheticPose({ frameIdx, t, knee, lean = 0, wristFar = false }) {
  const points = Array.from({ length: 33 }, () => [ANKLE_X, 360]);
  const visibility = new Array(33).fill(0.2);

  const torso = 160;
  const thigh = 150;
  const shin = 150;

  const ankle = [ANKLE_X, GROUND_Y];
  const kneePt = [ankle[0], ankle[1] - shin];
  const thighRad = ((knee - 90) * Math.PI) / 180;
  const hip = [
    kneePt[0] - Math.cos(thighRad) * thigh,
    kneePt[1] - Math.sin(thighRad) * thigh,
  ];

  const leanRad = (lean * Math.PI) / 180;
  const shoulder = [hip[0] + Math.sin(leanRad) * torso, hip[1] - Math.cos(leanRad) * torso];

  const heel = [ankle[0] - 12, ankle[1] + 18];
  const foot = [ankle[0] + 58, ankle[1] + 18];

  const wrist = wristFar
    ? [kneePt[0] + 10, kneePt[1] - 10]
    : [shoulder[0] + 18, shoulder[1] + 22];
  const elbow = [
    (shoulder[0] + wrist[0]) / 2 + (wristFar ? 35 : 45),
    (shoulder[1] + wrist[1]) / 2 + 25,
  ];
  const nose = [shoulder[0] + 18, shoulder[1] - 28];

  const left = SIDE_IDX.left;
  points[left.shoulder] = shoulder;
  points[left.elbow] = elbow;
  points[left.wrist] = wrist;
  points[left.hip] = hip;
  points[left.knee] = kneePt;
  points[left.ankle] = ankle;
  points[left.heel] = heel;
  points[left.foot] = foot;
  points[0] = nose;

  // Far side: slightly offset, low visibility so SidePicker stays on the near side.
  const right = SIDE_IDX.right;
  points[right.shoulder] = [shoulder[0] - 12, shoulder[1] + 4];
  points[right.hip] = [hip[0] - 8, hip[1] + 2];
  points[right.knee] = [kneePt[0] - 8, kneePt[1] + 4];
  points[right.ankle] = [ankle[0] - 6, ankle[1] + 2];
  points[right.elbow] = [elbow[0] - 10, elbow[1] + 4];
  points[right.wrist] = [wrist[0] - 8, wrist[1] + 4];

  for (const i of [
    left.shoulder, left.elbow, left.wrist, left.hip, left.knee, left.ankle,
    left.heel, left.foot, 0,
  ]) {
    visibility[i] = 0.95;
  }
  for (const i of [right.shoulder, right.hip, right.knee, right.ankle, right.elbow, right.wrist]) {
    visibility[i] = 0.25;
  }

  return { frameIdx, t, width: W, height: H, points, visibility };
}

export const CALIBRATION_KEYS = [
  { t: 0, knee: 92, lean: 8 },
  { t: 2.0, knee: 92, lean: 8 },
  { t: 2.6, knee: 170, lean: 0 },
  { t: 4.6, knee: 170, lean: 0 },
];

/**
 * Demo script: correct reps first, then one of each error. Each rep has a
 * clear sit hold and stand hold so the debounced FSM has time to transition.
 */
export const DEMO_KEYS = [
  { t: 0.0, knee: 92, lean: 8 },
  { t: 1.0, knee: 92, lean: 8 },
  // 1 correct: controlled 1.8 s lowering
  { t: 2.2, knee: 172, lean: 38 },
  { t: 2.8, knee: 172, lean: 0 },
  { t: 4.6, knee: 92, lean: 8 },
  { t: 5.4, knee: 92, lean: 8 },
  // 2 correct
  { t: 6.6, knee: 172, lean: 38 },
  { t: 7.2, knee: 172, lean: 0 },
  { t: 9.0, knee: 92, lean: 8 },
  { t: 9.8, knee: 92, lean: 8 },
  // 3 incomplete stand (peak 140, then sink)
  { t: 11.0, knee: 140, lean: 38 },
  { t: 11.6, knee: 140, lean: 20 },
  { t: 12.8, knee: 92, lean: 8 },
  { t: 13.6, knee: 92, lean: 8 },
  // 4 arm support (correct leg motion, wrist far)
  { t: 14.8, knee: 172, lean: 38, wristFar: true },
  { t: 15.4, knee: 172, lean: 0, wristFar: true },
  { t: 17.2, knee: 92, lean: 8, wristFar: true },
  { t: 18.0, knee: 92, lean: 8, wristFar: false },
  // 5 low lean (rise with only 10 deg)
  { t: 19.2, knee: 172, lean: 10 },
  { t: 19.8, knee: 172, lean: 0 },
  { t: 21.6, knee: 92, lean: 8 },
  { t: 22.4, knee: 92, lean: 8 },
  // 6 not upright: lean 17 deg at the top but knees fully straight, so the
  // hip angle stays >= 160 and incomplete_stand does not take priority.
  { t: 23.6, knee: 178, lean: 38 },
  { t: 24.4, knee: 180, lean: 17 },
  { t: 24.6, knee: 150, lean: 17 },
  { t: 25.2, knee: 92, lean: 8 },
  { t: 26.0, knee: 92, lean: 8 },
  // 7 fast lowering (0.45 s from stand to sit)
  { t: 27.2, knee: 172, lean: 38 },
  { t: 27.8, knee: 172, lean: 0 },
  { t: 28.25, knee: 92, lean: 8 },
  { t: 30.0, knee: 92, lean: 8 },
];

/**
 * 5xSTS demo script: five reps at a steady ~3 s cadence, ending with a clear
 * seat-return so the session can auto-finish at the 5th rep.
 *
 * - The first 3.0 s stay seated so the script lines up with the 3 s countdown
 *   when the 5xSTS demo runs with a countdown.
 * - Rep 3 rises with only 10 deg of forward lean and is labelled low_lean.
 *   Arm support is deliberately absent: it would abort a standardized session
 *   (like the 30 s test), so the demo could not run to its summary.
 * - Quick lowerings are fine here: fast_lowering is training-mode only.
 */
export const FIVE_KEYS = [
  { t: 0.0, knee: 92, lean: 8 },
  { t: 3.0, knee: 92, lean: 8 },
  // 1 correct
  { t: 3.6, knee: 172, lean: 38 },
  { t: 4.2, knee: 172, lean: 0 },
  { t: 5.4, knee: 92, lean: 8 },
  { t: 6.0, knee: 92, lean: 8 },
  // 2 correct
  { t: 6.6, knee: 172, lean: 38 },
  { t: 7.2, knee: 172, lean: 0 },
  { t: 8.4, knee: 92, lean: 8 },
  { t: 9.0, knee: 92, lean: 8 },
  // 3 low lean (rise with only 10 deg of forward lean)
  { t: 9.6, knee: 172, lean: 10 },
  { t: 10.2, knee: 172, lean: 0 },
  { t: 11.4, knee: 92, lean: 8 },
  { t: 12.0, knee: 92, lean: 8 },
  // 4 correct
  { t: 12.6, knee: 172, lean: 38 },
  { t: 13.2, knee: 172, lean: 0 },
  { t: 14.4, knee: 92, lean: 8 },
  { t: 15.0, knee: 92, lean: 8 },
  // 5 correct, final seat-return
  { t: 15.6, knee: 172, lean: 38 },
  { t: 16.2, knee: 172, lean: 0 },
  { t: 17.4, knee: 92, lean: 8 },
  { t: 18.6, knee: 92, lean: 8 },
];

/**
 * 30 s test demo script (CDC 30-second chair stand), no camera.
 *
 * The standardized test stops on arm support and scores that attempt 0 (CDC
 * rule). DEMO_KEYS deliberately contains an arm_support rep, so replaying it in
 * test mode could never reach a completed 30 s summary. Every rep here is
 * therefore clean: full stand, upright at the top, a normal forward lean on the
 * way up, a controlled lowering, and a real seat-return.
 *
 * Timing: the first 3.0 s stay seated so the script lines up with the 3 s
 * countdown, then reps use the same 3.0 s cadence as FIVE_KEYS (0.6 s rise,
 * 0.6 s stand hold, 1.2 s lowering, 0.6 s seat hold). Ten reps finish inside
 * the 30 s timer, and the trailing seated hold makes the timer (not the script
 * end) stop the session, so the normal "30 秒完成" path runs.
 */
const TEST_LEAD_IN_S = 3.0;
const TEST_REP_S = 3.0;
const TEST_REP_COUNT = 10;

/** Four keyframes of one clean rep, matching the FIVE_KEYS cadence. */
function cleanRepKeys(t0) {
  return [
    { t: t0 + 0.6, knee: 172, lean: 38 },
    { t: t0 + 1.2, knee: 172, lean: 0 },
    { t: t0 + 2.4, knee: 92, lean: 8 },
    { t: t0 + 3.0, knee: 92, lean: 8 },
  ];
}

export const TEST_KEYS = [
  { t: 0.0, knee: 92, lean: 8 },
  { t: TEST_LEAD_IN_S, knee: 92, lean: 8 },
  ...Array.from({ length: TEST_REP_COUNT }, (_, i) =>
    cleanRepKeys(TEST_LEAD_IN_S + i * TEST_REP_S),
  ).flat(),
  // Seated hold past the 30 s mark: the test timer ends the session.
  { t: TEST_LEAD_IN_S + TEST_REP_COUNT * TEST_REP_S + 1.0, knee: 92, lean: 8 },
];

export class SyntheticSource {
  constructor({ fps = 30, keys = DEMO_KEYS } = {}) {
    this.fps = fps;
    this.keys = keys;
    this.duration = keys[keys.length - 1].t;
  }

  poseAt(t, frameIdx = Math.floor(t * this.fps)) {
    const k = keyAt(this.keys, t);
    return syntheticPose({ frameIdx, t, ...k });
  }
}

/**
 * Fixed-timestep catch-up feeder for a fixed-rate pose timeline.
 *
 * rAF ticks can be far rarer than the timeline rate: browsers throttle hidden
 * or occluded tabs to ~0-1 fps. Feeding one pose per tick there makes
 * consecutive fed frames seconds apart, so a rep counter that needs several
 * consecutive frames (debounce) never fires and a hidden demo finishes with
 * 0 reps. The feeder instead answers, per tick, exactly which timeline frame
 * indices are due: consecutive, never repeating, at most maxCatchUpSteps per
 * tick (900 steps = 30 s of a 30 Hz timeline). If the stream is still further
 * behind than the cap, the position jumps forward to now so the skipped
 * frames are dropped instead of accumulating lag.
 *
 * Pure and DOM-free: it only tracks an integer frame index.
 */
export class TimelineFeeder {
  constructor({ fps = 30, maxCatchUpSteps = 900 } = {}) {
    this.fps = fps;
    this.maxCatchUpSteps = Math.max(1, Math.floor(maxCatchUpSteps));
    /** Next timeline frame index to hand out. */
    this.nextIdx = 0;
  }

  /**
   * Which frame indices to feed at timeline time tSeconds.
   *
   * Returns a (possibly empty) strictly increasing run starting at the next
   * unfed index and ending at floor(tSeconds * fps), capped at
   * maxCatchUpSteps entries. After a capped burst the position jumps to the
   * current index, so no index is ever returned twice and the feeder never
   * rewinds when handed an older timestamp.
   */
  steps(tSeconds) {
    const target = Math.floor(tSeconds * this.fps);
    const last = Math.min(target, this.nextIdx + this.maxCatchUpSteps - 1);
    const steps = [];
    for (let i = this.nextIdx; i <= last; i += 1) steps.push(i);
    // Jump past everything we did not feed (cap reached, or a stale t): the
    // next tick continues from "now" instead of replaying a growing backlog.
    this.nextIdx = Math.max(this.nextIdx, target + 1);
    return steps;
  }
}
