/**
 * MediaPipe Tasks Vision adapter. The only module that imports MediaPipe.
 * Converts normalized landmarks to pixel coordinates and returns a plain
 * PoseFrame, so the core never sees a MediaPipe object.
 */
import { FilesetResolver, PoseLandmarker } from "../../vendor/mediapipe/vision_bundle.mjs";

export class PoseEngine {
  constructor() {
    this.landmarker = null;
    this.lastTs = -1;
    this.frameIdx = 0;
    this.delegate = null;
  }

  async init({ model = "lite", config } = {}) {
    this.close();
    this.lastTs = -1;
    this.frameIdx = 0;
    const wasmPath = new URL("../../vendor/mediapipe/wasm/", import.meta.url).href;
    const modelPath = new URL(
      `../../assets/models/pose_landmarker_${model}.task`,
      import.meta.url,
    ).href;

    const fileset = await FilesetResolver.forVisionTasks(wasmPath);
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: modelPath, delegate },
      runningMode: "VIDEO",
      numPoses: 1,
      minPoseDetectionConfidence: config?.pose?.minDetectionConfidence ?? 0.5,
      minTrackingConfidence: config?.pose?.minTrackingConfidence ?? 0.5,
    });

    try {
      this.landmarker = await PoseLandmarker.createFromOptions(fileset, opts("GPU"));
      this.delegate = "GPU";
    } catch (err) {
      console.warn("GPU delegate failed, falling back to CPU", err);
      this.landmarker = await PoseLandmarker.createFromOptions(fileset, opts("CPU"));
      this.delegate = "CPU";
    }
    return this.delegate;
  }

  detect(video, tSec) {
    if (!this.landmarker) throw new Error("PoseEngine not initialized");
    const ts = Math.max(Math.floor(tSec * 1000), this.lastTs + 1);
    this.lastTs = ts;
    const result = this.landmarker.detectForVideo(video, ts);
    if (!result?.landmarks?.length) return null;

    const lms = result.landmarks[0];
    const w = video.videoWidth || 1280;
    const h = video.videoHeight || 720;
    const points = lms.map((lm) => [lm.x * w, lm.y * h]);
    const visibility = lms.map((lm) => lm.visibility ?? 0);
    return {
      frameIdx: this.frameIdx++,
      t: tSec,
      width: w,
      height: h,
      points,
      visibility,
    };
  }

  close() {
    if (this.landmarker) {
      this.landmarker.close();
      this.landmarker = null;
    }
  }
}
