import type { Vec2 } from './traditions';

export type Grade = 'PERFECT' | 'GOOD' | 'WEAK' | 'FIZZLE';

export const PASS_ACCURACY = 50;

export function gradeFromAccuracy(accuracy: number): Grade {
  if (accuracy >= 85) return 'PERFECT';
  if (accuracy >= 65) return 'GOOD';
  if (accuracy >= PASS_ACCURACY) return 'WEAK';
  return 'FIZZLE';
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function dist2(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function pathLength(pts: Vec2[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += dist2(pts[i - 1], pts[i]);
  return len;
}

/** Resample a polyline to `count` evenly spaced points along its arc length. */
export function resamplePath(pts: Vec2[], count: number): Vec2[] {
  if (pts.length === 0) return [];
  if (pts.length === 1 || count <= 1) return [pts[0]];
  const total = pathLength(pts);
  if (total < 1e-6) return Array.from({ length: count }, () => ({ ...pts[0] }));

  const out: Vec2[] = [{ ...pts[0] }];
  const step = total / (count - 1);
  let acc = 0;
  let i = 1;
  let prev = { ...pts[0] };

  while (i < pts.length && out.length < count) {
    const cur = pts[i];
    const d = dist2(prev, cur);
    if (acc + d >= step) {
      const t = (step - acc) / Math.max(d, 1e-6);
      const np = { x: prev.x + (cur.x - prev.x) * t, y: prev.y + (cur.y - prev.y) * t };
      out.push(np);
      prev = np;
      acc = 0;
    } else {
      acc += d;
      prev = cur;
      i++;
    }
  }
  while (out.length < count) out.push({ ...pts[pts.length - 1] });
  return out;
}

export interface TraceScore {
  accuracy: number;
  coverage: number;
  precision: number;
  lengthRatio: number;
}

/**
 * Score a player-drawn polyline against a normalized [-1, 1] template path.
 * Rewards both staying on the line (precision) and covering the entire glyph (coverage),
 * while penalizing scribbling wildly longer than the template.
 */
export function scoreTrace(drawn: Vec2[], template: Vec2[]): TraceScore {
  const tplLen = pathLength(template);
  const drwLen = pathLength(drawn);
  if (drawn.length < 4 || drwLen < Math.max(0.35, tplLen * 0.22)) {
    return { accuracy: 0, coverage: 0, precision: 0, lengthRatio: tplLen > 0 ? drwLen / tplLen : 0 };
  }

  const N = 48;
  const dPts = resamplePath(drawn, N);
  const tPts = resamplePath(template, N);

  let precSum = 0;
  for (const p of dPts) {
    let best = Infinity;
    for (const q of tPts) {
      const d = dist2(p, q);
      if (d < best) best = d;
    }
    precSum += clamp(1 - best / 0.34, 0, 1);
  }
  const precision = precSum / N;

  let covSum = 0;
  for (const q of tPts) {
    let best = Infinity;
    for (const p of dPts) {
      const d = dist2(p, q);
      if (d < best) best = d;
    }
    covSum += clamp(1 - best / 0.32, 0, 1);
  }
  const coverage = covSum / N;

  const lengthRatio = tplLen > 0 ? drwLen / tplLen : 1;
  // Penalize excessive scribbling (> 1.8x template length)
  const excess = Math.max(0, lengthRatio - 1.8);
  const lengthFactor = clamp(1 - excess * 0.35, 0.35, 1);

  const accuracy = Math.round(clamp((0.52 * coverage + 0.48 * precision) * lengthFactor, 0, 1) * 100);
  return { accuracy, coverage, precision, lengthRatio };
}

/** Score a timing hit against a beat target (dt in seconds). */
export function scoreTimingBeat(absDt: number, perfectWindow = 0.08, maxWindow = 0.26): number {
  if (absDt > maxWindow) return 0;
  if (absDt <= perfectWindow) return 100;
  const u = (absDt - perfectWindow) / (maxWindow - perfectWindow);
  return Math.round(clamp(100 - u * 55, 45, 100));
}

/** Score a hold-and-release normalized progress value against [target - halfWidth, target + halfWidth]. */
export function scoreHoldWindow(
  progress: number,
  target: number,
  perfectHalf = 0.048,
  goodHalf = 0.16,
): number {
  const err = Math.abs(progress - target);
  if (err <= perfectHalf) return Math.round(100 - (err / perfectHalf) * 5);
  if (err <= goodHalf) {
    const u = (err - perfectHalf) / (goodHalf - perfectHalf);
    return Math.round(95 - u * 40);
  }
  // Outside the sweet spot: drops rapidly below pass threshold
  const over = (err - goodHalf) / 0.18;
  return Math.round(clamp(46 - over * 46, 0, 46));
}

/** Wrap an angle in radians to [-PI, PI]. */
export function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Score an angular alignment lock (in radians). */
export function scoreAngleLock(absErrRad: number, perfectRad = 0.14, goodRad = 0.44): number {
  if (absErrRad <= perfectRad) return Math.round(100 - (absErrRad / perfectRad) * 6);
  if (absErrRad <= goodRad) {
    const u = (absErrRad - perfectRad) / (goodRad - perfectRad);
    return Math.round(94 - u * 40);
  }
  const over = (absErrRad - goodRad) / 0.55;
  return Math.round(clamp(45 - over * 45, 0, 45));
}

/** Score a directional flick's angular accuracy relative to the target cardinal vector. */
export function scoreFlickAngle(absErrRad: number): number {
  // Within +/-45 deg (PI/4) is the right sector
  const maxSector = Math.PI / 4;
  const u = clamp(absErrRad / maxSector, 0, 1);
  return Math.round(100 - u * 32);
}
