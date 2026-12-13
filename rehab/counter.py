"""Step 5: cut the knee-angle stream into repetitions with a finite-state machine.

States:  SIT -> RISING -> STAND -> LOWERING -> SIT   (one rep = SIT ... back to SIT)

Hysteresis: the knee must go ABOVE sit_threshold to leave SIT and ABOVE stand_threshold
to reach STAND; between the two thresholds nothing changes, so jitter near one threshold
cannot double-count. Every transition must also hold for `debounce_frames` valid frames.

Half-done movements still end a rep, so assess.py can name the mistake:
  * rising, then sinking back before reaching STAND  -> reached_stand = False
  * lowering, then rising again before reaching SIT   -> reached_seat  = False
"""
from collections import deque
from dataclasses import dataclass

from .config import CounterConfig
from .datatypes import Calibration, FrameFeatures, RepEvent

UNKNOWN, SIT, RISING, STAND, LOWERING = "UNKNOWN", "SIT", "RISING", "STAND", "LOWERING"


@dataclass
class _Hold:
    count: int = 0
    frame: int = 0
    t: float = 0.0


class SitToStandCounter:
    def __init__(self, cfg: CounterConfig, calib: Calibration | None = None):
        self.cfg = cfg
        self.sit_threshold = cfg.sit_threshold
        self.stand_threshold = cfg.stand_threshold
        self.calib: Calibration | None = None
        if calib is not None:
            self.set_calibration(calib)
        self.reset()

    # ------------------------------------------------------------------ setup
    def set_calibration(self, calib: Calibration) -> None:
        c = self.cfg
        sit = calib.sit_knee + c.calib_margin
        stand = calib.stand_knee - c.calib_margin
        if stand - sit < c.min_gap:          # calibration too close: widen around the middle
            mid = (sit + stand) / 2
            sit, stand = mid - c.min_gap / 2, mid + c.min_gap / 2
        self.sit_threshold, self.stand_threshold = sit, stand
        self.calib = calib

    def reset(self) -> None:
        self.state = UNKNOWN
        self.rep: RepEvent | None = None
        self.next_id = 1
        self.last_valid_t: float | None = None
        self._holds: dict[str, _Hold] = {}
        self._lower_start_t: float | None = None
        self._trough = (float("inf"), 0, 0.0)   # (knee, frame, t) lowest point while lowering
        # Wrist distance counts only when it holds for debounce_frames frames in a row,
        # so a single mis-detected wrist cannot turn a rep into arm_support.
        self._wrist_win: deque = deque(maxlen=self.cfg.debounce_frames)

    # --------------------------------------------------------------- helpers
    def _held(self, name: str, cond: bool, f: FrameFeatures) -> _Hold | None:
        """Return the hold record once `cond` has been true for debounce_frames frames."""
        h = self._holds.setdefault(name, _Hold())
        if not cond:
            h.count = 0
            return None
        if h.count == 0:
            h.frame, h.t = f.frame_idx, f.t
        h.count += 1
        return h if h.count >= self.cfg.debounce_frames else None

    def _go(self, state: str) -> None:
        self.state = state
        self._holds.clear()

    def _start_rep(self, frame: int, t: float) -> None:
        self.rep = RepEvent(self.next_id, frame, frame, t, t)

    def _finish_rep(self, frame: int, t: float, reached_seat: bool) -> RepEvent | None:
        rep, self.rep = self.rep, None
        if rep is None:
            return None
        rep.end_frame, rep.end_t, rep.reached_seat = frame, t, reached_seat
        if self._lower_start_t is not None:
            rep.lowering_s = t - self._lower_start_t
        if not (self.cfg.min_rep_s <= rep.duration <= self.cfg.max_rep_s):
            return None                       # implausible: noise or the user walked away
        self.next_id += 1
        return rep

    def _track(self, f: FrameFeatures) -> None:
        """Update the running per-rep measurements."""
        r = self.rep
        if r is None:
            return
        r.peak_knee = max(r.peak_knee, f.knee)
        if f.hip is not None:
            r.peak_hip = max(r.peak_hip, f.hip)
        if f.wrist_ratio is not None and len(self._wrist_win) == self._wrist_win.maxlen:
            r.max_wrist_ratio = max(r.max_wrist_ratio or 0.0, min(self._wrist_win))
        if f.trunk_lean is not None:
            if self.state == RISING:
                r.max_lean_rising = max(r.max_lean_rising or 0.0, f.trunk_lean)
            elif self.state == STAND:
                r.lean_at_top = f.trunk_lean if r.lean_at_top is None else min(r.lean_at_top, f.trunk_lean)
        c = self.calib
        if (self.state == LOWERING and c is not None and c.seat_hip_y is not None
                and c.body_px and f.hip_y is not None):
            gap = abs(f.hip_y - c.seat_hip_y) / c.body_px
            r.min_seat_gap = gap if r.min_seat_gap is None else min(r.min_seat_gap, gap)

    def rise_fraction(self, knee: float) -> float:
        """0 at the sit threshold, 1 at the stand threshold (CDC 'more than halfway up')."""
        span = self.stand_threshold - self.sit_threshold
        return max(0.0, min(1.0, (knee - self.sit_threshold) / span))

    # ---------------------------------------------------------------- update
    def update(self, f: FrameFeatures) -> RepEvent | None:
        """Feed one frame; returns a finished RepEvent when a rep ends, else None."""
        if not f.valid or f.knee is None:
            self._wrist_win.clear()
            # Hold the state through short dropouts; drop the rep after a long one.
            if self.last_valid_t is not None and f.t - self.last_valid_t > self.cfg.max_invalid_s:
                self.rep = None
                self._go(UNKNOWN)
            return None
        self.last_valid_t = f.t
        if f.wrist_ratio is None:
            self._wrist_win.clear()
        else:
            self._wrist_win.append(f.wrist_ratio)
        knee = f.knee
        done: RepEvent | None = None

        if self.state == UNKNOWN:
            if self._held("sit", knee <= self.sit_threshold, f):
                self._go(SIT)
            elif self._held("stand", knee >= self.stand_threshold, f):
                self._go(STAND)               # no rep in progress: we missed its start

        elif self.state == SIT:
            if h := self._held("rise", knee > self.sit_threshold, f):
                self._start_rep(h.frame, h.t)
                self._lower_start_t = None
                self._go(RISING)

        elif self.state == RISING:
            if self._held("stand", knee >= self.stand_threshold, f):
                if self.rep is not None:
                    self.rep.reached_stand = True
                self._go(STAND)
            elif (h := self._held("sink", self.rep is not None
                                  and knee < self.rep.peak_knee - self.cfg.reversal_deg, f)):
                self._lower_start_t = h.t      # gave up half-way: reached_stand stays False
                self._trough = (knee, f.frame_idx, f.t)
                self._go(LOWERING)

        elif self.state == STAND:
            if h := self._held("lower", knee < self.stand_threshold, f):
                self._lower_start_t = h.t
                self._trough = (knee, f.frame_idx, f.t)
                self._go(LOWERING)

        elif self.state == LOWERING:
            if knee < self._trough[0]:
                self._trough = (knee, f.frame_idx, f.t)
            if h := self._held("seat", knee <= self.sit_threshold, f):
                done = self._finish_rep(h.frame, h.t, reached_seat=True)
                self._go(SIT)
            elif self._held("rebound", knee > self._trough[0] + self.cfg.reversal_deg, f):
                # Went back up without sitting: close this rep at its lowest point
                # and start the next one from there.
                _, tf, tt = self._trough
                done = self._finish_rep(tf, tt, reached_seat=False)
                self._start_rep(tf, tt)
                self._lower_start_t = None
                self._go(RISING)

        self._track(f)
        return done
