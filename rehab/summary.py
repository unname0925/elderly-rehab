"""Session summary: counts, per-error counts, a summary screen and a CSV log."""
import csv
from collections import Counter
from datetime import datetime
from pathlib import Path

import numpy as np

from .assess import CUES, ERRORS
from .datatypes import Assessment
from .feedback import GREEN, GREY, WHITE, YELLOW, text


class Summary:
    def __init__(self):
        self.items: list[Assessment] = []

    def add(self, a: Assessment) -> None:
        self.items.append(a)

    @property
    def reps(self) -> int:
        return len(self.items)

    @property
    def correct(self) -> int:
        return sum(a.correct for a in self.items)

    @property
    def full_stands(self) -> int:
        return sum(a.rep.reached_stand for a in self.items)

    def error_counts(self) -> Counter:
        return Counter(e for a in self.items for e in a.errors)

    def top_tip(self) -> str | None:
        counts = self.error_counts()
        if not counts:
            return None
        code = max(ERRORS, key=lambda e: counts.get(e, 0))
        return CUES[code]

    def render(self, width: int, height: int, extra_lines: list[str] | None = None,
               footer: str | None = "Press any key to close") -> np.ndarray:
        img = np.full((height, width, 3), (40, 32, 24), np.uint8)
        s = height / 720
        y = 80 * s
        text(img, "Session summary", (40 * s, y), 1.6 * s, WHITE, 3)
        y += 80 * s
        text(img, f"Reps: {self.reps}", (40 * s, y), 1.3 * s, WHITE, 3)
        text(img, f"Correct: {self.correct}", (420 * s, y), 1.3 * s, GREEN, 3)
        y += 60 * s
        for line in extra_lines or []:
            text(img, line, (40 * s, y), 1.0 * s, YELLOW, 2)
            y += 50 * s
        counts = self.error_counts()
        for code in ERRORS:
            if counts.get(code):
                text(img, f"{CUES[code]}: {counts[code]}", (60 * s, y), 0.9 * s, GREY, 2)
                y += 45 * s
        tip = self.top_tip()
        if tip:
            text(img, f"Tip for next time: {tip}", (40 * s, y + 20 * s), 1.0 * s, YELLOW, 2)
        elif self.reps:
            text(img, "Great job - every rep was correct!", (40 * s, y + 20 * s), 1.0 * s, GREEN, 2)
        if footer:
            text(img, footer, (40 * s, height - 30 * s), 0.7 * s, GREY, 1)
        return img

    def save_csv(self, out_dir: Path) -> Path:
        out_dir.mkdir(parents=True, exist_ok=True)
        path = out_dir / f"session_{datetime.now():%Y%m%d_%H%M%S}.csv"
        fields = ["rep_id", "start_frame", "end_frame", "start_t", "end_t", "label", "errors",
                  "reached_stand", "reached_seat", "peak_knee", "peak_hip", "max_lean_rising",
                  "lean_at_top", "max_wrist_ratio", "lowering_s", "min_seat_gap"]
        with open(path, "w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=fields)
            w.writeheader()
            for a in self.items:
                r = a.rep
                w.writerow({
                    "rep_id": r.rep_id, "start_frame": r.start_frame, "end_frame": r.end_frame,
                    "start_t": round(r.start_t, 3), "end_t": round(r.end_t, 3),
                    "label": a.label, "errors": "|".join(a.errors),
                    "reached_stand": r.reached_stand, "reached_seat": r.reached_seat,
                    "peak_knee": _r(r.peak_knee), "peak_hip": _r(r.peak_hip),
                    "max_lean_rising": _r(r.max_lean_rising), "lean_at_top": _r(r.lean_at_top),
                    "max_wrist_ratio": _r(r.max_wrist_ratio, 3), "lowering_s": _r(r.lowering_s, 3),
                    "min_seat_gap": _r(r.min_seat_gap, 3),
                })
        return path


def _r(x, nd: int = 1):
    return "" if x is None else round(x, nd)
