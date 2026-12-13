/** Small geometry helpers. All coordinates are pixel [x, y] with y growing down. */

export function clamp(x, lo, hi) {
  return Math.max(lo, Math.min(hi, x));
}

export function dist(a, b) {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return Math.hypot(dx, dy);
}

/** Angle ABC at vertex b, in degrees [0, 180]. Returns NaN for degenerate points. */
export function jointAngle(a, b, c) {
  const bax = a[0] - b[0];
  const bay = a[1] - b[1];
  const bcx = c[0] - b[0];
  const bcy = c[1] - b[1];
  const denom = Math.hypot(bax, bay) * Math.hypot(bcx, bcy);
  if (denom < 1e-9) return NaN;
  const cos = (bax * bcx + bay * bcy) / denom;
  return (Math.acos(clamp(cos, -1, 1)) * 180) / Math.PI;
}

/** Angle between hip->shoulder and vertical, degrees. 0 = upright, positive = forward lean. */
export function trunkLean(shoulder, hip) {
  const vx = shoulder[0] - hip[0];
  const vy = shoulder[1] - hip[1];
  const n = Math.hypot(vx, vy);
  if (n < 1e-9) return NaN;
  // Image y grows down, so "up" is (0, -1).
  return (Math.acos(clamp(-vy / n, -1, 1)) * 180) / Math.PI;
}

export function median(xs) {
  if (!xs || xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Percentile with linear interpolation, matching numpy.percentile's default. */
export function percentile(xs, p) {
  if (!xs || xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  if (s.length === 1) return s[0];
  const rank = (clamp(p, 0, 100) / 100) * (s.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  const frac = rank - lo;
  return s[lo] + (s[hi] - s[lo]) * frac;
}
