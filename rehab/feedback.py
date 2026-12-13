"""Step 8: on-screen feedback for older users: one large message at a time,
thick strokes, high contrast, and shape + colour together (arrow, check) so the
meaning does not rely on colour alone.

cv2.putText only has ASCII Hershey fonts: it cannot draw a check mark or Chinese,
so the check is drawn with lines and all text is English.
"""
import cv2
import numpy as np

from .assess import ARROWS, CUES
from .config import FeedbackConfig
from .datatypes import Assessment, FrameFeatures

FONT = cv2.FONT_HERSHEY_DUPLEX
WHITE = (255, 255, 255)
BLACK = (0, 0, 0)
GREEN = (60, 200, 60)
ORANGE = (0, 140, 255)
YELLOW = (0, 220, 255)
GREY = (180, 180, 180)

BONES = [("shoulder", "hip"), ("hip", "knee"), ("knee", "ankle"), ("ankle", "heel"),
         ("heel", "foot"), ("ankle", "foot"), ("shoulder", "elbow"), ("elbow", "wrist")]


def text(img, s: str, org, scale: float = 1.0, color=WHITE, thickness: int = 2) -> None:
    """Text with a black outline so it stays readable on any background."""
    org = (int(org[0]), int(org[1]))
    cv2.putText(img, s, org, FONT, scale, BLACK, thickness + 4, cv2.LINE_AA)
    cv2.putText(img, s, org, FONT, scale, color, thickness, cv2.LINE_AA)


def text_size(s: str, scale: float, thickness: int = 2) -> tuple[int, int]:
    (w, h), _ = cv2.getTextSize(s, FONT, scale, thickness + 4)
    return w, h


def panel(img, x0: int, y0: int, x1: int, y1: int, color=BLACK, alpha: float = 0.55) -> None:
    """Semi-transparent filled rectangle (in place)."""
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(img.shape[1], x1), min(img.shape[0], y1)
    if x1 <= x0 or y1 <= y0:
        return
    roi = img[y0:y1, x0:x1]
    overlay = np.full_like(roi, color)
    cv2.addWeighted(overlay, alpha, roi, 1 - alpha, 0, dst=roi)


def check_mark(img, center, size: int, color=GREEN) -> None:
    cx, cy = center
    pts = np.array([(cx - size * 0.5, cy), (cx - size * 0.15, cy + size * 0.38),
                    (cx + size * 0.55, cy - size * 0.42)], np.int32)
    t = max(4, size // 7)
    cv2.polylines(img, [pts], False, BLACK, t + 6, cv2.LINE_AA)
    cv2.polylines(img, [pts], False, color, t, cv2.LINE_AA)


def arrow(img, start, direction, length: float, color=YELLOW) -> None:
    d = np.asarray(direction, np.float64)
    d = d / (np.linalg.norm(d) + 1e-9)
    p0 = (int(start[0]), int(start[1]))
    p1 = (int(start[0] + d[0] * length), int(start[1] + d[1] * length))
    t = max(5, int(length / 12))
    cv2.arrowedLine(img, p0, p1, BLACK, t + 6, cv2.LINE_AA, tipLength=0.35)
    cv2.arrowedLine(img, p0, p1, color, t, cv2.LINE_AA, tipLength=0.35)


FAR_GREY = (150, 150, 150)
# Lines joining the two sides, so the far limbs attach to the body.
CROSS_BONES = [("shoulder", "far_shoulder"), ("hip", "far_hip")]


def draw_far_side(img, j: dict) -> None:
    """Far-side limbs: thin grey, under the near side. Display only (not measured)."""
    far_bones = [("far_" + a, "far_" + b) for a, b in BONES] + CROSS_BONES
    for a, b in far_bones:
        if a in j and b in j:
            cv2.line(img, tuple(map(int, j[a])), tuple(map(int, j[b])), FAR_GREY, 3, cv2.LINE_AA)
    for name, p in j.items():
        if name.startswith("far_"):
            cv2.circle(img, tuple(map(int, p)), 5, FAR_GREY, -1, cv2.LINE_AA)


def draw_skeleton(img, f: FrameFeatures) -> None:
    j = f.joints
    draw_far_side(img, j)
    for a, b in BONES:
        if a in j and b in j:
            pa, pb = tuple(map(int, j[a])), tuple(map(int, j[b]))
            cv2.line(img, pa, pb, BLACK, 9, cv2.LINE_AA)
            cv2.line(img, pa, pb, WHITE, 4, cv2.LINE_AA)
    for name, p in j.items():
        if name == "nose" or name.startswith("far_"):
            continue
        cv2.circle(img, tuple(map(int, p)), 9, BLACK, -1, cv2.LINE_AA)
        cv2.circle(img, tuple(map(int, p)), 6, YELLOW if name == "knee" else GREEN, -1, cv2.LINE_AA)


def draw_angles(img, f: FrameFeatures) -> None:
    j = f.joints
    if f.knee is not None and "knee" in j:
        x, y = j["knee"]
        text(img, f"{f.knee:.0f} deg", (x + 18 * f.facing - (110 if f.facing < 0 else 0), y + 8), 0.8)
    if f.trunk_lean is not None and "hip" in j:
        x, y = j["hip"]
        # On the side the person faces away from, so it never sits under an arrow.
        lx = x - 150 if f.facing > 0 else x + 25
        text(img, f"lean {f.trunk_lean:.0f}", (lx, y + 8), 0.7, GREY)


class Overlay:
    """Keeps the latest cue / check mark on screen long enough to read."""

    def __init__(self, cfg: FeedbackConfig):
        self.cfg = cfg
        self.cue: str | None = None
        self.cue_code: str | None = None
        self.cue_until = 0.0
        self.check_until = 0.0

    def on_assessment(self, a: Assessment, t: float) -> None:
        if a.correct:
            self.check_until = t + self.cfg.check_hold_s
            self.cue, self.cue_code, self.cue_until = "Good!", None, t + self.cfg.check_hold_s
        else:
            code = a.errors[0]
            self.cue, self.cue_code, self.cue_until = CUES[code], code, t + self.cfg.cue_hold_s
            self.check_until = 0.0

    def render(self, img, f: FrameFeatures, t: float, hud: dict, message: str | None = None) -> None:
        """hud keys: reps, correct, mode, state, fps, timer (optional)."""
        h, w = img.shape[:2]
        u = h / 720                                  # layout unit: scales with resolution
        fs = self.cfg.font_scale * u                 # text scale

        if f.joints:
            draw_skeleton(img, f)
            draw_angles(img, f)

        # Top-left: counters (the most important numbers, biggest text).
        reps = f"Reps: {hud.get('reps', 0)}"
        corr = f"Correct: {hud.get('correct', 0)}"
        rw, rh = text_size(reps, 0.9 * fs, 3)
        cw, ch = text_size(corr, 0.75 * fs, 3)
        pad = int(16 * u)
        panel_r, panel_b = max(rw, cw) + 2 * pad, rh + ch + 3 * pad + int(8 * u)
        panel(img, 0, 0, panel_r, panel_b)
        text(img, reps, (pad, pad + rh), 0.9 * fs, WHITE, 3)
        text(img, corr, (pad, 2 * pad + rh + ch + int(4 * u)), 0.75 * fs, GREEN, 3)

        # Top-right: mode and timer.
        right = [hud.get("mode", "")]
        if hud.get("timer") is not None:
            right.append(f"Time: {max(0.0, hud['timer']):.0f} s")
        top = 0
        if any(w - text_size(line, 0.55 * fs)[0] - pad < panel_r + pad for line in right):
            top = panel_b                            # narrow (portrait) frame: go below the panel
        for i, line in enumerate(right):
            tw, th = text_size(line, 0.55 * fs)
            text(img, line, (w - tw - pad, top + pad + th + i * (th + pad)), 0.55 * fs)
        small = f"{hud.get('state', '')}  {hud.get('fps', 0):.0f} FPS"
        text(img, small, (10, h - 12), 0.5 * u, GREY, 1)

        # Arrow at the joint that needs to move.
        if self.cue_code in ARROWS and t < self.cue_until:
            joint, direction = ARROWS[self.cue_code]
            if joint in f.joints:
                vec = {"up": (0, -1), "down": (0, 1), "forward": (f.facing, 0),
                       "back": (-f.facing, -0.7)}[direction]
                arrow(img, f.joints[joint], vec, 0.14 * h)

        if t < self.check_until:
            check_mark(img, (w - int(120 * u), top + int(190 * u)), int(150 * u))

        # Bottom banner: one message at a time. A prompt (calibration, visibility)
        # overrides the rep cue.
        line, color = None, WHITE
        if message:
            line, color = message, WHITE
        elif self.cue and t < self.cue_until:
            line, color = self.cue, (GREEN if self.cue_code is None else YELLOW)
        if line:
            scale = 0.95 * fs
            tw, th = text_size(line, scale, 3)
            if tw > w - 40:                          # shrink long prompts to fit
                scale *= (w - 40) / tw
                tw, th = text_size(line, scale, 3)
            base = h - int(40 * u)                   # text baseline
            panel(img, 0, base - th - pad, w, base + pad, alpha=0.6)
            text(img, line, ((w - tw) // 2, base), scale, color, 3)
