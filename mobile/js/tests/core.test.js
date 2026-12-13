/**
 * Browser-run tests for the assessment core.
 *
 * These intentionally avoid the DOM, camera, and MediaPipe so they can run from
 * tests.html on any machine. They mirror the Python reference tests:
 * geometry, smoothing, side selection, features, calibration, FSM, rules,
 * session summary, and a full deterministic demo replay.
 */
import { CONFIG, cdcBelowAverage, fiveLowPerformance } from "../config.js";
import { jointAngle, trunkLean, median, percentile } from "../core/geometry.js";
import { OneEuro } from "../core/oneEuro.js";
import { SIDE_IDX, SidePicker } from "../core/landmarks.js";
import { FeatureExtractor } from "../core/features.js";
import { PhaseRecorder, fromPhases } from "../core/calibration.js";
import { SitToStandCounter, RISING, SIT, STAND, LOWERING, UNKNOWN } from "../core/counter.js";
import { AssessmentPipeline } from "../core/pipeline.js";
import { assess } from "../core/assess.js";
import { Session, STOP_REASONS } from "../core/session.js";
import { TrackingGuard, TRACKING_STATE } from "../core/trackingGuard.js";
import { COACH, COACH_ARROW, COACH_TEXT, LiveCoach } from "../core/coach.js";
import { VoiceCommander } from "../app/voice.js";
import {
  buildQuickLink,
  DEFAULT_SETTINGS,
  parseDeepLink,
  resumeMode,
  sanitizeSettings,
  weeklyNarrative,
} from "../app/settings.js";
import { RepEvent, makeCalibration } from "../core/types.js";
import { syntheticPose, SyntheticSource, TimelineFeeder, DEMO_KEYS, FIVE_KEYS, TEST_KEYS } from "../core/synthetic.js";

const CALIB = makeCalibration({
  sitKnee: 92,
  standKnee: 172,
  standHip: 170,
  seatHipY: 485,
  bodyPx: 458,
});

function close(actual, expected, tol, label) {
  if (!Number.isFinite(actual) || Math.abs(actual - expected) > tol) {
    throw new Error(`${label}: expected ${expected} +/- ${tol}, got ${actual}`);
  }
}

function eq(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function ok(value, label) {
  if (!value) throw new Error(label || "expected truthy value");
}

function fakePickerPose({ left = 0.9, right = 0.1 } = {}) {
  const points = Array.from({ length: 33 }, () => [640, 360]);
  const visibility = new Array(33).fill(0);
  for (const i of [11, 23, 25, 27]) visibility[i] = left;
  for (const i of [12, 24, 26, 28]) visibility[i] = right;
  return { frameIdx: 0, t: 0, width: 1280, height: 720, points, visibility };
}

function makeRep(overrides = {}) {
  const rep = new RepEvent(1, 0, 30, 0, 1.2);
  rep.reachedStand = true;
  rep.reachedSeat = true;
  rep.peakKnee = 175;
  rep.peakHip = 175;
  rep.maxLeanRising = 38;
  rep.leanAtTop = 0;
  rep.maxWristRatio = 0.2;
  rep.loweringS = 1.2;
  rep.minSeatGap = 0;
  return Object.assign(rep, overrides);
}

function testGeometry() {
  close(jointAngle([0, -1], [0, 0], [1, 0]), 90, 1e-6, "right angle");
  close(jointAngle([0, -1], [0, 0], [0, 1]), 180, 1e-6, "straight angle");
  ok(Number.isNaN(jointAngle([0, 0], [0, 0], [1, 1])), "degenerate angle is NaN");
  close(trunkLean([0, -1], [0, 0]), 0, 1e-6, "upright trunk");
  close(trunkLean([1, -1], [0, 0]), 45, 1e-6, "45 degree lean");
  eq(median([3, 1, 2]), 2, "median odd");
  eq(median([4, 1, 3, 2]), 2.5, "median even");
  close(percentile([0, 10, 20, 30], 50), 15, 1e-6, "percentile 50");
}

function testOneEuro() {
  const filter = new OneEuro(1.0, 0.02, 1.0);
  eq(filter.filter(10, 0), 10, "first sample passes through");
  for (let i = 1; i < 60; i += 1) filter.filter(10, i / 30);
  close(filter.filter(10, 2), 10, 1e-6, "constant signal stays constant");
  const step = filter.filter(20, 2 + 1 / 30);
  ok(step > 10 && step < 20, "step response moves toward the new value");
  let y = step;
  for (let i = 1; i <= 120; i += 1) y = filter.filter(20, 2 + (i + 1) / 30);
  close(y, 20, 0.5, "step response converges");
}

function testSidePicker() {
  const picker = new SidePicker(0.2);
  eq(picker.update(fakePickerPose({ left: 0.9, right: 0.2 })), "left", "picks the more visible side");
  eq(
    picker.update(fakePickerPose({ left: 0.8, right: 0.85 })),
    "left",
    "hysteresis keeps the current side when the gap is small",
  );
  eq(
    picker.update(fakePickerPose({ left: 0.4, right: 0.9 })),
    "right",
    "switches when the other side clearly wins",
  );
}

function testFeatures() {
  const extractor = new FeatureExtractor(CONFIG);

  const seated = syntheticPose({ frameIdx: 0, t: 0, knee: 92, lean: 8 });
  let f = null;
  for (let i = 0; i < 45; i += 1) {
    f = extractor.update(seated, i, i / 30);
  }
  ok(f.valid, "seated pose is valid");
  eq(f.side, "left", "near side chosen");
  close(f.knee, 92, 2, "seated knee angle");
  ok(f.hipY > 470 && f.hipY < 500, `seated hip Y in range, got ${f.hipY}`);
  ok(f.bodyPx > 290 && f.bodyPx < 340, `seated body height in range, got ${f.bodyPx}`);

  const standing = syntheticPose({ frameIdx: 0, t: 0, knee: 170, lean: 0 });
  for (let i = 0; i < 90; i += 1) {
    f = extractor.update(standing, 100 + i, 2 + i / 30);
  }
  close(f.knee, 170, 2, "standing knee angle");
  close(f.trunkLean, 0, 2, "standing trunk lean");
  ok(f.bodyPx > 440 && f.bodyPx < 480, `standing body height in range, got ${f.bodyPx}`);

  const hidden = syntheticPose({ frameIdx: 0, t: 0, knee: 92, lean: 8 });
  hidden.visibility[SIDE_IDX.left.knee] = 0.1;
  const bad = extractor.update(hidden, 999, 6);
  eq(bad.valid, false, "low-visibility knee is invalid");

  const seatedAngle = jointAngle(
    seated.points[SIDE_IDX.left.hip],
    seated.points[SIDE_IDX.left.knee],
    seated.points[SIDE_IDX.left.ankle],
  );
  close(seatedAngle, 92, 0.5, "synthetic geometry produces requested knee angle");

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const knee of [92, 110, 140, 160, 172, 180]) {
    for (const lean of [0, 20, 38]) {
      const p = syntheticPose({ frameIdx: 0, t: 0, knee, lean });
      for (const name of ["shoulder", "elbow", "wrist", "hip", "knee", "ankle", "heel", "foot"]) {
        const [x, y] = p.points[SIDE_IDX.left[name]];
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
    }
  }
  ok(minX >= 0 && maxX <= 1280 && minY >= 0 && maxY <= 720, "synthetic body stays inside the frame");
}

function testCalibration() {
  const extractor = new FeatureExtractor(CONFIG);
  const sit = new PhaseRecorder();
  const stand = new PhaseRecorder();

  for (let i = 0; i < 60; i += 1) {
    sit.add(extractor.update(syntheticPose({ frameIdx: i, t: i / 30, knee: 92, lean: 8 }), i, i / 30));
  }
  for (let i = 0; i < 90; i += 1) {
    const t = 2 + i / 30;
    stand.add(extractor.update(syntheticPose({ frameIdx: 100 + i, t, knee: 170, lean: 0 }), 100 + i, t));
  }

  ok(sit.size >= 30, "enough seated calibration frames");
  ok(stand.size >= 30, "enough standing calibration frames");

  const calib = fromPhases(sit, stand, 10);
  ok(calib !== null, "calibration produced a result");
  close(calib.sitKnee, 92, 2, "calibrated seated knee");
  close(calib.standKnee, 170, 2, "calibrated standing knee");
  close(calib.standHip, 170, 4, "calibrated standing hip");
  close(calib.seatHipY, 485, 8, "calibrated seat height");
  close(calib.bodyPx, 458, 15, "calibrated body height");
  eq(fromPhases(new PhaseRecorder(), stand, 10), null, "too few frames returns null");
}

function runDemo() {
  const source = new SyntheticSource({ fps: 30, keys: DEMO_KEYS });
  const pipeline = new AssessmentPipeline(CONFIG, { mode: "train", calib: CALIB });
  pipeline.session.startT = 0;
  const dt = 1 / 30;
  for (let t = 0; t <= 30.1; t += dt) {
    const frame = Math.round(t * 30);
    pipeline.update(source.poseAt(t, frame), frame, t);
  }
  pipeline.session.endT = 30.1;
  return pipeline;
}

function testDemoReplay() {
  const pipeline = runDemo();
  const labels = pipeline.session.items.map((a) => a.label);
  const expected = [
    "correct",
    "correct",
    "incomplete_stand",
    "arm_support",
    "low_lean",
    "not_upright",
    "fast_lowering",
  ];
  eq(labels.length, expected.length, `demo rep count (labels: ${labels.join(",")})`);
  eq(labels.join(","), expected.join(","), "demo labels and order");

  const summary = pipeline.session.summary({ age: null, sex: null });
  eq(summary.mode, "train", "demo is training mode");
  eq(summary.correct, 2, "two correct demo reps");
  eq(summary.reps, 7, "seven demo reps");
  eq(summary.armSupportStop, false, "arm support does not stop a training session");
  ok(summary.validRatio > 0.95, `demo tracking is valid, got ${summary.validRatio}`);
}

/* ------------------------------------------- 30 s test demo (no camera) */

/**
 * Replay TEST_KEYS the way the app runs the no-camera 30 s test: the 3 s
 * countdown runs first, a fresh session starts when the countdown ends, and
 * the 30 s timer ends it with the test-completion stop reason. The app stops
 * feeding frames at that point.
 */
function runTestDemo() {
  const source = new SyntheticSource({ fps: 30, keys: TEST_KEYS });
  const pipeline = new AssessmentPipeline(CONFIG, { mode: "test", calib: CALIB });
  const startT = CONFIG.testMode.countdownS;
  const endT = startT + CONFIG.testMode.durationS;
  const startFrame = Math.round(startT * 30);
  for (let frame = 0; frame <= Math.round(endT * 30); frame += 1) {
    const t = frame / 30;
    pipeline.update(source.poseAt(t, frame), frame, t);
    if (frame === startFrame) {
      // The app resets the session inside handleFrame once the countdown ends.
      pipeline.beginSession("test", CALIB);
      pipeline.session.startT = startT;
    }
  }
  pipeline.session.endT = endT;
  pipeline.session.stopReason = STOP_REASONS.testComplete;
  return pipeline;
}

function testTestDemoReplay() {
  const pipeline = runTestDemo();
  const labels = pipeline.session.items.map((a) => a.label);
  eq(labels.length, 10, `test demo rep count (labels: ${labels.join(",")})`);
  ok(
    labels.every((label) => label === "correct"),
    `every test demo rep is correct, got ${labels.join(",")}`,
  );
  const timerEnd = CONFIG.testMode.countdownS + CONFIG.testMode.durationS;
  for (const a of pipeline.session.items) {
    eq(a.errors.length, 0, `rep ${a.rep.repId} has no error codes`);
    ok(a.rep.reachedSeat, `rep ${a.rep.repId} sits all the way back down`);
    ok(a.rep.endT <= timerEnd, `rep ${a.rep.repId} is counted inside the timer (${a.rep.endT} s)`);
  }

  eq(pipeline.session.stopReason, STOP_REASONS.testComplete, "test demo ends on the 30 s timer");
  const summary = pipeline.session.summary({ age: null, sex: null });
  eq(summary.mode, "test", "test demo runs in standardized test mode");
  eq(summary.completed, true, "30 s test demo completes the protocol");
  eq(summary.score, pipeline.session.reps, "30 s score equals the full stands");
  ok(summary.score > 0, `30 s score is positive, got ${summary.score}`);
  eq(summary.armSupportStop, false, "the clean script never aborts on arm support");
  eq(summary.cdc, null, "no age/sex gives no CDC reference");
  eq(summary.belowAverage, null, "no age/sex gives no CDC comparison");
}

function testDemoScriptsUnchanged() {
  // Regression guard: the train and 5xSTS scripts are shipped demo behavior,
  // so adding a script (the 30 s test demo) must not change their output.
  const train = runDemo();
  eq(
    train.session.items.map((a) => a.label).join(","),
    "correct,correct,incomplete_stand,arm_support,low_lean,not_upright,fast_lowering",
    "30 s train demo label sequence unchanged",
  );
  eq(train.session.reps, 7, "30 s train demo still has seven reps");

  const five = runFive();
  ok(five.autoEnded, "5xSTS demo still auto-ends at the 5th seat-return");
  eq(
    five.pipeline.session.items.map((a) => a.label).join(","),
    "correct,correct,low_lean,correct,correct",
    "5xSTS demo label sequence unchanged",
  );
  eq(five.pipeline.session.reps, CONFIG.fiveMode.targetReps, "5xSTS demo still has five reps");
}

function testCounterHysteresis() {  const counter = new SitToStandCounter(CONFIG.counter, CALIB);
  close(counter.sitThreshold, 102, 1e-6, "sit threshold");
  close(counter.standThreshold, 162, 1e-6, "stand threshold");
  close(counter.riseFraction(132), 0.5, 1e-6, "rise fraction midpoint");
  close(counter.riseFraction(102), 0, 1e-6, "rise fraction at seat");
  close(counter.riseFraction(162), 1, 1e-6, "rise fraction at stand");

  const extractor = new FeatureExtractor(CONFIG);
  const pipeline = new AssessmentPipeline(CONFIG, { mode: "train", calib: CALIB });
  const source = new SyntheticSource({ fps: 30, keys: DEMO_KEYS });
  // Frames 0.0-9.6 s contain two clean reps.
  for (let t = 0; t <= 9.6; t += 1 / 30) {
    const frame = Math.round(t * 30);
    pipeline.update(source.poseAt(t, frame), frame, t);
  }
  eq(pipeline.session.reps, 2, "jitter-free stream yields exactly two reps");
  eq(pipeline.session.correct, 2, "both early reps are correct");
  // The reference extractor is not needed further; keep it alive to prove the
  // imports stay DOM-free.
  ok(extractor instanceof FeatureExtractor, "feature extractor constructible without a DOM");
}

function testRules() {
  const rules = CONFIG.rules;
  const calib = CALIB;

  eq(assess(makeRep(), rules, calib, "train").label, "correct", "clean rep is correct");

  const arm = assess(makeRep({ maxWristRatio: 0.9 }), rules, calib, "train");
  eq(arm.label, "arm_support", "arm support label");
  eq(arm.errors[0], "arm_support", "arm support has top priority");

  eq(
    assess(makeRep({ reachedStand: false, peakKnee: 140 }), rules, calib, "train").label,
    "incomplete_stand",
    "incomplete stand label",
  );
  eq(
    assess(makeRep({ reachedSeat: false }), rules, calib, "train").label,
    "not_seated",
    "not seated label",
  );
  eq(
    assess(makeRep({ leanAtTop: 20 }), rules, calib, "train").label,
    "not_upright",
    "not upright label",
  );
  eq(
    assess(makeRep({ maxLeanRising: 10 }), rules, calib, "train").label,
    "low_lean",
    "low lean label",
  );
  eq(
    assess(makeRep({ loweringS: 0.4 }), rules, calib, "train").label,
    "fast_lowering",
    "fast lowering label",
  );
  eq(
    assess(makeRep({ loweringS: 0.4 }), rules, calib, "test").label,
    "correct",
    "fast lowering is not scored in the standardized test",
  );

  // Multiple errors keep the documented priority order.
  const many = assess(
    makeRep({ maxWristRatio: 0.9, reachedStand: false, peakKnee: 120, maxLeanRising: 5 }),
    rules,
    calib,
    "train",
  );
  eq(many.errors.join(","), "arm_support,incomplete_stand,low_lean", "error ordering");
  eq(many.label, "arm_support", "first error is the label");

  // Calibration relaxation: never demand more knee extension than the user
  // actually reached while standing still.
  const relaxed = assess(makeRep({ peakKnee: 168 }), rules, calib, "train");
  eq(relaxed.errors.includes("incomplete_stand"), false, "calibrated knee requirement relaxes");
}

function testSessionSummary() {
  const session = new Session("test");
  session.add(assess(makeRep(), CONFIG.rules, CALIB, "test"));
  session.add(assess(makeRep({ reachedStand: false, peakKnee: 140 }), CONFIG.rules, CALIB, "test"));
  session.halfwayBonus = 1;
  session.startT = 0;
  session.endT = 30;
  session.stopReason = "30 秒完成";
  session.validFrames = 800;
  session.totalFrames = 900;

  const summary = session.summary({ age: 72, sex: "f" });
  eq(summary.mode, "test", "test mode summary");
  eq(summary.completed, true, "full protocol is complete");
  eq(summary.fullStands, 1, "only full stands count");
  eq(summary.score, 2, "full stands plus halfway bonus");
  eq(summary.cdc.below, 10, "CDC reference for 70-74 women");
  eq(summary.belowAverage, true, "score below the reference");
  eq(summary.durationS, 30, "session duration");
  eq(summary.confidence, "medium", "confidence from valid ratio");

  const early = new Session("test");
  early.add(assess(makeRep(), CONFIG.rules, CALIB, "test"));
  early.stopReason = "使用者結束";
  const earlySummary = early.summary({ age: 72, sex: "f" });
  eq(earlySummary.completed, false, "early stop is not a complete protocol");
  eq(earlySummary.cdc, null, "no normative comparison after an early stop");
  eq(earlySummary.belowAverage, null, "no below-average flag after an early stop");

  const stopped = new Session("test");
  stopped.armSupportStop = true;
  stopped.stopReason = "手臂支撐，測試停止";
  const stoppedSummary = stopped.summary({ age: 72, sex: "f" });
  eq(stoppedSummary.score, 0, "arm support stops the test at zero");
  eq(stoppedSummary.completed, false, "arm support stop is not a complete protocol");
  eq(stoppedSummary.cdc, null, "no normative comparison after arm support");

  eq(cdcBelowAverage(72, "f", 9), true, "below reference is true");
  eq(cdcBelowAverage(72, "f", 10), false, "at reference is not below");
  eq(cdcBelowAverage(50, "f", 1), null, "outside the normative age band");
  eq(cdcBelowAverage(72, "", 1), null, "sex is required");

  const train = new Session("train");
  train.add(assess(makeRep({ loweringS: 0.4 }), CONFIG.rules, CALIB, "train"));
  const trainSummary = train.summary();
  eq(trainSummary.score, null, "training sessions have no 30 s score");
  eq(trainSummary.topTip, "慢慢坐下，控制速度", "top tip uses the Chinese cue");
}

/* ------------------------------------------------------- 5xSTS (five mode) */

/**
 * Replay the 5-rep synthetic script the way the app runs 5xSTS: the timer
 * (session.startT) starts after the 3 s countdown, and the session auto-ends
 * at the 5th seat-return with endT pinned to that rep.
 */
function runFive() {
  const source = new SyntheticSource({ fps: 30, keys: FIVE_KEYS });
  const pipeline = new AssessmentPipeline(CONFIG, { mode: "5xSTS", calib: CALIB });
  pipeline.session.startT = 3.0; // timer starts when the 3 s countdown ends
  const end = FIVE_KEYS[FIVE_KEYS.length - 1].t;
  for (let t = 0; t <= end + 1e-9; t += 1 / 30) {
    const frame = Math.round(t * 30);
    pipeline.update(source.poseAt(t, frame), frame, t);
    const n = pipeline.session.reps;
    if (n >= CONFIG.fiveMode.targetReps) {
      const rep = pipeline.session.items[n - 1].rep;
      if (rep.reachedSeat) {
        pipeline.session.endT = rep.endT;
        pipeline.session.stopReason = STOP_REASONS.fiveComplete;
        return { pipeline, autoEnded: true };
      }
    }
  }
  return { pipeline, autoEnded: false };
}

function testFiveRepReplay() {
  const { pipeline, autoEnded } = runFive();
  ok(autoEnded, "five-rep script auto-ends at the 5th seat-return");
  const labels = pipeline.session.items.map((a) => a.label);
  eq(labels.join(","), "correct,correct,low_lean,correct,correct", "five-rep label sequence");
  eq(pipeline.session.reps, 5, "exactly five reps, no extra or double counts");
  const fifth = pipeline.session.items[4].rep;
  ok(fifth.reachedSeat, "the 5th rep ends with a seat-return");
  ok(
    fifth.endT < FIVE_KEYS[FIVE_KEYS.length - 1].t,
    `5th seat-return happens inside the script (${fifth.endT} s)`,
  );
  for (const a of pipeline.session.items) {
    ok(a.rep.duration >= CONFIG.counter.minRepS, `rep ${a.rep.repId} long enough to count`);
  }
  const summary = pipeline.session.summary();
  eq(summary.mode, "5xSTS", "mode is stored as 5xSTS");
  eq(summary.score, null, "5xSTS has no CDC score");
  eq(summary.cdc, null, "5xSTS has no CDC reference comparison");
}

function testFiveSessionCompletion() {
  const { pipeline } = runFive();
  const session = pipeline.session;
  eq(session.reps, CONFIG.fiveMode.targetReps, "session ends at the target rep count");
  eq(session.stopReason, STOP_REASONS.fiveComplete, "stop reason is the 5xSTS completion");
  const summary = session.summary();
  eq(summary.completed, true, "the 5th seat-return completes the protocol");
  const fifth = session.items[4].rep;
  eq(
    summary.timeS,
    fifth.endT - session.startT,
    "time is measured from timer start to the 5th seat-return",
  );
  ok(summary.timeS > 10 && summary.timeS < 18, `plausible demo time, got ${summary.timeS}`);
  eq(summary.lowPerformance, true, "demo time is at or above the AWGS cutoff");
  eq(summary.armSupportStop, false, "clean script has no arm support");
  eq(summary.durationS, summary.timeS, "session duration equals the 5xSTS result");
}

function testFiveArmSupportAbort() {
  const session = new Session("5xSTS");
  session.add(assess(makeRep({ maxWristRatio: 0.9 }), CONFIG.rules, CALIB, "5xSTS"));
  eq(session.items[0].label, "arm_support", "arm support is detected in 5xSTS mode");
  session.armSupportStop = true;
  session.startT = 0;
  session.endT = 8.4;
  session.stopReason = STOP_REASONS.fiveArmSupport;
  const summary = session.summary();
  eq(summary.completed, false, "arm-support session stays unfinished");
  eq(summary.timeS, null, "no time result for an unfinished session");
  eq(summary.lowPerformance, null, "no cutoff classification without a time");
  eq(summary.score, null, "no score in 5xSTS mode");
  eq(summary.armSupportStop, true, "the abort is recorded");
}

function testFiveCutoffClassification() {
  eq(CONFIG.fiveMode.cutoffS, 12.0, "AWGS 2019 cutoff stays at 12 s");
  eq(fiveLowPerformance(11.9), false, "11.9 s is not low performance");
  eq(fiveLowPerformance(12.0), true, "12.0 s is low performance");
  eq(fiveLowPerformance(null), null, "missing time gives no classification");

  const fast = new Session("5xSTS");
  fast.startT = 0;
  fast.endT = 11.9;
  fast.stopReason = STOP_REASONS.fiveComplete;
  const fastSummary = fast.summary();
  eq(fastSummary.timeS, 11.9, "11.9 s session keeps its time");
  eq(fastSummary.lowPerformance, false, "11.9 s classifies as OK (< 12 s)");

  const slow = new Session("5xSTS");
  slow.startT = 0;
  slow.endT = 12.0;
  slow.stopReason = STOP_REASONS.fiveComplete;
  const slowSummary = slow.summary();
  eq(slowSummary.timeS, 12.0, "12.0 s session keeps its time");
  eq(slowSummary.lowPerformance, true, "12.0 s classifies as low (>= 12 s)");
  eq(slowSummary.completed, true, "12.0 s session is complete");
}

function testCompletedByMode() {
  // The 30 s test keeps its exact legacy behavior after the refactor.
  eq(STOP_REASONS.testComplete, "30 秒完成", "legacy 30 s stop reason unchanged");
  const done = new Session("test");
  done.stopReason = STOP_REASONS.testComplete;
  eq(done.summary().completed, true, "full 30 s protocol is complete");
  const early = new Session("test");
  early.stopReason = "使用者結束";
  eq(early.summary().completed, false, "30 s early stop is not complete");
  const arm = new Session("test");
  arm.armSupportStop = true;
  arm.stopReason = STOP_REASONS.testArmSupport;
  eq(arm.summary().completed, false, "30 s arm-support stop is not complete");

  // 5xSTS derives completion from its own mode, not a hard-coded string.
  const fiveDone = new Session("5xSTS");
  fiveDone.stopReason = STOP_REASONS.fiveComplete;
  eq(fiveDone.summary().completed, true, "full 5xSTS protocol is complete");
  const fiveEarly = new Session("5xSTS");
  fiveEarly.stopReason = "使用者結束";
  eq(fiveEarly.summary().completed, false, "5xSTS early stop is not complete");

  // Training has no protocol: always completed, whatever the reason.
  const train = new Session("train");
  train.stopReason = "示範完成";
  eq(train.summary().completed, true, "training sessions are always completed");
}

/* ------------------------------------------------- timeline feeder (demo) */

/**
 * Replay a script through TimelineFeeder the way the app's demo loop feeds
 * frames, then run the same auto-end rule the app applies to 5xSTS.
 */
function replayThroughFeeder({ keys, mode, tickHz }) {
  const source = new SyntheticSource({ fps: 30, keys });
  const pipeline = new AssessmentPipeline(CONFIG, { mode, calib: CALIB });
  if (mode === "5xSTS") pipeline.session.startT = 3.0; // after the countdown
  const feeder = new TimelineFeeder({ fps: source.fps });
  const totalS = source.duration + 1.0; // past the app's duration + 0.8 end check
  const ticks = tickHz > 0 ? Math.ceil(totalS * tickHz) : 1;
  let autoEnded = false;
  for (let tick = 0; tick < ticks && !autoEnded; tick += 1) {
    const t = tickHz > 0 ? Math.min(tick / tickHz, totalS) : totalS;
    for (const i of feeder.steps(t)) {
      const stepT = i / source.fps;
      pipeline.update(source.poseAt(stepT, i), i, stepT);
      if (mode !== "5xSTS") continue;
      const n = pipeline.session.reps;
      if (n >= CONFIG.fiveMode.targetReps && pipeline.session.items[n - 1].rep.reachedSeat) {
        pipeline.session.endT = pipeline.session.items[n - 1].rep.endT;
        pipeline.session.stopReason = STOP_REASONS.fiveComplete;
        autoEnded = true; // the app stops feeding here (sessionEnded)
        break;
      }
    }
  }
  if (!autoEnded) pipeline.session.endT = totalS;
  return pipeline;
}

function testFeederSixtyHz() {
  // At 60 Hz rAF the 30 Hz timeline advances ~0.5 frame per tick, so the
  // feeder should hand out roughly every other step, with no gaps or repeats.
  const feeder = new TimelineFeeder({ fps: 30 });
  const seen = new Set();
  let prev = -1;
  let fed = 0;
  for (let tick = 0; tick < 600; tick += 1) {
    const t = tick / 60; // 10 s of wall clock
    for (const i of feeder.steps(t)) {
      eq(i, prev + 1, "60 Hz feed is consecutive");
      ok(!seen.has(i), `frame ${i} is never fed twice`);
      seen.add(i);
      prev = i;
      fed += 1;
    }
  }
  ok(fed >= 290 && fed <= 310, `~300 frames in 10 s at 60 Hz, got ${fed}`);
  eq(seen.size, fed, "all fed frames are distinct");
}

function testFeederOneFps() {
  // Throttled to 1 fps, each tick is ~1 s behind: every missed 30 Hz step
  // must be fed, still consecutive and never repeating.
  const feeder = new TimelineFeeder({ fps: 30 });
  const seen = new Set();
  let prev = -1;
  let fed = 0;
  for (let tick = 0; tick <= 10; tick += 1) {
    const steps = feeder.steps(tick); // one rAF tick per second
    eq(steps.length, tick === 0 ? 1 : 30, `throttled tick ${tick} feeds all ~30 missing steps`);
    for (const i of steps) {
      eq(i, prev + 1, "1 fps feed is consecutive");
      ok(!seen.has(i), `frame ${i} is never fed twice`);
      seen.add(i);
      prev = i;
      fed += 1;
    }
  }
  eq(fed, 301, "11 s of timeline is complete after 11 throttled ticks");
}

function testFeederCatchUpCap() {
  // A tab hidden for 40 s delivers one tick 40 s behind: the burst is capped
  // at maxCatchUpSteps, then the index jumps forward to now.
  const feeder = new TimelineFeeder({ fps: 30, maxCatchUpSteps: 900 });
  const steps = feeder.steps(40);
  eq(steps.length, 900, "burst is capped at maxCatchUpSteps");
  eq(steps[0], 0, "burst starts at the first unfed frame");
  eq(steps[steps.length - 1], 899, "burst stays consecutive up to the cap");
  const next = feeder.steps(40.5);
  eq(next.length, 15, "next tick feeds only the new frames");
  eq(next[0], 1201, "the index jumped forward past the skipped frames");
  ok(next[0] > steps[steps.length - 1], "the jump never goes back to old frames");
  // Never rewinds: stale or repeated timestamps feed nothing.
  eq(feeder.steps(1).length, 0, "a stale timestamp feeds nothing");
  eq(feeder.steps(40.5).length, 0, "the same timestamp never feeds twice");
}

function testFeederDemoReplayThrottled() {
  // Result contract: whatever the rAF pacing — 60 Hz, 1 fps throttling, or a
  // fully hidden tab that catches up in one burst — the demos must produce
  // their documented rep counts and label sequences.
  for (const [name, tickHz] of [
    ["60 Hz", 60],
    ["1 fps", 1],
    ["one burst", 0],
  ]) {
    const train = replayThroughFeeder({ keys: DEMO_KEYS, mode: "train", tickHz });
    eq(
      train.session.items.map((a) => a.label).join(","),
      "correct,correct,incomplete_stand,arm_support,low_lean,not_upright,fast_lowering",
      `${name}: 30 s demo label sequence`,
    );
    eq(train.session.reps, 7, `${name}: 30 s demo rep count`);
    eq(train.session.correct, 2, `${name}: two correct demo reps`);

    const five = replayThroughFeeder({ keys: FIVE_KEYS, mode: "5xSTS", tickHz });
    eq(
      five.session.items.map((a) => a.label).join(","),
      "correct,correct,low_lean,correct,correct",
      `${name}: 5xSTS demo label sequence`,
    );
    eq(five.session.reps, 5, `${name}: 5xSTS auto-ends with exactly five reps`);
    eq(five.session.stopReason, STOP_REASONS.fiveComplete, `${name}: 5xSTS stop reason`);
  }
}

/**
 * Replay TEST_KEYS through TimelineFeeder — the app's throttled-tab path — and
 * stop at the 30 s timer, exactly like the app's sessionEnded.
 */
function replayTestDemoThroughFeeder(tickHz) {
  const source = new SyntheticSource({ fps: 30, keys: TEST_KEYS });
  const pipeline = new AssessmentPipeline(CONFIG, { mode: "test", calib: CALIB });
  const startT = CONFIG.testMode.countdownS;
  const endT = startT + CONFIG.testMode.durationS;
  const feeder = new TimelineFeeder({ fps: source.fps });
  const totalS = source.duration + 1.0; // past the app's duration + 0.8 end check
  const ticks = tickHz > 0 ? Math.ceil(totalS * tickHz) : 1;
  let started = false;
  let ended = false;
  for (let tick = 0; tick < ticks && !ended; tick += 1) {
    const t = tickHz > 0 ? Math.min(tick / tickHz, totalS) : totalS;
    for (const i of feeder.steps(t)) {
      const stepT = i / source.fps;
      pipeline.update(source.poseAt(stepT, i), i, stepT);
      if (!started && stepT >= startT) {
        // The app resets the session inside handleFrame once the countdown ends.
        pipeline.beginSession("test", CALIB);
        pipeline.session.startT = startT;
        started = true;
      }
      if (stepT >= endT) {
        ended = true;
        break;
      }
    }
  }
  ok(started, `${tickHz} fps: feeder runs past the countdown`);
  ok(ended, `${tickHz} fps: feeder reaches the 30 s timer`);
  pipeline.session.endT = endT;
  pipeline.session.stopReason = STOP_REASONS.testComplete;
  return pipeline;
}

function testFeederTestDemoReplay() {
  // Same result contract for the 30 s test demo: throttled rAF ticks must not
  // change the rep count, the labels, or a positive score.
  const reference = runTestDemo();
  const expectedLabels = reference.session.items.map((a) => a.label).join(",");
  for (const [name, tickHz] of [
    ["60 Hz", 60],
    ["1 fps", 1],
  ]) {
    const pipeline = replayTestDemoThroughFeeder(tickHz);
    eq(
      pipeline.session.items.map((a) => a.label).join(","),
      expectedLabels,
      `${name}: test demo label sequence`,
    );
    eq(pipeline.session.reps, 10, `${name}: test demo rep count`);
    const summary = pipeline.session.summary({ age: null, sex: null });
    eq(summary.completed, true, `${name}: 30 s demo completes`);
    ok(summary.score > 0, `${name}: 30 s score is positive, got ${summary.score}`);
  }
}

/* ------------------------------------------------- FEAT-02 tracking guard */
function validFeatures(valid = true) {
  return { valid, side: "left", joints: {} };
}

function testTrackingGuard() {
  const guard = new TrackingGuard(CONFIG);
  const pose = syntheticPose({ frameIdx: 0, t: 0, knee: 92, lean: 8 });

  let r = guard.update(pose, validFeatures(true), 0);
  eq(r.state, TRACKING_STATE.OK, "a full body in frame is OK");
  eq(r.abort, false, "no abort while visible");

  // One dropped frame must never abort a test.
  r = guard.update(null, validFeatures(false), 1);
  eq(r.lost, true, "a missing frame counts as lost");
  eq(r.episode, true, "the first lost frame opens an episode");
  eq(r.abort, false, "one dropped frame does not abort");
  r = guard.update(pose, validFeatures(true), 1.1);
  eq(r.recovered, true, "getting the person back is reported");
  eq(guard.lostS, 0, "recovery clears the lost-time accumulator");

  // Continuous loss aborts at maxLostS.
  guard.update(null, validFeatures(false), 10);
  r = guard.update(null, validFeatures(false), 10 + CONFIG.tracking.maxLostS);
  eq(r.abort, true, "continuous loss beyond maxLostS aborts the test");
  eq(r.lostS, CONFIG.tracking.maxLostS, "lost time is measured");
  eq(guard.lostEpisodes, 2, "two separate lost episodes are counted");

  // Ankle below the bottom edge -> too close, step back.
  const clipped = syntheticPose({ frameIdx: 0, t: 0, knee: 92, lean: 8 });
  clipped.points[SIDE_IDX.left.ankle] = [640, 710];
  r = new TrackingGuard(CONFIG).update(clipped, validFeatures(true), 0);
  eq(r.state, TRACKING_STATE.CLIPPED_BOTTOM, "ankle below the frame is CLIPPED_BOTTOM");

  // Hip/shoulder at the left edge -> step toward the centre.
  const side = syntheticPose({ frameIdx: 0, t: 0, knee: 92, lean: 8 });
  side.points[SIDE_IDX.left.hip] = [6, 300];
  side.points[SIDE_IDX.left.shoulder] = [12, 200];
  r = new TrackingGuard(CONFIG).update(side, validFeatures(true), 0);
  eq(r.state, TRACKING_STATE.CLIPPED_SIDE, "body at the edge is CLIPPED_SIDE");
  eq(r.side, "left", "the clipped side is reported");

  // Almost nothing visible -> likely a dark room.
  const dark = syntheticPose({ frameIdx: 0, t: 0, knee: 92, lean: 8 });
  for (const i of [11, 23, 25, 27, 12, 24, 26, 28]) dark.visibility[i] = 0.1;
  r = new TrackingGuard(CONFIG).update(dark, validFeatures(false), 0);
  eq(r.state, TRACKING_STATE.LOW_VISIBILITY, "low visibility is reported");
}

/* ------------------------------------------------- FEAT-01/03 session data */
function testLostTrackingSummary() {
  const session = new Session("test");
  session.add(assess(makeRep(), CONFIG.rules, CALIB, "test"));
  session.trackingLost = true;
  session.stopReason = STOP_REASONS.testLostTracking;
  session.startT = 0;
  session.endT = 12;

  const s = session.summary({ age: 72, sex: "f" });
  eq(s.completed, false, "lost tracking is not a completed protocol");
  eq(s.score, null, "missing data has no score (never a fabricated 0)");
  eq(s.cdc, null, "no age/sex comparison without a valid test");
  eq(s.belowAverage, null, "no below-average claim without a valid test");
  eq(s.trackingLost, true, "the lost flag is kept for the UI");
  eq(s.stopReason, STOP_REASONS.testLostTracking, "stop reason preserved");
  ok(Array.isArray(s.repLabels), "per-rep labels are exported for the report");

  const five = new Session("5xSTS");
  five.add(assess(makeRep(), CONFIG.rules, CALIB, "5xSTS"));
  five.trackingLost = true;
  five.stopReason = STOP_REASONS.fiveLostTracking;
  five.startT = 0;
  five.endT = 12;
  const f = five.summary();
  eq(f.timeS, null, "no 5xSTS time from missing data");
  eq(f.lowPerformance, null, "no cutoff comparison from missing data");
}

function testArmSupportNeutral() {
  const session = new Session("train");
  const assisted = assess(
    makeRep({ maxWristRatio: 0.95 }),
    CONFIG.rules,
    CALIB,
    "train",
  );
  ok(assisted.errors.includes("arm_support"), "the rule still emits arm_support");
  session.add(assisted);
  session.add(assess(makeRep(), CONFIG.rules, CALIB, "train"));
  eq(session.armSupportReps, 1, "arm-assisted reps are counted, not dropped");

  const s = session.summary();
  eq(s.armSupportReps, 1, "summary exposes the assisted count");
  eq(s.reps, 2, "an assisted rep still counts as a completed rep");
  eq(s.score, null, "training has no standardized score");
  eq(s.repLabels[0], "arm_support", "per-rep label keeps the rule output");
}

/* ------------------------------------ live coaching during the movement */
function testLiveCoach() {
  const coach = new LiveCoach(CONFIG);
  const feat = (over) => ({ valid: true, trunkLean: 30, wristRatio: 0.2, ...over });

  eq(
    coach.update({ counterState: UNKNOWN, features: feat(), t: 0 }).key,
    COACH.START,
    "before the first rep the screen says how to start",
  );
  const start = coach.update({ counterState: SIT, features: feat(), t: 0.5 });
  eq(start.key, COACH.START, "seated keeps the start instruction");
  ok(start.arrow[1] === "up", "the start prompt points up at the hip");

  // A rise with a real forward lean is left alone, even though the body is
  // already straightening (instantaneous lean drops below the threshold).
  eq(
    coach.update({ counterState: RISING, features: feat({ trunkLean: 42 }), t: 1.0 }).key,
    COACH.RISE,
    "a rise with a good forward lean is not corrected",
  );
  eq(
    coach.update({ counterState: RISING, features: feat({ trunkLean: 8 }), t: 1.4 }).key,
    COACH.RISE,
    "the peak lean of this rise is what counts, not the current lean",
  );

  // Person who never leans forward: after the grace period, say so.
  const noLean = new LiveCoach(CONFIG);
  noLean.update({ counterState: RISING, features: feat({ trunkLean: 5 }), t: 0 });
  eq(
    noLean.update({ counterState: RISING, features: feat({ trunkLean: 5 }), t: 0.1 }).key,
    COACH.RISE,
    "no 'lean forward' during the grace period",
  );
  const lean = noLean.update({ counterState: RISING, features: feat({ trunkLean: 5 }), t: 1.5 });
  eq(lean.key, COACH.LEAN, "an upright rise earns the forward-lean prompt");
  eq(lean.arrow[0], "shoulder", "the lean prompt points at the shoulder");

  eq(
    coach.update({ counterState: STAND, features: feat({ trunkLean: 35 }), t: 3 }).key,
    COACH.UPRIGHT,
    "still leaning at the top asks for the chest up",
  );
  eq(
    coach.update({ counterState: STAND, features: feat({ trunkLean: 6 }), t: 3 }).key,
    COACH.SEAT,
    "once upright, the next action is to sit back down",
  );
  eq(
    coach.update({ counterState: LOWERING, features: feat({ trunkLean: 20 }), t: 4 }).key,
    COACH.LOWER,
    "lowering is coached as a controlled descent",
  );

  // Arm support is neutral unless strict: the same table as FEEDBACK_POLICY.
  const arms = feat({ wristRatio: 0.95 });
  eq(
    coach.update({ counterState: SIT, features: arms, t: 5 }).key,
    COACH.START,
    "hand support is not mentioned when the policy is neutral",
  );
  eq(
    coach.update({ counterState: SIT, features: arms, strictArm: true, t: 5 }).key,
    COACH.ARMS,
    "strict arm policy corrects hand support live",
  );

  // Occluded joints must not produce a guess.
  eq(
    coach.update({ counterState: RISING, features: feat({ valid: false }), t: 6 }),
    null,
    "invalid features stay silent",
  );

  // The arrow spec has the shape draw.js expects.
  for (const [key, spec] of Object.entries(COACH_ARROW)) {
    ok(Array.isArray(spec) && spec.length === 2, `${key} has a [joint, direction] arrow`);
    ok(typeof COACH_TEXT[key] === "string" && COACH_TEXT[key].length > 0, `${key} has text`);
  }
}

/* --------------------------------------------- voice commands (accessibility) */
function testVoiceCommander() {
  // 1. No SpeechRecognition in this environment (Node): not supported.
  const dummyVoice = { speak: () => {}, stop: () => {} };
  const commander = new VoiceCommander(dummyVoice);
  eq(commander.supported, false, "no SpeechRecognition in Node");
  eq(commander.start(), false, "start() returns false when unsupported");
  eq(commander.listening, false, "not listening when unsupported");

  // 2. Mocked SpeechRecognition: verify command routing.
  const calls = [];
  const mockVoice = { speak: (t) => calls.push(`speak:${t}`), stop: () => {} };
  const mockRec = {
    lang: null,
    continuous: null,
    interimResults: null,
    start: () => {},
    stop: () => {},
    onresult: null,
    onerror: null,
    onend: null,
    _emit(transcript) {
      if (this.onresult) {
        this.onresult({ results: [{ [0]: { transcript } }] });
      }
    },
  };
  const orig = globalThis.SpeechRecognition;
  globalThis.SpeechRecognition = class {
    constructor() {
      return mockRec;
    }
  };
  try {
    const c2 = new VoiceCommander(mockVoice);
    eq(c2.supported, true, "supported when SpeechRecognition exists");
    c2.onCommand = (transcript) => calls.push(`cmd:${transcript}`);
    eq(c2.start(), true, "start() returns true when supported");
    eq(c2.listening, true, "listening after start");

    mockRec._emit("開始校正");
    ok(calls.some((c) => c === "cmd:開始校正"), "route \"開始校正\"");

    mockRec._emit("結束");
    ok(calls.some((c) => c === "cmd:結束"), "route \"結束\"");

    mockRec._emit("幫助");
    ok(calls.some((c) => c === "cmd:幫助"), "route \"幫助\"");

    c2.stop();
    eq(c2.listening, false, "stop() clears listening");
  } finally {
    globalThis.SpeechRecognition = orig;
  }
}

/* --------------------------------------------- FEAT-04 quick mode helpers */
function testQuickModeSettings() {
  eq(parseDeepLink(""), null, "no query means no override");
  eq(parseDeepLink("?debug=1"), null, "unrelated params are ignored");

  const patch = parseDeepLink("?quick=1&mode=5xSTS&target=5&strict_arm=0");
  eq(patch.quick, true, "quick=1 enables quick mode");
  eq(patch.mode, "5xSTS", "mode is parsed");
  eq(patch.target, 5, "target is parsed");
  eq(patch.strictArm, false, "strict_arm=0 turns the strict prescription off");
  eq(parseDeepLink("?mode=dance"), null, "an unknown mode is rejected");
  eq(parseDeepLink("?target=99"), null, "an out-of-range target is rejected");

  eq(sanitizeSettings({ quick: "1" }).quick, true, "boolean strings are accepted");
  eq(sanitizeSettings({ target: "4" }).target, 4, "numeric strings are accepted");
  eq("junk" in sanitizeSettings({ junk: 1 }), false, "unknown keys are dropped");

  eq(resumeMode([], DEFAULT_SETTINGS), "train", "first visit uses the configured mode");
  eq(
    resumeMode([{ mode: "train" }, { mode: "5xSTS" }], { mode: "test" }),
    "test",
    "the configured mode wins, so one test run cannot silence the home button",
  );
  eq(
    resumeMode([{ mode: "5xSTS" }], {}),
    "5xSTS",
    "legacy settings without a mode fall back to the last session",
  );

  const link = buildQuickLink("https://example.test/app/index.html?x=1#y", {
    mode: "test",
    target: 3,
    strictArm: true,
  });
  ok(link.includes("quick=1"), "link carries quick=1");
  ok(link.includes("mode=test"), "link carries the mode");
  ok(link.includes("target=3"), "link carries the target");
  ok(link.includes("strict_arm=1"), "link carries the strict-arm flag");
  eq(link.includes("x=1"), false, "old query parameters are replaced");

  const now = new Date("2026-12-13T10:00:00Z");
  const sessions = [
    { savedAt: "2026-12-05T10:00:00Z" }, // last week
    { savedAt: "2026-12-10T10:00:00Z" },
    { savedAt: "2026-12-12T10:00:00Z" },
  ];
  const week = weeklyNarrative(sessions, now);
  eq(week.thisWeek, 2, "two sessions in the last 7 days");
  eq(week.lastWeek, 1, "one session in the previous 7 days");
  ok(week.text.includes("比上週多 1 次"), "narrative reports the improvement");
  eq(weeklyNarrative([], now), null, "first-ever visit has no narrative");
}

export function runAllTests() {
  const tests = [
    ["geometry", testGeometry],
    ["one euro", testOneEuro],
    ["side picker", testSidePicker],
    ["features and synthetic geometry", testFeatures],
    ["calibration", testCalibration],
    ["counter hysteresis", testCounterHysteresis],
    ["demo replay", testDemoReplay],
    ["test demo replay", testTestDemoReplay],
    ["demo scripts unchanged", testDemoScriptsUnchanged],
    ["rules and priority", testRules],
    ["session summary", testSessionSummary],
    ["5xSTS five-rep replay", testFiveRepReplay],
    ["5xSTS session completion", testFiveSessionCompletion],
    ["5xSTS arm-support abort", testFiveArmSupportAbort],
    ["5xSTS AWGS cutoff", testFiveCutoffClassification],
    ["session completed by mode", testCompletedByMode],
    ["feeder 60 Hz pacing", testFeederSixtyHz],
    ["feeder 1 fps catch-up", testFeederOneFps],
    ["feeder stall cap and jump", testFeederCatchUpCap],
    ["feeder demo replay under throttling", testFeederDemoReplayThrottled],
    ["feeder test demo under throttling", testFeederTestDemoReplay],
    ["tracking guard", testTrackingGuard],
    ["lost-tracking summary", testLostTrackingSummary],
    ["arm support neutral", testArmSupportNeutral],
    ["live coaching", testLiveCoach],
    ["voice commands", testVoiceCommander],
    ["quick mode settings", testQuickModeSettings],
  ];

  const results = [];
  for (const [name, fn] of tests) {
    const started = performance.now();
    try {
      fn();
      results.push({ name, pass: true, ms: performance.now() - started });
    } catch (err) {
      results.push({
        name,
        pass: false,
        ms: performance.now() - started,
        error: err?.message || String(err),
      });
    }
  }
  return results;
}

/* -------------------------------------------------------------- node entry */
// Minimal runner so `node js/tests/core.test.js` (or `npm test`) works with no
// test framework and exits non-zero on failure. tests.html imports
// runAllTests() directly and never reaches this branch: there is no `process`
// global in the browser.
if (typeof process !== "undefined" && process.versions?.node) {
  const results = runAllTests();
  for (const r of results) {
    console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name} (${r.ms.toFixed(1)} ms)`);
    if (!r.pass) console.log(`      ${r.error}`);
  }
  const failed = results.filter((r) => !r.pass).length;
  console.log(`${results.length - failed}/${results.length} PASS`);
  if (failed > 0) process.exitCode = 1;
}
