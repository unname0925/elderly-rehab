/**
 * Plain data passed between core modules. No DOM, camera, or MediaPipe objects
 * ever enter this layer, so the whole assessment can run in tests and replay.
 */

export function makePoseFrame({ frameIdx, t, width, height, points, visibility }) {
  return { frameIdx, t, width, height, points, visibility };
}

export function makeFeatures(frameIdx, t) {
  return {
    frameIdx,
    t,
    valid: false,
    side: "left",
    facing: 1,
    knee: null,
    hip: null,
    trunkLean: null,
    wristRatio: null,
    hipY: null,
    bodyPx: null,
    joints: {},
  };
}

export function makeCalibration({ sitKnee, standKnee, standHip = null, seatHipY = null, bodyPx = null }) {
  return { sitKnee, standKnee, standHip, seatHipY, bodyPx };
}

export class RepEvent {
  constructor(repId, startFrame, endFrame, startT, endT) {
    this.repId = repId;
    this.startFrame = startFrame;
    this.endFrame = endFrame;
    this.startT = startT;
    this.endT = endT;
    this.reachedStand = false;
    this.reachedSeat = false;
    this.peakKnee = 0.0;
    this.peakHip = 0.0;
    this.maxLeanRising = null;
    this.leanAtTop = null;
    this.maxWristRatio = null;
    this.loweringS = null;
    this.minSeatGap = null;
  }

  get duration() {
    return this.endT - this.startT;
  }
}

export class Assessment {
  constructor(rep, errors = []) {
    this.rep = rep;
    this.errors = errors;
  }

  get correct() {
    return this.errors.length === 0;
  }

  get label() {
    return this.errors.length ? this.errors[0] : "correct";
  }
}
