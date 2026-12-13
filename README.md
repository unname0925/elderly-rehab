# Elderly Rehabilitation Movement Assessment System

A laptop webcam watches an older adult doing **chair sit-to-stand** exercises, counts the
reps, and shows how to fix mistakes with **arrows and short cues** - or a green check when
the rep is correct. Final project for *Computer Vision*, National Chung Cheng University.

> Not a medical device. It does not diagnose anything.

## Pipeline

| Step | Module | Method |
| --- | --- | --- |
| 1 Capture | `rehab/capture.py` | OpenCV webcam / video file |
| 2 Pose | `rehab/pose.py` | MediaPipe Pose Landmarker (BlazePose, 33 landmarks), VIDEO mode |
| 3 Filter | `rehab/angles.py` | visibility threshold, camera-facing side, One Euro smoothing |
| 4 Angles | `rehab/angles.py` | theta = arccos(BA.BC / (\|BA\|\|BC\|)) on pixel coordinates |
| 5 Reps | `rehab/counter.py` | finite-state machine with calibrated hysteresis + debounce |
| 6 Quality | `rehab/assess.py` | rule-based checks, thresholds in `rehab/config.py` |
| 7 Temporal | (optional) | DTW against a reference rep |
| 8 Feedback | `rehab/feedback.py`, `rehab/summary.py` | skeleton, arrows, check mark, session summary |

Rules (side view): full stand, sit all the way back down, enough forward lean while rising,
upright at the top, no arm support, controlled lowering (training mode only).
Test mode follows the CDC STEADI 30-Second Chair Stand protocol.

## Install

Python **3.12** recommended (3.11-3.14 work).

```bash
python -m venv .venv
.venv\Scripts\activate            # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt    # Intel Mac: requirements-intel-mac.txt
python scripts/download_models.py  # skip if models/*.task is already in the repo
python -m pytest -q                # unit tests, no camera needed
```

Do **not** follow online tutorials that use `mp.solutions.pose`: it was removed from
mediapipe in 0.10.30. This project uses the Tasks API (`PoseLandmarker`).

## Run

```bash
python main.py                               # webcam 0, training mode
python main.py --source 1                    # another camera (IR / virtual cameras shift the index)
python main.py --source data/videos/a.mp4    # video file - demo fallback
python main.py --mode test --age 72 --sex f  # 30-second chair stand test with CDC norms
python main.py --model lite                  # slower laptops
python main.py --record outputs/demo.mp4     # save the overlaid video
```

Keys: `q` / `Esc` finish and show the summary, `r` reset the counts.
A CSV log of every rep is saved to `outputs/`.

### Live demo, step by step

1. Place a solid chair (no wheels, no armrests) side-on to the camera, 2-3 m away.
2. Start `python main.py`. Sit, arms crossed: the app records the seated pose (calibration).
3. Stand up tall and hold still: the app records the standing pose.
4. Do 3 correct reps: green check + "Good!", the rep count goes up.
5. Show each mistake once: stop half-way, lean back while rising, push on the thighs,
   drop onto the seat. Each one shows its arrow and cue.
6. Press `q`: the session summary appears.
7. Fallback: `python main.py --source data/videos/demo.mp4`.

### Video demo window (recorded videos)

For a demo without a live camera, turn recorded side-view videos into overlaid videos:

```bash
python gui.py                      # Windows: or double-click run_gui.bat
```

Drop video files on the window (or click it to choose them), pick Training or
30-second test, and wait. Each video becomes `outputs/<name>_overlay.mp4` (H.264, plays in
PowerPoint and on phones) with the skeleton, knee angle, rep count, cues, arrows and a
4-second summary screen at the end, plus a per-rep CSV. Calibration is estimated from
the whole video, so start and end the clip seated and trim walking in and out.
Any input (4K, 60 or 120 fps, portrait or landscape) is first brought to the live-camera
standard, long side 1280 px and at most 30 fps (`VideoInputConfig` in `rehab/config.py`), so
the rules see the same frame rate as the camera; the output has the same size and rate.
Drag-and-drop uses `tkinterdnd2` (in `requirements.txt`); without it, click to choose files.

## Mobile app (PWA) prototype

A separate, product-oriented mobile version lives in [mobile/](mobile/). It keeps the same
assessment core but runs as an installable PWA with a large-type interface for older adults,
a camera setup check, guided calibration, a 30-second chair stand test, local-only session
history, and a camera-free demo mode.

```powershell
cd mobile
py -m http.server 8765 --bind 127.0.0.1
# open http://127.0.0.1:8765/index.html
# core tests: http://127.0.0.1:8765/tests.html
```

The Python app and its 12/14 code freeze are unchanged. The mobile app is deliberately
positioned as general wellness / exercise-form feedback, not a medical device or diagnostic
tool. See [mobile/README.md](mobile/README.md) and
[mobile/docs/privacy-and-claims.md](mobile/docs/privacy-and-claims.md).

## Evaluation (Experimental Results slide)

1. Record and label test videos: see [data/README.md](data/README.md).
2. Run:

```bash
python evaluate.py --videos data/videos --labels data/labels --model full
```

Output in `outputs/eval/`: `metrics.json` (count accuracy, MAE, classification accuracy,
per-class precision/recall/F1, timing in ms for pose and post-processing, FPS, hardware),
`confusion_matrix.png`, `per_video.csv`, `predictions/*.csv`.
Run it with `--model lite` and `--model full` to compare speed.

## Using AI assistants

Project context for any AI tool is in [AGENTS.md](AGENTS.md) (Claude Code reads it through
`CLAUDE.md`, Copilot through `.github/copilot-instructions.md`). Ready-to-paste task prompts
per role: [docs/ai-tasks.md](docs/ai-tasks.md).

## Repository layout

```
main.py            live app
gui.py             demo window: recorded video -> overlaid video
evaluate.py        accuracy + timing numbers from labelled videos
rehab/             pipeline modules (see table above)
  datatypes.py     dataclasses passed between modules
  landmarks.py     landmark indices, camera-facing side
  calibration.py   per-user seated / standing reference
  video_render.py  two-pass video -> overlaid video (used by gui.py)
scripts/           download_models.py, label_tool.py
tests/             unit tests on synthetic data
data/              labels (videos are shared outside git)
docs/              course requirements, posters, slides
models/            MediaPipe .task files
```

## Team

| Role | Modules | Member | Share |
| --- | --- | --- | --- |
| A Architecture & integration | `main.py`, `capture.py`, `config.py`, README, live demo | | 20% |
| B Pose estimation | `pose.py`, `landmarks.py`, `angles.py`, speed measurements | | 20% |
| C Movement analysis | `counter.py`, `calibration.py`, `assess.py`, threshold tuning | | 20% |
| D Interface & feedback | `feedback.py`, `summary.py`, demo video | | 20% |
| E Experiments & data | recording, labelling, `evaluate.py`, results slide | | 20% |

Team: 陳柏竣, 溫旻軒, 林哲宇, 柯信汶, 林宗緯

## References

- Bazarevsky et al., *BlazePose: On-device Real-time Body Pose tracking*, CVPR Workshops 2020.
- CDC STEADI, *30-Second Chair Stand* assessment.
- Cobo et al., *Automatic and Real-Time Computation of the 30-Seconds Chair-Stand Test*, Sensors 2020 (calibrated hysteresis).
- Casiez et al., *1 Euro Filter*, CHI 2012.
