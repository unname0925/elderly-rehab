/** Per-user calibration from a still seated pose and a still standing pose. */
import { median, percentile } from "./geometry.js";
import { makeCalibration } from "./types.js";

export class PhaseRecorder {
  constructor() {
    this.knee = [];
    this.hip = [];
    this.hipY = [];
    this.bodyPx = [];
  }

  add(f) {
    if (!f.valid) return;
    this.knee.push(f.knee);
    if (f.hip !== null) this.hip.push(f.hip);
    this.hipY.push(f.hipY);
    if (f.bodyPx !== null) this.bodyPx.push(f.bodyPx);
  }

  get size() {
    return this.knee.length;
  }
}

export function fromPhases(sit, stand, minFrames = 10) {
  if (sit.size < minFrames || stand.size < minFrames) return null;
  return makeCalibration({
    sitKnee: median(sit.knee),
    standKnee: median(stand.knee),
    standHip: median(stand.hip),
    seatHipY: median(sit.hipY),
    bodyPx: median(stand.bodyPx),
  });
}

/** Offline estimate for a whole recording containing several reps. */
export function fromSeries(frames, lowPct = 10, highPct = 90) {
  const valid = frames.filter((f) => f.valid);
  if (valid.length < 30) return null;
  const knees = valid.map((f) => f.knee);
  const sitKnee = percentile(knees, lowPct);
  const standKnee = percentile(knees, highPct);
  const seated = valid.filter((f) => f.knee <= sitKnee + 5);
  const standing = valid.filter((f) => f.knee >= standKnee - 5);
  return makeCalibration({
    sitKnee,
    standKnee,
    standHip: median(standing.map((f) => f.hip).filter((x) => x !== null)),
    seatHipY: median(seated.map((f) => f.hipY)),
    bodyPx: median(standing.map((f) => f.bodyPx).filter((x) => x !== null)),
  });
}
