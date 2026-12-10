"""Elderly Rehabilitation Movement Assessment System - sit-to-stand coach.

Examples:
  python main.py                              # webcam 0, training mode, with calibration
  python main.py --source 1                   # another camera
  python main.py --source data/videos/a.mp4   # video file (demo fallback)
  python main.py --mode test --age 72 --sex f # CDC 30-second chair stand test
  python main.py --record outputs/demo.mp4    # save the overlaid video for the demo

Keys: q / Esc = finish and show summary, r = reset counts.
"""
import argparse
import sys
import time

import cv2

from rehab import calibration
from rehab.angles import FeatureExtractor
from rehab.assess import ARM_SUPPORT, assess
from rehab.capture import Source
from rehab.config import ROOT, Config, cdc_below_average
from rehab.counter import RISING, SitToStandCounter
from rehab.feedback import Overlay
from rehab.pose import PoseEstimator
from rehab.summary import Summary

PREP_S = 3.0      # time to get into position before a calibration phase records
HOLD_S = 2.0      # recording time of each calibration phase


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--source", default="0", help="camera index or video file path (default 0)")
    p.add_argument("--exercise", default="sit_to_stand", choices=["sit_to_stand"])
    p.add_argument("--mode", default="train", choices=["train", "test"],
                   help="train: full feedback; test: CDC 30-second chair stand")
    p.add_argument("--model", default="full", choices=["lite", "full", "heavy"])
    p.add_argument("--calib", dest="calib", action="store_true", default=None,
                   help="run the sit/stand calibration (default: on for cameras, off for files)")
    p.add_argument("--no-calib", dest="calib", action="store_false")
    p.add_argument("--width", type=int, default=1280)
    p.add_argument("--height", type=int, default=720)
    p.add_argument("--record", help="save the overlaid video to this .mp4 path")
    p.add_argument("--no-display", action="store_true", help="run without a window (video files)")
    p.add_argument("--age", type=int, help="age for CDC norms (test mode)")
    p.add_argument("--sex", choices=["m", "f"], help="sex for CDC norms (test mode)")
    return p.parse_args()


class Recorder:
    """VideoWriter that measures the real camera fps from the first frames,
    so the saved video plays back at the right speed."""

    def __init__(self, path: str, fixed_fps: float | None):
        self.path, self.fps = path, fixed_fps
        self.buffer: list = []
        self.writer = None

    def write(self, img, t: float) -> None:
        if self.writer is None:
            self.buffer.append((img.copy(), t))
            if self.fps is None and len(self.buffer) >= 60:
                span = self.buffer[-1][1] - self.buffer[0][1]
                self.fps = (len(self.buffer) - 1) / span if span > 0 else 30.0
            if self.fps is not None:
                self._open(img)
            return
        self.writer.write(img)

    def _open(self, img) -> None:
        h, w = img.shape[:2]
        self.writer = cv2.VideoWriter(self.path, cv2.VideoWriter_fourcc(*"mp4v"), self.fps, (w, h))
        for frame, _ in self.buffer:
            self.writer.write(frame)
        self.buffer.clear()

    def close(self) -> None:
        if self.writer is None and self.buffer:
            self.fps = self.fps or 30.0
            self._open(self.buffer[0][0])
        if self.writer is not None:
            self.writer.release()


def main() -> int:
    args = parse_args()
    cfg = Config()
    cfg.pose.model = args.model

    try:
        src = Source(args.source, args.width, args.height)
        est = PoseEstimator(cfg.pose)
    except (RuntimeError, FileNotFoundError) as e:
        print(e, file=sys.stderr)
        return 1
    print(f"Source: {args.source}  {src.width}x{src.height} @ {src.fps:.0f} fps  model: {args.model}")

    use_calib = args.calib if args.calib is not None else not src.is_file
    display = not args.no_display
    fx = FeatureExtractor(cfg)
    counter = SitToStandCounter(cfg.counter)
    overlay = Overlay(cfg.feedback)
    summary = Summary()
    recorder = Recorder(args.record, src.fps if src.is_file else None) if args.record else None

    phase = "calib_sit" if use_calib else ("countdown" if args.mode == "test" else "exercise")
    phase_t0: float | None = None
    rec = calibration.PhaseRecorder()
    calib = None
    retry = False             # last calibration attempt failed: say why during the next one
    test_t0: float | None = None
    test_failed = False
    halfway_bonus = 0
    fps = 0.0
    last_loop = time.perf_counter()
    stop_reason = "end of video"

    if display:
        cv2.namedWindow(cfg.feedback.window_name, cv2.WINDOW_NORMAL)

    for frame in src:
        t = frame.t
        if phase_t0 is None:
            phase_t0 = t

        t_pose = time.perf_counter()
        pose = est.process(frame.bgr, frame.idx, t)
        t_post = time.perf_counter()
        feats = fx.update(pose, frame.idx, t)
        message = None
        elapsed = t - phase_t0

        # ---------------------------------------------------------- phases
        if phase in ("calib_sit", "calib_stand"):
            what = "Sit still on the chair, arms crossed" if phase == "calib_sit" else "Stand up tall and hold still"
            if elapsed < PREP_S:
                message = f"{what}  ({PREP_S - elapsed:.0f})"
                if retry:
                    message = "Whole body not visible - step back. " + message
            elif elapsed < PREP_S + HOLD_S:
                message = "Hold still..."
                rec.add(feats)
            elif phase == "calib_sit":
                if len(rec) < 10:
                    phase_t0, rec, retry = t, calibration.PhaseRecorder(), True
                else:
                    sit_rec, rec, retry = rec, calibration.PhaseRecorder(), False
                    phase, phase_t0 = "calib_stand", t
            else:
                calib = calibration.from_phases(sit_rec, rec)
                if calib is None:
                    phase_t0, rec, retry = t, calibration.PhaseRecorder(), True
                else:
                    retry = False
                    counter.set_calibration(calib)
                    print(f"Calibrated: sit knee {calib.sit_knee:.0f}, stand knee {calib.stand_knee:.0f} "
                          f"-> thresholds {counter.sit_threshold:.0f} / {counter.stand_threshold:.0f}")
                    phase, phase_t0 = ("countdown" if args.mode == "test" else "exercise"), t

        elif phase == "countdown":
            if elapsed < 3:
                message = f"Sit down, arms crossed. Starting in {3 - elapsed:.0f}"
            else:
                phase, test_t0 = "exercise", t
                counter.reset()
                message = "Go!"

        elif phase == "exercise":
            rep = counter.update(feats)
            if rep is not None:
                a = assess(rep, cfg.rules, calib, args.mode)
                summary.add(a)
                overlay.on_assessment(a, t)
                if args.mode == "test" and ARM_SUPPORT in a.errors:
                    test_failed = True
            if not feats.valid:
                message = "Turn sideways and step back: whole body in view"
            if args.mode == "test" and test_t0 is not None:
                if test_failed:
                    stop_reason = "test stopped: arms were used"
                    phase = "done"
                elif t - test_t0 >= cfg.test_mode.duration_s:
                    # CDC: more than halfway up at 30 s counts as a stand.
                    if counter.state == RISING and feats.knee is not None \
                            and counter.rise_fraction(feats.knee) > 0.5:
                        halfway_bonus = 1
                    stop_reason = "30 seconds finished"
                    phase = "done"
        t_end = time.perf_counter()

        # ---------------------------------------------------------- drawing
        now = time.perf_counter()
        dt = now - last_loop
        last_loop = now
        if dt > 0:
            fps = 1 / dt if fps == 0 else 0.9 * fps + 0.1 / dt
        hud = {
            "reps": summary.full_stands if args.mode == "test" else summary.reps,
            "correct": summary.correct,
            "mode": "30 s test" if args.mode == "test" else "Training",
            "state": f"{counter.state}  pose {1000 * (t_post - t_pose):.0f} ms  "
                     f"post {1000 * (t_end - t_post):.1f} ms",
            "fps": fps,
            "timer": (cfg.test_mode.duration_s - (t - test_t0)) if test_t0 is not None else None,
        }
        img = frame.bgr
        overlay.render(img, feats, t, hud, message)
        if recorder:
            recorder.write(img, t)

        if display:
            cv2.imshow(cfg.feedback.window_name, img)
            key = cv2.waitKey(1) & 0xFF
            if key in (ord("q"), 27):
                stop_reason = "stopped by user"
                break
            if key == ord("r"):
                summary, halfway_bonus = Summary(), 0
                counter.reset()
            if cv2.getWindowProperty(cfg.feedback.window_name, cv2.WND_PROP_VISIBLE) < 1:
                stop_reason = "window closed"
                break
        if phase == "done":
            break

    src.release()
    est.close()
    if recorder:
        recorder.close()
        print(f"Saved video: {args.record}")

    # ---------------------------------------------------------- summary
    extra = []
    if args.mode == "test":
        score = 0 if test_failed else summary.full_stands + halfway_bonus
        extra.append(f"30-second chair stand score: {score}  ({stop_reason})")
        if args.age and args.sex:
            below = cdc_below_average(args.age, args.sex, score)
            if below is not None:
                extra.append("Below average for age - consider talking to your doctor"
                             if below else "At or above average for age")
    csv_path = summary.save_csv(ROOT / "outputs")
    print(f"Reps: {summary.reps}  correct: {summary.correct}  errors: {dict(summary.error_counts())}")
    for line in extra:
        print(line)
    print(f"Saved log: {csv_path}")

    if display:
        cv2.imshow(cfg.feedback.window_name, summary.render(src.width or 1280, src.height or 720, extra))
        cv2.waitKey(0)
        cv2.destroyAllWindows()
    return 0


if __name__ == "__main__":
    sys.exit(main())
