"""Turn a recorded video into the same overlaid video the live app shows (demo helper).

Every input is first brought to the live-camera standard (config.VideoInputConfig:
long side <= 1280 px, <= 30 fps), whatever the phone recorded. Then two passes:
  1. pose + features for every kept frame (the slow part), then calibrate from the whole
     video (calibration.from_series), as evaluate.py does for a clip without a
     correct reference;
  2. read the video again, run counter + rules + overlay, write the output at the same
     size and frame rate.

The live camera app (main.py) is unchanged: this is an extra way to use the system.
"""
import platform
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

import cv2
import numpy as np

from . import calibration
from .angles import FeatureExtractor
from .assess import ARM_SUPPORT, assess
from .config import Config
from .counter import RISING, SitToStandCounter
from .feedback import Overlay
from .summary import Summary

SUMMARY_HOLD_S = 4.0       # summary screen appended at the end of the output video

# progress(stage, fraction 0..1); stage is "pose" or "render"
Progress = Callable[[str, float], None]


class Cancelled(Exception):
    pass


@dataclass
class RenderResult:
    output: Path
    csv: Path | None
    reps: int
    correct: int
    errors: dict
    calib: dict | None
    extra_lines: list[str] = field(default_factory=list)
    codec: str = ""
    seconds: float = 0.0


def default_output(video: Path, out_dir: Path) -> Path:
    return out_dir / f"{video.stem}_overlay.mp4"


def open_writer(path: Path, fps: float, size: tuple[int, int]) -> tuple[cv2.VideoWriter, str]:
    """H.264 plays on phones, browsers and PowerPoint; mp4v is the always-available fallback."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tries = []
    if platform.system() == "Windows":
        tries.append(("H.264", cv2.CAP_MSMF, "H264"))
    tries += [("H.264", cv2.CAP_ANY, "avc1"), ("MPEG-4", cv2.CAP_ANY, "mp4v")]
    for name, api, fourcc in tries:
        try:
            w = cv2.VideoWriter(str(path), api, cv2.VideoWriter_fourcc(*fourcc), fps, size)
        except cv2.error:
            continue
        if w.isOpened():
            return w, name
        w.release()
    raise RuntimeError(f"Cannot write video: {path}")


def input_plan(width: int, height: int, fps: float, max_side: int = 1280,
               max_fps: float = 30.0) -> tuple[tuple[int, int], int, float]:
    """(analysis/output size, keep every n-th frame, resulting fps).

    Shrinks so the long side is <= max_side (never enlarges) and drops frames so the
    rate is <= max_fps (+3% slack, so 29.97 or 30.5 fps videos are kept whole)."""
    k = min(1.0, max_side / max(width, height))
    size = (int(round(width * k / 2)) * 2, int(round(height * k / 2)) * 2)   # even sizes for H.264
    step = 1
    while fps / step > max_fps * 1.03:
        step += 1
    return size, step, fps / step


def normalized(src, size: tuple[int, int], step: int):
    """Frames of `src` at the standard size and rate, renumbered 0, 1, 2, ...
    Timestamps stay the real video time."""
    from .capture import Frame
    if hasattr(src, "cap"):                  # a capture.Source: skipped frames are only
        yield from _normalized_capture(src, size, step)    # grabbed, not converted (faster)
        return
    n = 0
    for fr in src:
        if fr.idx % step:
            continue
        img = fr.bgr
        if (img.shape[1], img.shape[0]) != size:
            img = cv2.resize(img, size, interpolation=cv2.INTER_AREA)
        yield Frame(n, fr.t, img)
        n += 1


def _normalized_capture(src, size: tuple[int, int], step: int):
    from .capture import Frame
    i = n = 0
    while True:
        if i % step:
            if not src.cap.grab():
                return
            i += 1
            continue
        ok, img = src.cap.read()
        if not ok:
            return
        if (img.shape[1], img.shape[0]) != size:
            img = cv2.resize(img, size, interpolation=cv2.INTER_AREA)
        yield Frame(n, i / src.fps, img)        # same file timestamps as capture.Source
        i += 1
        n += 1


def hud_for(summary: Summary, mode: str, timer: float | None, fps: float) -> dict:
    return {
        "reps": summary.full_stands if mode == "test" else summary.reps,
        "correct": summary.correct,
        "mode": "30 s test" if mode == "test" else "Training",
        "state": "recorded video",
        "fps": fps,
        "timer": timer,
    }


def render_video(video: str | Path, output: str | Path, mode: str = "train", model: str = "full",
                 progress: Progress | None = None, cancel: Callable[[], bool] | None = None,
                 csv_dir: str | Path | None = None) -> RenderResult:
    """Write `output` (.mp4) with skeleton, angles, counts, cues, arrows and a summary screen.

    mode "train": every rule; "test": CDC 30-second chair stand from the first frame
    (stops after 30 s, or when the arms are used)."""
    from .capture import Source            # imported here: tests import this module
    from .pose import PoseEstimator        # without MediaPipe

    video, output = Path(video), Path(output)
    t_start = time.perf_counter()
    cfg = Config()
    cfg.pose.model = model
    report = progress or (lambda stage, frac: None)
    stop = cancel or (lambda: False)

    # ---------------------------------------------------------- pass 1: pose
    src = Source(str(video))
    if not src.is_file:
        raise RuntimeError(f"Not a video file: {video}")
    vi = cfg.video_input
    size, step, fps = input_plan(src.width, src.height, src.fps, vi.max_side, vi.max_fps)
    total = max(1, src.frame_count // step)
    fx = FeatureExtractor(cfg)
    feats = []
    with PoseEstimator(cfg.pose) as est:
        for fr in normalized(src, size, step):
            feats.append(fx.update(est.process(fr.bgr, fr.idx, fr.t), fr.idx, fr.t))
            if fr.idx % 10 == 0:
                report("pose", min(1.0, fr.idx / total))
                if stop():
                    src.release()
                    raise Cancelled()
    src.release()
    if not feats:
        raise RuntimeError(f"No frames could be read from {video}")
    report("pose", 1.0)

    calib = calibration.from_series(feats)
    counter = SitToStandCounter(cfg.counter, calib)
    overlay = Overlay(cfg.feedback)
    summary = Summary()

    # ---------------------------------------------------------- pass 2: draw
    src = Source(str(video))
    writer, codec = None, ""
    test_failed, halfway_bonus, stop_reason = False, 0, "end of video"
    last_img = None
    try:
        for fr, f in zip(normalized(src, size, step), feats):
            t = fr.t
            message = None
            rep = counter.update(f)
            if rep is not None:
                a = assess(rep, cfg.rules, calib, mode)
                summary.add(a)
                overlay.on_assessment(a, t)
                if mode == "test" and ARM_SUPPORT in a.errors:
                    test_failed = True
            if not f.valid:
                message = "Turn sideways and step back: whole body in view"
            timer = None
            if mode == "test":
                timer = cfg.test_mode.duration_s - t
                if test_failed:
                    stop_reason = "test stopped: arms were used"
                elif timer <= 0:
                    if counter.state == RISING and f.knee is not None \
                            and counter.rise_fraction(f.knee) > 0.5:
                        halfway_bonus = 1
                    stop_reason = "30 seconds finished"

            img = fr.bgr
            if writer is None:
                writer, codec = open_writer(output, fps, size)
            overlay.render(img, f, t, hud_for(summary, mode, timer, fps), message)
            writer.write(img)
            last_img = img

            if fr.idx % 10 == 0:
                report("render", min(1.0, fr.idx / len(feats)))
                if stop():
                    raise Cancelled()
            if mode == "test" and stop_reason != "end of video":
                break

        # ------------------------------------------------------ summary screen
        extra = []
        if mode == "test":
            score = 0 if test_failed else summary.full_stands + halfway_bonus
            extra.append(f"30-second chair stand score: {score}  ({stop_reason})")
        if writer is not None and last_img is not None:
            card = fit(summary.render(1280, 720, extra, footer=None), *size)
            for _ in range(int(SUMMARY_HOLD_S * fps)):
                writer.write(card)
    except Exception:
        if writer is not None:
            writer.release()
            output.unlink(missing_ok=True)      # don't leave a half-written file behind
        raise
    finally:
        src.release()
    if writer is not None:
        writer.release()
    report("render", 1.0)

    csv_path = summary.save_csv(Path(csv_dir)) if csv_dir else None
    return RenderResult(
        output=output, csv=csv_path, reps=summary.reps, correct=summary.correct,
        errors=dict(summary.error_counts()),
        calib=None if calib is None else {k: (round(v, 1) if v is not None else None)
                                          for k, v in vars(calib).items()},
        extra_lines=extra, codec=codec, seconds=time.perf_counter() - t_start)


def fit(img: np.ndarray, w: int, h: int) -> np.ndarray:
    """Scale img to fit inside w x h (keeping its shape) on a matching background."""
    ih, iw = img.shape[:2]
    k = min(w / iw, h / ih)
    small = cv2.resize(img, (int(iw * k), int(ih * k)), interpolation=cv2.INTER_AREA)
    out = np.empty((h, w, 3), np.uint8)
    out[:] = img[0, 0]
    y, x = (h - small.shape[0]) // 2, (w - small.shape[1]) // 2
    out[y:y + small.shape[0], x:x + small.shape[1]] = small
    return out


def frame_sheet(video: str | Path, out_png: str | Path, n: int = 8, width: int = 1600) -> Path:
    """A strip of n evenly spaced frames, for a quick look at an output video."""
    cap = cv2.VideoCapture(str(video))
    count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    tiles = []
    for i in range(n):
        cap.set(cv2.CAP_PROP_POS_FRAMES, int((i + 0.5) * count / n))
        ok, img = cap.read()
        if ok:
            tiles.append(img)
    cap.release()
    if not tiles:
        raise RuntimeError(f"Cannot read {video}")
    th = tiles[0].shape[0]
    tiles = [cv2.resize(t, (int(t.shape[1] * th / t.shape[0]), th)) for t in tiles]
    sheet = np.hstack(tiles)
    sheet = cv2.resize(sheet, (width, int(sheet.shape[0] * width / sheet.shape[1])))
    cv2.imwrite(str(out_png), sheet)
    return Path(out_png)
