/**
 * PoseFrame -> FrameFeatures for the body side facing the camera.
 * All angles use pixel coordinates; MediaPipe's normalized x/y have different
 * denominators and would distort angles on a 16:9 frame.
 */
import { OneEuro } from "./oneEuro.js";
import { jointAngle, trunkLean } from "./geometry.js";
import { NOSE, SIDE_IDX, SidePicker } from "./landmarks.js";
import { makeFeatures } from "./types.js";

export class FeatureExtractor {
  constructor(config) {
    this.vis = config.pose.visibilityValid;
    this.sidePicker = new SidePicker(config.pose.sideSwitchMargin);
    const s = config.smoothing;
    this.filters = {
      knee: new OneEuro(s.minCutoff, s.beta, s.dCutoff),
      hip: new OneEuro(s.minCutoff, s.beta, s.dCutoff),
      trunk: new OneEuro(s.minCutoff, s.beta, s.dCutoff),
    };
  }

  resetFilters() {
    Object.values(this.filters).forEach((f) => f.reset());
  }

  update(pose, frameIdx, t) {
    if (!pose) {
      this.resetFilters();
      return makeFeatures(frameIdx, t);
    }

    const prevSide = this.sidePicker.side;
    const side = this.sidePicker.update(pose);
    if (prevSide !== null && side !== prevSide) this.resetFilters();

    const idx = SIDE_IDX[side];
    const P = pose.points;
    const V = pose.visibility;
    const ok = (name) => (V[idx[name]] ?? 0) >= this.vis;
    const pt = (name) => [P[idx[name]][0], P[idx[name]][1]];

    const joints = {};
    for (const name of Object.keys(idx)) {
      if (ok(name)) joints[name] = pt(name);
    }
    if ((V[NOSE] ?? 0) >= this.vis) joints.nose = [P[NOSE][0], P[NOSE][1]];

    const feats = makeFeatures(frameIdx, t);
    feats.side = side;
    feats.joints = joints;
    feats.facing = FeatureExtractor.facing(joints);

    if (!(ok("hip") && ok("knee") && ok("ankle"))) {
      this.resetFilters();
      return feats;
    }

    const knee = jointAngle(pt("hip"), pt("knee"), pt("ankle"));
    if (Number.isNaN(knee)) {
      this.resetFilters();
      return feats;
    }

    feats.valid = true;
    feats.knee = this.filters.knee.filter(knee, t);
    feats.hipY = P[idx.hip][1];

    if (ok("shoulder")) {
      const hip = jointAngle(pt("shoulder"), pt("hip"), pt("knee"));
      const lean = trunkLean(pt("shoulder"), pt("hip"));
      if (!Number.isNaN(hip)) feats.hip = this.filters.hip.filter(hip, t);
      if (!Number.isNaN(lean)) feats.trunkLean = this.filters.trunk.filter(lean, t);
      feats.bodyPx = P[idx.ankle][1] - P[idx.shoulder][1];

      const torso = Math.hypot(
        pt("shoulder")[0] - pt("hip")[0],
        pt("shoulder")[1] - pt("hip")[1],
      );
      if (ok("wrist") && torso > 1e-6) {
        feats.wristRatio =
          Math.hypot(
            pt("wrist")[0] - pt("shoulder")[0],
            pt("wrist")[1] - pt("shoulder")[1],
          ) / torso;
      }
    }
    return feats;
  }

  /** +1 if the person faces image-right, -1 if image-left. */
  static facing(joints) {
    if (joints.foot && joints.heel) return joints.foot[0] >= joints.heel[0] ? 1 : -1;
    if (joints.nose && joints.shoulder) return joints.nose[0] >= joints.shoulder[0] ? 1 : -1;
    return 1;
  }
}
