/**
 * Cut the knee-angle stream into repetitions with a finite-state machine.
 *
 * SIT -> RISING -> STAND -> LOWERING -> SIT (one rep = SIT ... back to SIT)
 *
 * Hysteresis means jitter near one threshold cannot double-count. A transition
 * must also hold for debounceFrames valid frames. Half-done movements still end
 * a rep so the assessor can name the mistake.
 */
import { RepEvent } from "./types.js";

export const UNKNOWN = "UNKNOWN";
export const SIT = "SIT";
export const RISING = "RISING";
export const STAND = "STAND";
export const LOWERING = "LOWERING";

export class SitToStandCounter {
  constructor(config, calib = null) {
    this.cfg = config;
    this.sitThreshold = config.sitThreshold;
    this.standThreshold = config.standThreshold;
    this.calib = null;
    if (calib) this.setCalibration(calib);
    this.reset();
  }

  setCalibration(calib) {
    const c = this.cfg;
    let sit = calib.sitKnee + c.calibMargin;
    let stand = calib.standKnee - c.calibMargin;
    if (stand - sit < c.minGap) {
      const mid = (sit + stand) / 2;
      sit = mid - c.minGap / 2;
      stand = mid + c.minGap / 2;
    }
    this.sitThreshold = sit;
    this.standThreshold = stand;
    this.calib = calib;
  }

  reset() {
    this.state = UNKNOWN;
    this.rep = null;
    this.nextId = 1;
    this.lastValidT = null;
    this.holds = new Map();
    this.lowerStartT = null;
    this.trough = { knee: Infinity, frame: 0, t: 0.0 };
  }

  held(name, cond, f) {
    let h = this.holds.get(name);
    if (!h) {
      h = { count: 0, frame: 0, t: 0.0 };
      this.holds.set(name, h);
    }
    if (!cond) {
      h.count = 0;
      return null;
    }
    if (h.count === 0) {
      h.frame = f.frameIdx;
      h.t = f.t;
    }
    h.count += 1;
    return h.count >= this.cfg.debounceFrames ? h : null;
  }

  go(state) {
    this.state = state;
    this.holds.clear();
  }

  startRep(frame, t) {
    this.rep = new RepEvent(this.nextId, frame, frame, t, t);
  }

  finishRep(frame, t, reachedSeat) {
    const rep = this.rep;
    this.rep = null;
    if (!rep) return null;
    rep.endFrame = frame;
    rep.endT = t;
    rep.reachedSeat = reachedSeat;
    if (this.lowerStartT !== null) rep.loweringS = t - this.lowerStartT;
    if (!(this.cfg.minRepS <= rep.duration && rep.duration <= this.cfg.maxRepS)) {
      return null;
    }
    this.nextId += 1;
    return rep;
  }

  track(f) {
    const r = this.rep;
    if (!r) return;
    r.peakKnee = Math.max(r.peakKnee, f.knee);
    if (f.hip !== null) r.peakHip = Math.max(r.peakHip, f.hip);
    if (f.wristRatio !== null) {
      r.maxWristRatio = Math.max(r.maxWristRatio ?? 0.0, f.wristRatio);
    }
    if (f.trunkLean !== null) {
      if (this.state === RISING) {
        r.maxLeanRising = Math.max(r.maxLeanRising ?? 0.0, f.trunkLean);
      } else if (this.state === STAND) {
        r.leanAtTop = r.leanAtTop === null ? f.trunkLean : Math.min(r.leanAtTop, f.trunkLean);
      }
    }
    const c = this.calib;
    if (
      this.state === LOWERING &&
      c !== null &&
      c.seatHipY !== null &&
      c.bodyPx &&
      f.hipY !== null
    ) {
      const gap = Math.abs(f.hipY - c.seatHipY) / c.bodyPx;
      r.minSeatGap = r.minSeatGap === null ? gap : Math.min(r.minSeatGap, gap);
    }
  }

  /** 0 at the sit threshold, 1 at the stand threshold (CDC "more than halfway up"). */
  riseFraction(knee) {
    const span = this.standThreshold - this.sitThreshold;
    if (span <= 0) return 0;
    return Math.max(0.0, Math.min(1.0, (knee - this.sitThreshold) / span));
  }

  update(f) {
    if (!f.valid || f.knee === null) {
      if (this.lastValidT !== null && f.t - this.lastValidT > this.cfg.maxInvalidS) {
        this.rep = null;
        this.go(UNKNOWN);
      }
      return null;
    }

    this.lastValidT = f.t;
    const knee = f.knee;
    let done = null;

    if (this.state === UNKNOWN) {
      if (this.held("sit", knee <= this.sitThreshold, f)) {
        this.go(SIT);
      } else if (this.held("stand", knee >= this.standThreshold, f)) {
        this.go(STAND);
      }
    } else if (this.state === SIT) {
      const h = this.held("rise", knee > this.sitThreshold, f);
      if (h) {
        this.startRep(h.frame, h.t);
        this.lowerStartT = null;
        this.go(RISING);
      }
    } else if (this.state === RISING) {
      const h = this.held("stand", knee >= this.standThreshold, f);
      if (h) {
        if (this.rep) this.rep.reachedStand = true;
        this.go(STAND);
      } else {
        const sink = this.held(
          "sink",
          this.rep !== null && knee < this.rep.peakKnee - this.cfg.reversalDeg,
          f,
        );
        if (sink) {
          this.lowerStartT = sink.t;
          this.trough = { knee, frame: f.frameIdx, t: f.t };
          this.go(LOWERING);
        }
      }
    } else if (this.state === STAND) {
      const h = this.held("lower", knee < this.standThreshold, f);
      if (h) {
        this.lowerStartT = h.t;
        this.trough = { knee, frame: f.frameIdx, t: f.t };
        this.go(LOWERING);
      }
    } else if (this.state === LOWERING) {
      if (knee < this.trough.knee) {
        this.trough = { knee, frame: f.frameIdx, t: f.t };
      }
      const seat = this.held("seat", knee <= this.sitThreshold, f);
      if (seat) {
        done = this.finishRep(seat.frame, seat.t, true);
        this.go(SIT);
      } else {
        const rebound = this.held("rebound", knee > this.trough.knee + this.cfg.reversalDeg, f);
        if (rebound) {
          const { frame, t } = this.trough;
          done = this.finishRep(frame, t, false);
          this.startRep(frame, t);
          this.lowerStartT = null;
          this.go(RISING);
        }
      }
    }

    this.track(f);
    return done;
  }
}
