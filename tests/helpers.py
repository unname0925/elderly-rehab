"""Synthetic sit-to-stand streams for tests (no camera, no model)."""
import numpy as np

from rehab.datatypes import FrameFeatures

FPS = 30


def ramp(a: float, b: float, seconds: float) -> list[float]:
    n = max(2, int(seconds * FPS))
    return list(np.linspace(a, b, n))


def hold(v: float, seconds: float) -> list[float]:
    return [v] * max(1, int(seconds * FPS))


def rep(sit=95.0, stand=172.0, rise_s=1.2, top_s=0.6, lower_s=1.3, seat_s=0.8) -> list[float]:
    """One complete repetition as a knee-angle trace, starting and ending seated."""
    return ramp(sit, stand, rise_s) + hold(stand, top_s) + ramp(stand, sit, lower_s) + hold(sit, seat_s)


def frames(knees: list[float], lean_rising=38.0, lean_top=5.0, wrist=0.35,
           noise: float = 0.0, seed: int = 0) -> list[FrameFeatures]:
    """Turn a knee trace into FrameFeatures. Trunk lean is high while rising
    (knee increasing), low near standing."""
    rng = np.random.default_rng(seed)
    out = []
    for i, k in enumerate(knees):
        k = float(k + (rng.normal(0, noise) if noise else 0.0))
        rising = i > 0 and knees[i] > knees[i - 1]
        lean = lean_top if k > 160 else (lean_rising if rising else 15.0)
        out.append(FrameFeatures(
            frame_idx=i, t=i / FPS, valid=True, knee=k, hip=k - 2, trunk_lean=lean,
            wrist_ratio=wrist, hip_y=400.0 if k < 110 else 300.0, body_px=600.0))
    return out
