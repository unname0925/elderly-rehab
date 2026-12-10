"""Frame-accurate labelling of reps for evaluate.py.

  python scripts/label_tool.py data/videos/p1_side.mp4

Keys
  space        play / pause
  a / d        back / forward 1 frame        j / l   back / forward 10 frames
  s            mark START (person begins to rise from the seat)
  e            mark END   (buttocks back on the seat)
  0-6          save the marked rep with this label (see list on screen)
  u            undo the last saved rep
  q / Esc      save the CSV and quit
Writes data/labels/<video name>.csv (rep_id,start_frame,end_frame,label).
"""
import csv
import sys
from pathlib import Path

import cv2

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from rehab.assess import LABELS  # noqa: E402
from rehab.config import ROOT  # noqa: E402


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    video = Path(sys.argv[1])
    out = ROOT / "data" / "labels" / f"{video.stem}.csv"
    cap = cv2.VideoCapture(str(video))
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    if n <= 0:
        sys.exit(f"Cannot read {video}")

    reps: list[dict] = []
    if out.exists():
        with open(out, newline="", encoding="utf-8") as fh:
            reps = [{**r, "start_frame": int(r["start_frame"]), "end_frame": int(r["end_frame"])}
                    for r in csv.DictReader(fh)]
        print(f"Loaded {len(reps)} existing reps from {out}")

    idx, playing, start, end = 0, False, None, None
    win = "label tool"
    cv2.namedWindow(win, cv2.WINDOW_NORMAL)
    while True:
        cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
        ok, img = cap.read()
        if not ok:
            idx, playing = max(0, idx - 1), False
            continue
        lines = [f"frame {idx}/{n - 1}   start={start}  end={end}   saved reps={len(reps)}",
                 "  ".join(f"{i}:{lab}" for i, lab in enumerate(LABELS))]
        for i, line in enumerate(lines):
            cv2.putText(img, line, (10, 30 + 28 * i), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 0), 4)
            cv2.putText(img, line, (10, 30 + 28 * i), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 1)
        for r in reps:
            if r["start_frame"] <= idx <= r["end_frame"]:
                cv2.putText(img, f"rep {r['rep_id']}: {r['label']}", (10, img.shape[0] - 20),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 255, 255), 2)
        cv2.imshow(win, img)
        key = cv2.waitKey(30 if playing else 0) & 0xFF
        if playing and key == 255:
            idx = min(n - 1, idx + 1)
            continue
        if key in (ord("q"), 27):
            break
        elif key == ord(" "):
            playing = not playing
        elif key == ord("a"):
            idx = max(0, idx - 1)
        elif key == ord("d"):
            idx = min(n - 1, idx + 1)
        elif key == ord("j"):
            idx = max(0, idx - 10)
        elif key == ord("l"):
            idx = min(n - 1, idx + 10)
        elif key == ord("s"):
            start = idx
        elif key == ord("e"):
            end = idx
        elif key == ord("u") and reps:
            print("Removed", reps.pop())
        elif ord("0") <= key < ord("0") + len(LABELS):
            if start is None or end is None or end <= start:
                print("Mark start (s) and end (e) first, end after start")
                continue
            rep = {"rep_id": len(reps) + 1, "start_frame": start, "end_frame": end,
                   "label": LABELS[key - ord("0")]}
            reps.append(rep)
            print("Saved", rep)
            start = end = None

    cap.release()
    cv2.destroyAllWindows()
    reps.sort(key=lambda r: r["start_frame"])
    for i, r in enumerate(reps, 1):
        r["rep_id"] = i
    out.parent.mkdir(parents=True, exist_ok=True)
    with open(out, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=["rep_id", "start_frame", "end_frame", "label"])
        w.writeheader()
        w.writerows(reps)
    print(f"Wrote {len(reps)} reps to {out}")


if __name__ == "__main__":
    main()
