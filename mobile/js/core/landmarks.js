/** BlazePose 33-landmark indices and side selection (no MediaPipe import). */

export const NOSE = 0;
export const L_SHOULDER = 11;
export const R_SHOULDER = 12;
export const L_ELBOW = 13;
export const R_ELBOW = 14;
export const L_WRIST = 15;
export const R_WRIST = 16;
export const L_HIP = 23;
export const R_HIP = 24;
export const L_KNEE = 25;
export const R_KNEE = 26;
export const L_ANKLE = 27;
export const R_ANKLE = 28;
export const L_HEEL = 29;
export const R_HEEL = 30;
export const L_FOOT = 31;
export const R_FOOT = 32;

export const SIDE_IDX = {
  left: {
    shoulder: L_SHOULDER,
    elbow: L_ELBOW,
    wrist: L_WRIST,
    hip: L_HIP,
    knee: L_KNEE,
    ankle: L_ANKLE,
    heel: L_HEEL,
    foot: L_FOOT,
  },
  right: {
    shoulder: R_SHOULDER,
    elbow: R_ELBOW,
    wrist: R_WRIST,
    hip: R_HIP,
    knee: R_KNEE,
    ankle: R_ANKLE,
    heel: R_HEEL,
    foot: R_FOOT,
  },
};

/** Choose the side facing the camera, with hysteresis to avoid flicker. */
export class SidePicker {
  constructor(margin) {
    this.margin = margin;
    this.side = null;
  }

  score(pose, side) {
    const idx = SIDE_IDX[side];
    return ["shoulder", "hip", "knee", "ankle"].reduce(
      (sum, name) => sum + (pose.visibility[idx[name]] ?? 0),
      0,
    );
  }

  update(pose) {
    const left = this.score(pose, "left");
    const right = this.score(pose, "right");
    const best = left >= right ? "left" : "right";
    if (this.side === null || Math.abs(left - right) > this.margin) {
      this.side = best;
    }
    return this.side;
  }
}
