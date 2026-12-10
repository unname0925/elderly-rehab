# Copilot instructions

Read `AGENTS.md` at the repo root for the full project context. Most important points:

- Python 3.12, OpenCV + MediaPipe **Tasks API** (`mp.tasks.vision.PoseLandmarker`).
  Never use `mp.solutions.pose` (removed in mediapipe 0.10.30). Never add `opencv-python`.
- All thresholds live in `rehab/config.py`. Modules exchange only the dataclasses in
  `rehab/datatypes.py`; MediaPipe objects never leave `rehab/pose.py`.
- Compute angles on pixel x, y (not normalized, not z). Do not flip frames before pose estimation.
- `cv2.putText` cannot draw "✓" or Chinese: on-screen text is English; use `feedback.check_mark()`.
- Code, comments and UI text in English; explanations to the team in Traditional Chinese.
- Run `python -m pytest -q` after changes. Code freeze 12/14; prefer small, safe changes.
