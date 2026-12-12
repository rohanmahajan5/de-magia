import * as THREE from 'three';
import { ParticleLayout } from '../particles';
import type { Ctx, Technique } from '../garments';

/**
 * Hand-written position-based cloth: Verlet integration + iterated distance constraints (Jakobsen 2001,
 * the same scheme as three.js' webgl_animation_cloth example), plus capsule collision against the body,
 * long-range attachments (Kim et al. 2012) to stop rubber-band stretch, and a per-vertex aerodynamic term.
 */
export async function createVerlet(ctx: Ctx): Promise<Technique> {
  const { rig, env } = ctx;
  const L = new ParticleLayout(ctx);
  const n = L.count;
  const pos = L.pos, prev = new Float32Array(pos);
  const cA: number[] = [], cB: number[] = [], cRest: number[] = [], cKind: number[] = [], cLimp: number[] = [];
  const lraPin = new Int32Array(n).fill(-1), lraLen = new Float32Array(n);
  const rest = L.rest;
  const dist = (a: number, b: number) => Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]);
  const link = (a: number, b: number, kind: number, limp: number) => { cA.push(a); cB.push(b); cRest.push(dist(a, b)); cKind.push(kind); cLimp.push(limp); };
  L.sheets.forEach((s, si) => {
    for (let j = 0; j < s.nv; j++) for (let i = 0; i < s.nu; i++) {
      const k = L.index(si, i, j);
      if (i + 1 < s.nu) link(k, L.index(si, i + 1, j), 0, s.limp);
      if (j + 1 < s.nv) link(k, L.index(si, i, j + 1), 0, s.limp);
      if (i + 1 < s.nu && j + 1 < s.nv) { link(k, L.index(si, i + 1, j + 1), 1, s.limp); link(L.index(si, i + 1, j), L.index(si, i, j + 1), 1, s.limp); }
      if (i + 2 < s.nu) link(k, L.index(si, i + 2, j), 2, s.limp);
      if (j + 2 < s.nv) link(k, L.index(si, i, j + 2), 2, s.limp);
      if (j > 0) {
        lraPin[k] = L.index(si, i, 0);
        lraLen[k] = lraLen[L.index(si, i, j - 1)] + dist(k, L.index(si, i, j - 1));
      }
    }
  });
  const nc = cA.length;
  const pinIdx: number[] = [];
  for (let k = 0; k < n; k++) if (L.pinned[k]) pinIdx.push(k);
  const pinPrev = new Float32Array(pinIdx.length * 3), pinNow = new Float32Array(pinIdx.length * 3);
  const t = new THREE.Vector3(), nrm = new THREE.Vector3();
  pinIdx.forEach((k, m) => L.pinTarget(k, t).toArray(pinNow, m * 3));
  let acc = 0;

  function substep(h: number, alpha: number): void {
    const p = env.params;
    const damp = Math.max(0, 1 - p.damping * h);
    const wx = env.wind.x, wy = env.wind.y, wz = env.wind.z;
    for (let k = 0; k < n; k++) {
      if (L.pinned[k]) continue;
      const o = k * 3;
      const vx = (pos[o] - prev[o]) * damp, vy = (pos[o + 1] - prev[o + 1]) * damp, vz = (pos[o + 2] - prev[o + 2]) * damp;
      // air: drag towards the wind velocity, plus a lift/pressure term along the cloth normal
      const rx = wx - vx / h, ry = wy - vy / h, rz = wz - vz / h;
      L.normal(k, nrm);
      const nd = (nrm.x * rx + nrm.y * ry + nrm.z * rz) * p.lift;
      const ax = rx * p.drag + nrm.x * nd, ay = -p.gravity + ry * p.drag + nrm.y * nd, az = rz * p.drag + nrm.z * nd;
      prev[o] = pos[o]; prev[o + 1] = pos[o + 1]; prev[o + 2] = pos[o + 2];
      pos[o] += vx + ax * h * h; pos[o + 1] += vy + ay * h * h; pos[o + 2] += vz + az * h * h;
    }
    for (let m = 0; m < pinIdx.length; m++) {
      const o = pinIdx[m] * 3, q = m * 3;
      pos[o] = pinPrev[q] + (pinNow[q] - pinPrev[q]) * alpha;
      pos[o + 1] = pinPrev[q + 1] + (pinNow[q + 1] - pinPrev[q + 1]) * alpha;
      pos[o + 2] = pinPrev[q + 2] + (pinNow[q + 2] - pinPrev[q + 2]) * alpha;
    }
    const iters = Math.round(p.iterations);
    for (let it = 0; it < iters; it++) {
      for (let c = 0; c < nc; c++) {
        const a = cA[c], b = cB[c], oa = a * 3, ob = b * 3;
        const wa = L.pinned[a] ? 0 : 1, wb = L.pinned[b] ? 0 : 1;
        if (wa + wb === 0) continue;
        const dx = pos[ob] - pos[oa], dy = pos[ob + 1] - pos[oa + 1], dz = pos[ob + 2] - pos[oa + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const kind = cKind[c];
        const stiff = kind === 0 ? 1 : kind === 1 ? 0.6 : Math.min(1, p.bend * (1.25 - cLimp[c]));
        const corr = (stiff * (d - cRest[c])) / d / (wa + wb);
        pos[oa] += dx * corr * wa; pos[oa + 1] += dy * corr * wa; pos[oa + 2] += dz * corr * wa;
        pos[ob] -= dx * corr * wb; pos[ob + 1] -= dy * corr * wb; pos[ob + 2] -= dz * corr * wb;
      }
    }
    for (let k = 0; k < n; k++) {
      const pin = lraPin[k];
      if (pin < 0) continue;
      const o = k * 3, q = pin * 3;
      const dx = pos[o] - pos[q], dy = pos[o + 1] - pos[q + 1], dz = pos[o + 2] - pos[q + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz), max = lraLen[k] * 1.04;
      if (d > max) { const s = max / d; pos[o] = pos[q] + dx * s; pos[o + 1] = pos[q + 1] + dy * s; pos[o + 2] = pos[q + 2] + dz * s; }
    }
    if (p.collide > 0.5) {
      const caps = rig.capsules;
      for (let k = 0; k < n; k++) {
        if (L.pinned[k]) continue;
        const o = k * 3;
        let x = pos[o], y = pos[o + 1], z = pos[o + 2];
        for (let c = 0; c < caps.length; c++) {
          const cp = caps[c], a = cp.wa, b = cp.wb;
          const bx = b.x - a.x, by = b.y - a.y, bz = b.z - a.z;
          const l2 = bx * bx + by * by + bz * bz;
          let tt = l2 > 1e-10 ? ((x - a.x) * bx + (y - a.y) * by + (z - a.z) * bz) / l2 : 0;
          tt = tt < 0 ? 0 : tt > 1 ? 1 : tt;
          const dx = x - (a.x + bx * tt), dy = y - (a.y + by * tt), dz = z - (a.z + bz * tt);
          const r = cp.radius + 0.014, d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < r * r) {
            const d = Math.sqrt(d2) || 1e-6, s = (r - d) / d;
            x += dx * s; y += dy * s; z += dz * s;
          }
        }
        if (y < 0.012) y = 0.012;
        pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
      }
    }
  }

  return {
    update(dt) {
      if (dt <= 0) return;
      pinPrev.set(pinNow);
      pinIdx.forEach((k, m) => L.pinTarget(k, t).toArray(pinNow, m * 3));
      const h = 1 / Math.max(60, env.params.rate);
      acc = Math.min(acc + dt, 0.05);
      const steps = Math.floor(acc / h);
      for (let s = 1; s <= steps; s++) substep(h, s / steps);
      acc -= steps * h;
      L.sync();
    },
    tip: (id, out) => L.tip(id, out),
    setDebug: (on) => L.setDebug(on),
    info: () => `${n} particles, ${nc} constraints`,
    dispose: () => L.dispose(),
  };
}
export const verletParams = { gravity: 9.8, damping: 0.6, drag: 1.2, lift: 3.0, bend: 0.25, iterations: 5, rate: 180, collide: 1 };
