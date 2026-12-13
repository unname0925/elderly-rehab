/**
 * Golden-vector cross-validation: JS core engine vs the Python reference.
 *
 * "Two implementations, one spec." A committed fixture (produced by
 * mobile/tools/export_golden_vectors.py) contains a deterministic synthetic
 * landmark sequence AND the expected results of running the real Python
 * reference engine (rehab.angles -> rehab.counter -> rehab.assess, no
 * mediapipe) over it. This test replays the SAME landmarks through the same
 * entry path the app uses (AssessmentPipeline: features -> counter -> assess)
 * and asserts, per docs/product-vision-and-agent-plan.md 6.3:
 *
 *   - per-frame knee/hip/trunk angles within +/-2 deg
 *     (plus hipY/bodyPx within 1 px, wristRatio within 0.02),
 *   - rep start/end frames within +/-2 frames,
 *   - assessment error codes exactly equal, order-sensitive.
 *
 * This file intentionally does NOT modify js/core/*: if a comparison fails,
 * that is a finding (a port bug or a real engine divergence), not something
 * to paper over by changing the engine.
 *
 * Run from the repo root (fixtures ship with the repo):
 *
 *     node mobile/js/tests/golden.test.js
 *
 * Regenerate the fixtures after an intentional, synced config change on BOTH
 * sides (js/config.js + rehab/config.py):
 *
 *     python3 mobile/tools/export_golden_vectors.py
 *
 * Browser note: tests.html does not wire this runner yet. Fixture loading is
 * Node-only (fs via import.meta.url); in a browser every fixture group is
 * reported as SKIP instead of PASS so nothing silently pretends to verify.
 */
import { CONFIG } from "../config.js";
import { AssessmentPipeline } from "../core/pipeline.js";
import { makeCalibration } from "../core/types.js";

const SCENARIOS = ["golden_demo30s", "golden_edge"];

/* --------------------------------------------------- fixture loading (Node) */
let nodeFs = null;
let loadError = null;
const FIXTURES = new Map();
if (typeof process !== "undefined" && process.versions?.node) {
  try {
    nodeFs = await import("node:fs");
    for (const name of SCENARIOS) {
      const path = new URL(`./fixtures/${name}.json`, import.meta.url);
      FIXTURES.set(name, JSON.parse(nodeFs.readFileSync(path, "utf8")));
    }
  } catch (err) {
    loadError = err?.message || String(err);
    FIXTURES.clear();
  }
}

class Skip extends Error {}

function needFixture(name) {
  if (loadError) throw new Error(`fixture load failed: ${loadError}`);
  const fixture = FIXTURES.get(name);
  if (!fixture) throw new Skip("fixtures are only loaded under Node (run: node mobile/js/tests/golden.test.js)");
  return fixture;
}

/* -------------------------------------------------------------- replay path */

const replayCache = new Map();

/**
 * Replay one fixture through the app's own pipeline (features -> counter ->
 * assess). Returns per-frame features, finished rep events, and assessments.
 */
function replay(name, mode) {
  const key = `${name}:${mode}`;
  if (!replayCache.has(key)) {
    const fixture = FIXTURES.get(name) || needFixture(name);
    const calib = makeCalibration(fixture.meta.calibration);
    const pipeline = new AssessmentPipeline(CONFIG, { mode, calib });
    const features = [];
    const reps = [];
    const assessments = [];
    for (const lm of fixture.landmarks) {
      const pose = {
        frameIdx: lm.frame,
        t: lm.t,
        width: fixture.meta.width,
        height: fixture.meta.height,
        points: lm.points,
        visibility: lm.visibility,
      };
      const out = pipeline.update(pose, lm.frame, lm.t);
      features.push(out.features);
      if (out.rep) {
        reps.push(out.rep);
        assessments.push(out.assessment);
      }
    }
    replayCache.set(key, { features, reps, assessments });
  }
  return replayCache.get(key);
}

/* ----------------------------------------------------------------- helpers */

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

function compareFeatures(exp, act, tol, where) {
  eq(act.frameIdx, exp.frame, `${where}: frameIdx`);
  ok(Math.abs(act.t - exp.t) < 1e-9, `${where}: timestamp ${act.t} vs ${exp.t}`);
  eq(act.valid, exp.valid, `${where}: valid`);
  eq(act.side, exp.side, `${where}: side`);
  eq(act.facing, exp.facing, `${where}: facing`);
  for (const field of ["knee", "hip", "trunkLean"]) {
    if (exp[field] === null) ok(act[field] === null, `${where}: ${field} should be null`);
    else close(act[field], exp[field], tol.angleDeg, `${where}: ${field}`);
  }
  if (exp.wristRatio === null) ok(act.wristRatio === null, `${where}: wristRatio should be null`);
  else close(act.wristRatio, exp.wristRatio, tol.wristRatio, `${where}: wristRatio`);
  if (exp.hipY === null) ok(act.hipY === null, `${where}: hipY should be null`);
  else close(act.hipY, exp.hipY, tol.hipYPx, `${where}: hipY`);
  if (exp.bodyPx === null) ok(act.bodyPx === null, `${where}: bodyPx should be null`);
  else close(act.bodyPx, exp.bodyPx, tol.bodyPxPx, `${where}: bodyPx`);
}

function compareAllFeatures(fixture, name) {
  const tol = fixture.meta.tolerances;
  const { features } = replay(name, fixture.meta.modes[0]);
  const exp = fixture.expected.features;
  eq(features.length, exp.length, `${name}: feature frame count`);
  for (let i = 0; i < exp.length; i += 1) {
    compareFeatures(exp[i], features[i], tol, `${name} frame ${exp[i].frame}`);
  }
}

function compareReps(fixture, name) {
  const tol = fixture.meta.tolerances;
  const { reps } = replay(name, fixture.meta.modes[0]);
  const exp = fixture.expected.reps;
  eq(
    reps.length,
    exp.length,
    `${name}: rep count (got ${reps.length}, Python cut ${exp.length})`,
  );
  for (let i = 0; i < exp.length; i += 1) {
    const e = exp[i];
    const a = reps[i];
    eq(a.repId, e.repId, `${name} rep ${i + 1}: repId`);
    ok(
      Math.abs(a.startFrame - e.startFrame) <= tol.repFrames,
      `${name} rep ${e.repId} startFrame: expected ${e.startFrame} +/- ${tol.repFrames}, got ${a.startFrame}`,
    );
    ok(
      Math.abs(a.endFrame - e.endFrame) <= tol.repFrames,
      `${name} rep ${e.repId} endFrame: expected ${e.endFrame} +/- ${tol.repFrames}, got ${a.endFrame}`,
    );
    eq(a.reachedStand, e.reachedStand, `${name} rep ${e.repId}: reachedStand`);
    eq(a.reachedSeat, e.reachedSeat, `${name} rep ${e.repId}: reachedSeat`);
  }
}

function compareAssessments(fixture, name, mode) {
  const { assessments } = replay(name, mode);
  const exp = fixture.expected.assessments[mode];
  if (!exp) throw new Error(`${name}: fixture has no assessments for mode "${mode}"`);
  eq(assessments.length, exp.length, `${name} (${mode}): assessment count`);
  for (let i = 0; i < exp.length; i += 1) {
    const e = exp[i];
    const a = assessments[i];
    eq(a.rep.repId, e.repId, `${name} (${mode}) assessment ${i + 1}: repId`);
    eq(
      a.errors.join(","),
      e.errors.join(","),
      `${name} (${mode}) rep ${e.repId}: error codes must match exactly, in priority order`,
    );
  }
}

function checkKnownLabels(fixture, mode) {
  const labels = fixture.expected.assessments[mode].map((a) => a.label);
  eq(
    labels.join(","),
    fixture.meta.knownLabels.join(","),
    `${fixture.meta.scenario} (${mode}): labels vs the documented scenario`,
  );
}

/* ------------------------------------------------------------------- tests */

function testFixturesLoad() {
  if (loadError) throw new Error(`fixture load failed: ${loadError}`);
  for (const name of SCENARIOS) {
    const fixture = needFixture(name);
    const { meta, landmarks, expected } = fixture;
    for (const field of ["fps", "frameCount", "width", "height", "calibration", "thresholds", "tolerances", "knownLabels"]) {
      ok(meta[field] !== undefined, `${name}: meta.${field} present`);
    }
    eq(meta.fps, 30, `${name}: fps`);
    eq(landmarks.length, meta.frameCount, `${name}: frameCount matches landmarks`);
    eq(expected.features.length, meta.frameCount, `${name}: feature count matches landmarks`);
    ok(Number.isFinite(meta.thresholds.sit) && Number.isFinite(meta.thresholds.stand), `${name}: thresholds finite`);
    for (let i = 0; i < landmarks.length; i += 1) {
      const lm = landmarks[i];
      eq(lm.frame, i, `${name}: landmark frames are sequential`);
      eq(lm.points.length, 33, `${name} frame ${i}: 33 points`);
      eq(lm.visibility.length, 33, `${name} frame ${i}: 33 visibilities`);
      if (i > 0) ok(lm.t > landmarks[i - 1].t, `${name} frame ${i}: t strictly increasing`);
    }
  }
}

const demoFixture = () => needFixture("golden_demo30s");
const edgeFixture = () => needFixture("golden_edge");

function testDemoFeatures() {
  compareAllFeatures(demoFixture(), "golden_demo30s");
}
function testDemoReps() {
  compareReps(demoFixture(), "golden_demo30s");
}
function testDemoAssessmentsTrain() {
  compareAssessments(demoFixture(), "golden_demo30s", "train");
}
function testDemoAssessmentsTestMode() {
  compareAssessments(demoFixture(), "golden_demo30s", "test");
}
function testDemoKnownLabels() {
  checkKnownLabels(demoFixture(), "train");
  // The standardized-test mode disables the fast-lowering rule (train only).
  const labels = demoFixture().expected.assessments.test.map((a) => a.label);
  eq(labels[labels.length - 1], "correct", "last rep is correct under test mode (no speed rule)");
}
function testEdgeFeatures() {
  compareAllFeatures(edgeFixture(), "golden_edge");
}
function testEdgeReps() {
  compareReps(edgeFixture(), "golden_edge");
}
function testEdgeAssessmentsTrain() {
  compareAssessments(edgeFixture(), "golden_edge", "train");
}
function testEdgeKnownLabels() {
  checkKnownLabels(edgeFixture(), "train");
  const fixture = edgeFixture();
  const reps = fixture.expected.reps;
  eq(reps.length, 7, "dropout scenario still cuts 7 reps (1 lost to the long dropout)");
  // The rep that was rising when the 1.3 s dropout (> maxInvalidS) hit must
  // be gone: no rep may start or end inside/next to the long dropout window.
  const [longT0, longT1] = fixture.meta.dropoutWindows[0];
  const longF0 = Math.floor(longT0 * fixture.meta.fps);
  const longF1 = Math.ceil(longT1 * fixture.meta.fps);
  ok(
    reps[3].endFrame < longF0 && reps[4].startFrame > longF1,
    `no rep spans the long dropout (frames ${longF0}-${longF1}); gap: ` +
      `${reps[3].endFrame} -> ${reps[4].startFrame}`,
  );
  // Rep 5 (index 4) must span the short 0.3 s dropout window: a dropout
  // shorter than maxInvalidS holds the FSM state and the rep survives.
  const [shortT0, shortT1] = fixture.meta.dropoutWindows[1];
  const shortF0 = Math.floor(shortT0 * fixture.meta.fps);
  const shortF1 = Math.ceil(shortT1 * fixture.meta.fps);
  ok(
    reps[4].startFrame < shortF0 && reps[4].endFrame > shortF1,
    `short dropout (${shortF0}-${shortF1}) is survived inside rep 5 ` +
      `(${reps[4].startFrame}-${reps[4].endFrame})`,
  );
}

export function runAllTests() {
  const tests = [
    ["fixtures load and integrity", testFixturesLoad],
    ["demo30s: features vs Python (+/-2 deg)", testDemoFeatures],
    ["demo30s: reps vs Python (+/-2 frames)", testDemoReps],
    ["demo30s: assessments vs Python (train, exact)", testDemoAssessmentsTrain],
    ["demo30s: assessments vs Python (test mode)", testDemoAssessmentsTestMode],
    ["demo30s: documented label sequence", testDemoKnownLabels],
    ["edge: features vs Python (+/-2 deg)", testEdgeFeatures],
    ["edge: reps vs Python (+/-2 frames)", testEdgeReps],
    ["edge: assessments vs Python (train, exact)", testEdgeAssessmentsTrain],
    ["edge: dropout/side-switch structure", testEdgeKnownLabels],
  ];

  const results = [];
  for (const [name, fn] of tests) {
    const started = performance.now();
    try {
      fn();
      results.push({ name, pass: true, ms: performance.now() - started });
    } catch (err) {
      if (err instanceof Skip) {
        results.push({ name, pass: true, skipped: true, note: err.message, ms: performance.now() - started });
      } else {
        results.push({
          name,
          pass: false,
          ms: performance.now() - started,
          error: err?.message || String(err),
        });
      }
    }
  }
  return results;
}

/* -------------------------------------------------------------- node entry */
// Minimal runner so `node mobile/js/tests/golden.test.js` works with no test
// framework and exits non-zero on failure. tests.html does not import this
// file yet (Atlas follow-up); there is no `process` global in the browser.
if (typeof process !== "undefined" && process.versions?.node) {
  const results = runAllTests();
  for (const r of results) {
    const tag = r.skipped ? "SKIP" : r.pass ? "PASS" : "FAIL";
    console.log(`${tag}  ${r.name} (${r.ms.toFixed(1)} ms)`);
    if (r.skipped) console.log(`      ${r.note}`);
    if (!r.pass) console.log(`      ${r.error}`);
  }
  const failed = results.filter((r) => !r.pass).length;
  const skipped = results.filter((r) => r.skipped).length;
  const passed = results.length - failed - skipped;
  const suffix = skipped > 0 ? `, ${skipped} skipped` : "";
  console.log(`${passed}/${results.length} PASS${suffix}`);
  if (failed > 0) process.exitCode = 1;
}
