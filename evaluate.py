"""Produce the Experimental Results numbers: rep-count accuracy, error classification
(confusion matrix, precision/recall/F1) and per-frame timing.

  python evaluate.py --videos data/videos --labels data/labels --model full

Label file per video: data/labels/<video name without extension>.csv
  rep_id,start_frame,end_frame,label
  1,45,110,correct
  2,130,190,incomplete_stand
Labels: correct, arm_support, incomplete_stand, not_seated, not_upright, low_lean,
fast_lowering. If a rep has several mistakes, label the FIRST one in this order
(same priority as the app). Frame numbers: see data/README.md.

Each video is processed in two passes: pass 1 runs pose estimation once and stores the
per-frame features; pass 2 calibrates and runs counter + rules.

Calibration (--calib person, default): videos named <person>_<clip>, e.g. p1_low_lean.mp4,
are calibrated from that person's correct clip (p1_correct*), because a clip that only
shows one mistake (e.g. never standing up fully) would otherwise be taken as that person's
normal range. Videos without a person prefix or a correct clip fall back to calibrating
from themselves (--calib clip does that for every video).
"""
import argparse
import csv
import json
import platform
import re
import time
from pathlib import Path

import numpy as np

from rehab import calibration
from rehab.angles import FeatureExtractor
from rehab.assess import LABELS, assess
from rehab.config import ROOT, Config
from rehab.counter import SitToStandCounter

VIDEO_EXT = {".mp4", ".avi", ".mov", ".mkv"}
NONE = "none"          # an extra system rep (no true rep) or a missed true rep
WARMUP_FRAMES = 10


def load_labels(path: Path) -> list[dict]:
    with open(path, newline="", encoding="utf-8-sig") as fh:
        rows = list(csv.DictReader(fh))
    for r in rows:
        r["start_frame"], r["end_frame"] = int(r["start_frame"]), int(r["end_frame"])
        r["label"] = r["label"].strip()
        if r["label"] not in LABELS:
            raise ValueError(f"{path.name}: unknown label {r['label']!r}; use one of {LABELS}")
    return rows


def iou(a: tuple[int, int], b: tuple[int, int]) -> float:
    inter = max(0, min(a[1], b[1]) - max(a[0], b[0]) + 1)
    union = (a[1] - a[0] + 1) + (b[1] - b[0] + 1) - inter
    return inter / union if union > 0 else 0.0


def match(preds: list[dict], truths: list[dict], thr: float = 0.5) -> list[tuple[dict | None, dict | None]]:
    """Greedy one-to-one matching by temporal IoU >= thr. Unmatched -> (pred, None) / (None, truth)."""
    pairs = sorted(((iou((p["start_frame"], p["end_frame"]), (t["start_frame"], t["end_frame"])), i, j)
                    for i, p in enumerate(preds) for j, t in enumerate(truths)), reverse=True)
    used_p, used_t, out = set(), set(), []
    for score, i, j in pairs:
        if score < thr:
            break
        if i in used_p or j in used_t:
            continue
        used_p.add(i)
        used_t.add(j)
        out.append((preds[i], truths[j]))
    out += [(p, None) for i, p in enumerate(preds) if i not in used_p]
    out += [(None, t) for j, t in enumerate(truths) if j not in used_t]
    return out


def extract(path: Path, cfg: Config) -> dict:
    """Pass 1: pose estimation and per-frame features (the slow part)."""
    from rehab.capture import Source        # imported here so tests can import this file
    from rehab.pose import PoseEstimator    # without MediaPipe
    src = Source(str(path))
    fx = FeatureExtractor(cfg)
    frames, pose_ms, feat_ms = [], [], []
    with PoseEstimator(cfg.pose) as est:      # new landmarker per video: timestamps restart
        for fr in src:
            t0 = time.perf_counter()
            pose = est.process(fr.bgr, fr.idx, fr.t)
            t1 = time.perf_counter()
            frames.append(fx.update(pose, fr.idx, fr.t))
            t2 = time.perf_counter()
            pose_ms.append(1000 * (t1 - t0))
            feat_ms.append(1000 * (t2 - t1))
    src.release()
    return {"frames": frames, "pose_ms": pose_ms, "feat_ms": feat_ms,
            "size": f"{src.width}x{src.height}"}


def score(frames: list, calib, cfg: Config) -> tuple[list[dict], list[float]]:
    """Pass 2: counter + rules on stored features."""
    counter = SitToStandCounter(cfg.counter, calib)
    preds, rule_ms = [], []
    for f in frames:
        t0 = time.perf_counter()
        rep = counter.update(f)
        if rep is not None:
            a = assess(rep, cfg.rules, calib, "train")
            preds.append({"rep_id": rep.rep_id, "start_frame": rep.start_frame,
                          "end_frame": rep.end_frame, "label": a.label, "errors": "|".join(a.errors)})
        rule_ms.append(1000 * (time.perf_counter() - t0))
    return preds, rule_ms


def person_of(stem: str) -> str | None:
    """'p1_low_lean' -> 'p1'; names without a p<id>_ prefix -> None."""
    m = re.match(r"^(p[^_]+)_", stem)
    return m.group(1) if m else None


def pick_calibrations(stems: list[str], frames: dict[str, list], mode: str) -> dict[str, tuple]:
    """Return {stem: (Calibration | None, source stem)}."""
    out = {}
    for stem in stems:
        src = stem
        person = person_of(stem)
        if mode == "person" and person is not None:
            refs = sorted(s for s in stems if s.startswith(f"{person}_correct"))
            if refs:
                src = refs[0]
        out[stem] = (calibration.from_series(frames[src]), src)
    return out


def round_calib(calib) -> dict | None:
    if calib is None:
        return None
    return {k: (round(v, 1) if v is not None else None) for k, v in vars(calib).items()}


def stats(xs: list[float]) -> dict:
    a = np.asarray(xs[WARMUP_FRAMES:] if len(xs) > WARMUP_FRAMES else xs)
    if a.size == 0:
        return {}
    return {"mean": round(float(a.mean()), 2), "median": round(float(np.median(a)), 2),
            "p95": round(float(np.percentile(a, 95)), 2)}


def save_confusion_png(cm: np.ndarray, labels: list[str], path: Path) -> bool:
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        return False
    fig, ax = plt.subplots(figsize=(1.1 * len(labels) + 2, 1.0 * len(labels) + 1.5))
    ax.imshow(cm, cmap="Blues")
    ax.set_xticks(range(len(labels)), labels, rotation=40, ha="right")
    ax.set_yticks(range(len(labels)), labels)
    ax.set_xlabel("System")
    ax.set_ylabel("Ground truth")
    for i in range(len(labels)):
        for j in range(len(labels)):
            ax.text(j, i, int(cm[i, j]), ha="center", va="center",
                    color="white" if cm[i, j] > cm.max() / 2 else "black")
    ax.set_title("Rep classification")
    fig.tight_layout()
    fig.savefig(path, dpi=160)
    plt.close(fig)
    return True


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--videos", default=str(ROOT / "data" / "videos"))
    p.add_argument("--labels", default=str(ROOT / "data" / "labels"))
    p.add_argument("--model", default="full", choices=["lite", "full", "heavy"])
    p.add_argument("--out", default=str(ROOT / "outputs" / "eval"))
    p.add_argument("--calib", default="person", choices=["person", "clip"],
                   help="person: calibrate from the same person's correct clip (default)")
    args = p.parse_args()

    cfg = Config()
    cfg.pose.model = args.model
    out = Path(args.out)
    (out / "predictions").mkdir(parents=True, exist_ok=True)
    videos = sorted(v for v in Path(args.videos).iterdir() if v.suffix.lower() in VIDEO_EXT)
    if not videos:
        raise SystemExit(f"No videos in {args.videos}")

    extracted = {}
    for v in videos:
        print(f"Pose: {v.name} ...", flush=True)
        extracted[v.stem] = extract(v, cfg)
    calibs = pick_calibrations([v.stem for v in videos],
                               {k: e["frames"] for k, e in extracted.items()}, args.calib)

    y_true, y_pred, per_video, pose_all, post_all = [], [], [], [], []
    for v in videos:
        e = extracted[v.stem]
        calib, calib_src = calibs[v.stem]
        preds, rule_ms = score(e["frames"], calib, cfg)
        frames = e["frames"]
        r = {"preds": preds, "size": e["size"], "frames": len(frames),
             "valid_ratio": sum(f.valid for f in frames) / max(1, len(frames)),
             "calib": round_calib(calib)}
        post_ms = [a + b for a, b in zip(e["feat_ms"], rule_ms)]
        pose_all += e["pose_ms"][WARMUP_FRAMES:]
        post_all += post_ms[WARMUP_FRAMES:]
        with open(out / "predictions" / f"{v.stem}.csv", "w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=["rep_id", "start_frame", "end_frame", "label", "errors"])
            w.writeheader()
            w.writerows(r["preds"])
        row = {"video": v.name, "size": r["size"], "frames": r["frames"],
               "valid_ratio": round(r["valid_ratio"], 3), "pred_count": len(r["preds"]),
               "calib_from": calib_src}
        label_path = Path(args.labels) / f"{v.stem}.csv"
        if label_path.exists():
            truths = load_labels(label_path)
            row["true_count"] = len(truths)
            for pr, tr in match(r["preds"], truths):
                y_true.append(tr["label"] if tr else NONE)
                y_pred.append(pr["label"] if pr else NONE)
        else:
            print(f"  (no labels: {label_path.name})")
        per_video.append(row)
        print(f"{v.name}: {row}  calib={r['calib']}")

    metrics: dict = {
        "model": args.model,
        "calibration": args.calib,
        "hardware": {"processor": platform.processor(), "machine": platform.machine(),
                     "system": f"{platform.system()} {platform.release()}",
                     "python": platform.python_version()},
        "timing_ms": {"pose": stats(pose_all), "post": stats(post_all),
                      "total": stats([a + b for a, b in zip(pose_all, post_all)])},
    }
    tot = metrics["timing_ms"]["total"]
    if tot:
        metrics["fps_from_mean_total"] = round(1000 / tot["mean"], 1)

    labelled = [r for r in per_video if "true_count" in r]
    if labelled:
        errs = [abs(r["pred_count"] - r["true_count"]) for r in labelled]
        metrics["counting"] = {
            "videos": len(labelled),
            "exact_count_accuracy": round(sum(e == 0 for e in errs) / len(errs), 3),
            "count_mae": round(float(np.mean(errs)), 3),
            "count_accuracy": round(float(np.mean([1 - e / r["true_count"] if r["true_count"] else 0.0
                                                    for e, r in zip(errs, labelled)])), 3),
        }
        from sklearn.metrics import accuracy_score, classification_report, confusion_matrix
        labels = [lab for lab in LABELS + [NONE] if lab in set(y_true) | set(y_pred)]
        matched = [(t, q) for t, q in zip(y_true, y_pred) if t != NONE and q != NONE]
        cm = confusion_matrix(y_true, y_pred, labels=labels)
        metrics["classification"] = {
            "matched_reps": len(matched),
            "missed_reps": sum(q == NONE for q in y_pred),
            "extra_reps": sum(t == NONE for t in y_true),
            "accuracy_on_matched": round(accuracy_score(*zip(*matched)), 3) if matched else None,
            "binary_correct_vs_error_accuracy": round(float(np.mean(
                [(t == "correct") == (q == "correct") for t, q in matched])), 3) if matched else None,
            "labels": labels,
            "confusion_matrix": cm.tolist(),
            "report": classification_report(y_true, y_pred, labels=labels, zero_division=0,
                                            output_dict=True),
        }
        print("\n" + classification_report(y_true, y_pred, labels=labels, zero_division=0))
        if save_confusion_png(cm, labels, out / "confusion_matrix.png"):
            print(f"Saved {out / 'confusion_matrix.png'}")

    with open(out / "per_video.csv", "w", newline="", encoding="utf-8") as fh:
        keys = ["video", "size", "frames", "valid_ratio", "pred_count", "true_count", "calib_from"]
        w = csv.DictWriter(fh, fieldnames=keys)
        w.writeheader()
        w.writerows(per_video)
    with open(out / "metrics.json", "w", encoding="utf-8") as fh:
        json.dump(metrics, fh, indent=2)
    print(json.dumps({k: v for k, v in metrics.items() if k != "classification"}, indent=2))
    print(f"Saved {out / 'metrics.json'}")


if __name__ == "__main__":
    main()
