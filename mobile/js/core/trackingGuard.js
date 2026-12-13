/**
 * Frame-composition and tracking-loss guard (FEAT-02).
 *
 * Pure, DOM-free, and MediaPipe-free: it takes the same PoseFrame/FrameFeatures
 * pair the rest of the core uses, so every branch is testable in Node without a
 * camera. It answers two different questions:
 *
 *  1. "Why can't I see you properly?" -> OK | CLIPPED_BOTTOM | CLIPPED_SIDE |
 *     LOW_VISIBILITY, so the UI can point in a direction instead of saying
 *     "看不到人".
 *  2. "For how long have I not been able to measure?" -> lostS / abort, so a
 *     standardized test can refuse to produce a score from missing data
 *     instead of reporting a fabricated zero.
 */
import { SIDE_IDX } from "./landmarks.js";

export const TRACKING_STATE = {
  OK: "OK",
  CLIPPED_BOTTOM: "CLIPPED_BOTTOM",
  CLIPPED_SIDE: "CLIPPED_SIDE",
  LOW_VISIBILITY: "LOW_VISIBILITY",
};

/** Short spoken/spoken-equivalent hints. English code, zh-Hant sentence. */
export const TRACKING_HINT = {
  OK: "",
  CLIPPED_BOTTOM: "請往後退一步",
  CLIPPED_SIDE: "請往中間站一點",
  LOW_VISIBILITY: "光線太暗，請開燈",
};

/** The joints that must be usable for a sit-to-stand measurement. */
const KEY_JOINTS = ["shoulder", "hip", "knee", "ankle"];

export class TrackingGuard {
  /**
   * @param {object} config the CONFIG object (tracking block is read here).
   */
  constructor(config) {
    const t = config.tracking ?? {};
    this.bottomY = t.bottomY ?? 0.95;
    this.topY = t.topY ?? 0.02;
    this.sideMargin = t.sideMargin ?? 0.08;
    this.lowVisibility = t.lowVisibility ?? 0.5;
    this.maxLostS = t.maxLostS ?? 2.0;
    this.reset();
  }

  reset() {
    this.lostSince = null;
    this.lostS = 0;
    this.state = TRACKING_STATE.OK;
    this.side = null;
    this.episode = false;
    this.recovered = false;
    this.lostEpisodes = 0;
    this.maxLostSeen = 0;
  }

  /**
   * @param {object|null} pose PoseFrame (pixel points + visibility)
   * @param {object|null} features FrameFeatures from the extractor
   * @param {number} t timeline seconds
   * @returns {{state: string, side: string|null, lost: boolean, lostS: number,
   *            abort: boolean, episode: boolean, recovered: boolean}}
   */
  update(pose, features, t) {
    const wasLost = this.lostSince !== null;
    const usable = Boolean(features?.valid);
    const composition = this.composition(pose, features);

    if (!usable) {
      if (this.lostSince === null) {
        this.lostSince = t;
        this.lostEpisodes += 1;
        this.episode = true;
      } else {
        this.episode = false;
      }
      this.lostS = Math.max(0, t - this.lostSince);
      this.maxLostSeen = Math.max(this.maxLostSeen, this.lostS);
      this.state = composition.state === TRACKING_STATE.OK
        ? TRACKING_STATE.LOW_VISIBILITY
        : composition.state;
      this.side = composition.side;
      return this.result(true);
    }

    // A valid frame ends any lost episode and clears the accumulator, so a
    // single dropped frame can never abort a test.
    if (wasLost) this.recovered = true;
    this.lostSince = null;
    this.lostS = 0;
    this.state = composition.state;
    this.side = composition.side;
    return this.result(false);
  }

  result(lost) {
    const r = {
      state: this.state,
      side: this.side,
      lost,
      lostS: this.lostS,
      abort: lost && this.lostS >= this.maxLostS,
      episode: this.episode,
      recovered: this.recovered,
    };
    // One-shot flags: consumed by the caller on the frame they fire.
    this.episode = false;
    this.recovered = false;
    return r;
  }

  /** Geometric composition of the visible person. Never mutates state. */
  composition(pose, features) {
    const none = { state: TRACKING_STATE.OK, side: null };
    if (!pose?.points || !pose?.visibility) return none;

    const W = pose.width || 1;
    const H = pose.height || 1;
    const V = pose.visibility;
    const P = pose.points;
    const left = SIDE_IDX.left;
    const right = SIDE_IDX.right;

    let visSum = 0;
    for (const name of KEY_JOINTS) {
      visSum += Math.max(V[left[name]] ?? 0, V[right[name]] ?? 0);
    }
    const meanVis = visSum / KEY_JOINTS.length;
    if (meanVis < this.lowVisibility) {
      return { state: TRACKING_STATE.LOW_VISIBILITY, side: null };
    }

    // Use the side the extractor chose (the one facing the camera). Fall back
    // to the other side when its key joints are more visible (occlusion).
    const sum = (idx) => KEY_JOINTS.reduce((s, n) => s + (V[idx[n]] ?? 0), 0);
    const chosen = features?.side === "right" ? right : left;
    const other = features?.side === "right" ? left : right;
    const idx = sum(chosen) >= sum(other) ? chosen : other;

    const ankleY = (P[idx.ankle]?.[1] ?? 0) / H;
    const kneeY = (P[idx.knee]?.[1] ?? 0) / H;
    const hipY = (P[idx.hip]?.[1] ?? 0) / H;
    const shoulderY = (P[idx.shoulder]?.[1] ?? 0) / H;
    if (ankleY > this.bottomY || kneeY > this.bottomY || hipY > this.bottomY) {
      return { state: TRACKING_STATE.CLIPPED_BOTTOM, side: null };
    }
    // Head/upper body above the top edge also means "too close".
    const headY = features?.joints?.nose?.[1] ?? P[0]?.[1];
    const headRatio = headY === undefined ? shoulderY : headY / H;
    if (headRatio < this.topY) {
      return { state: TRACKING_STATE.CLIPPED_BOTTOM, side: null };
    }

    const hipX = (P[idx.hip]?.[0] ?? 0) / W;
    const shoulderX = (P[idx.shoulder]?.[0] ?? 0) / W;
    if (hipX < this.sideMargin || shoulderX < this.sideMargin) {
      return { state: TRACKING_STATE.CLIPPED_SIDE, side: "left" };
    }
    if (hipX > 1 - this.sideMargin || shoulderX > 1 - this.sideMargin) {
      return { state: TRACKING_STATE.CLIPPED_SIDE, side: "right" };
    }

    return { state: TRACKING_STATE.OK, side: null };
  }
}
