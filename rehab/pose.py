"""Steps 2-3: MediaPipe Pose Landmarker (Tasks API) -> PoseFrame with pixel coordinates.

Note: the old `mp.solutions.pose` API found in most online tutorials was REMOVED in
mediapipe 0.10.30. Only the Tasks API below works with mediapipe 1.x.
"""
import cv2
import mediapipe as mp
import numpy as np

from .config import PoseConfig
from .datatypes import PoseFrame
from .landmarks import SidePicker  # noqa: F401  (re-exported for convenience)

class PoseEstimator:
    """Wraps PoseLandmarker in VIDEO mode (synchronous, deterministic).

    Create one per video: timestamps must strictly increase within one landmarker.
    """

    def __init__(self, cfg: PoseConfig):
        if not cfg.model_path.exists():
            raise FileNotFoundError(
                f"Model not found: {cfg.model_path}\nRun: python scripts/download_models.py")
        vision = mp.tasks.vision
        options = vision.PoseLandmarkerOptions(
            base_options=mp.tasks.BaseOptions(model_asset_path=str(cfg.model_path)),
            running_mode=vision.RunningMode.VIDEO,
            num_poses=1,
            min_pose_detection_confidence=cfg.min_detection_confidence,
            min_tracking_confidence=cfg.min_tracking_confidence,
        )
        self.landmarker = vision.PoseLandmarker.create_from_options(options)
        self.last_ts_ms = -1

    def process(self, bgr: np.ndarray, frame_idx: int, t: float) -> PoseFrame | None:
        h, w = bgr.shape[:2]
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        ts_ms = max(int(t * 1000), self.last_ts_ms + 1)   # must strictly increase
        self.last_ts_ms = ts_ms
        result = self.landmarker.detect_for_video(
            mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb), ts_ms)
        if not result.pose_landmarks:
            return None
        lms = result.pose_landmarks[0]
        # Normalized x, y are divided by width and height separately: convert to pixels
        # before computing any angle, or angles are distorted on 16:9 frames.
        points = np.array([[lm.x * w, lm.y * h] for lm in lms], dtype=np.float64)
        vis = np.array([lm.visibility if lm.visibility is not None else 0.0 for lm in lms])
        return PoseFrame(frame_idx, t, w, h, points, vis)

    def close(self) -> None:
        self.landmarker.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
