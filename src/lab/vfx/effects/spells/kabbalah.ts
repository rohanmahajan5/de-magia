import * as THREE from 'three';
import { fxMaterial, UV_VERT } from '../../core/glsl';
import { disposeTree, type Effect, type FxContext, type FxParams } from '../../core/types';
import { makeWall } from '../util';
import {
  applyParams, CHEST, clamp01, driveLight, ease, fxUniforms, groundRing, HAND, makeGlyph, makeOrb, makeSigilDisc, Particles, Pop, rand, randDir,
  Ribbon, setOrb, setRing, setSigil, shellMaterial, spellArgs, spellDef, styleParts, V,
} from './kit';

/** Otiyot: carved letters (Aleph, Mem, Shin) fly from the hand, each a glyph in a halo with a ribbon tail. */
function createLetters(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const CELLS = [0, 11, 14]; // aleph, mem, shin in the glyph atlas
  const N = 3;
  const glyphs = CELLS.map((c) => { const g = makeGlyph(ctx.assets.glyphs.kabbalah); g.material.uniforms.uCell.value = c; return g; });
  const halos = CELLS.map(() => makeOrb(1)), tails = CELLS.map(() => new Ribbon(28)), pops = CELLS.map(() => new Pop(ctx));
  const wake = new Particles({ capacity: 500, shape: 'glyph', map: ctx.assets.glyphs.kabbalah, grid: 4, drag: 1.5, turbulence: 0.2, size0: 1, size1: 0.3, spin: 1.5 });
  const dust = new Particles({ capacity: 400, shape: 'star', drag: 2, turbulence: 0.3, size1: 0.1, spin: 3 });
  for (let i = 0; i < N; i++) root.add(tails[i].mesh, halos[i], glyphs[i], pops[i].group);
  root.add(wake.mesh, dust.mesh);
  let p: FxParams; let t = 99; const pos = V(), to = V(); const hit = [false, false, false];
  return {
    object: root,
    trigger() { t = 0; hit.fill(false); tails.forEach((r) => r.reset(HAND)); pops.forEach((x) => x.reset()); },
    set(np) {
      p = np;
      for (let i = 0; i < N; i++) { applyParams(glyphs[i].material, p); applyParams(halos[i].material, p); applyParams(tails[i].material, p); pops[i].set(p); tails[i].u.uWidth.value = 0.55 * p.scale; }
      styleParts(wake, p, 1.6); styleParts(dust, p, 2);
      if (p.style !== 'ink') wake.setColors(p.color2, p.color, 1.6 * p.intensity);
    },
    update(dt) {
      const { dist, power, flight } = spellArgs(p), s = p.scale;
      const count = 1 + Math.round(power * 2);
      to.set(0, CHEST, dist);
      for (let i = 0; i < N; i++) {
        const on = i < count, start = i * 0.07, k = clamp01((t - start) / flight);
        const side = count === 1 ? 0 : (i - (count - 1) / 2) * 1.6;
        pos.lerpVectors(HAND, to, k); pos.x += Math.sin(k * Math.PI) * side; pos.y += Math.sin(k * Math.PI) * (0.5 + Math.abs(side) * 0.3);
        const live = on && t >= start && k < 1;
        glyphs[i].position.copy(pos); halos[i].position.copy(pos);
        setOrb(glyphs[i], (0.9 + 0.5 * power) * s, live ? 1 : 0);
        setOrb(halos[i], (1.5 + 0.9 * power) * s, live ? 0.55 : 0);
        tails[i].u.uOpacity.value = on && t >= start && k < 1 ? 1 : Math.max(0, tails[i].u.uOpacity.value - dt * 5);
        if (on && t >= start) tails[i].push(pos);
        if (live) {
          wake.stream(26, dt, (e) => { e.pos.copy(pos); randDir(e.vel).multiplyScalar(0.8); e.life = rand(0.35, 0.7); e.size = rand(0.16, 0.3) * s; });
          dust.stream(60, dt, (e) => { e.pos.copy(pos); randDir(e.vel).multiplyScalar(1.6); e.life = rand(0.3, 0.6); e.size = rand(0.05, 0.12) * s; });
          driveLight(ctx, pos, p.color, 14 * p.intensity);
        }
        if (on && k >= 1 && !hit[i]) { hit[i] = true; pops[i].fire(to, (0.75 + 0.5 * power) * s); }
        pops[i].update(dt);
      }
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

const ARC_FRAG = /* glsl */ `
uniform vec3 uColor, uColor2; uniform float uIntensity, uStyle, uOpacity, uHalf, uSweep;
varying vec2 vUv;
void main(){
  vec2 q = vUv * 2.0 - 1.0; float d = length(q); float ang = atan(q.x, q.y);     // 0 = +Z (forward)
  float inArc = smoothstep(uHalf, uHalf - 0.12, abs(ang)) * step(ang, mix(-uHalf, uHalf, uSweep) + 0.02);
  vec3 n = nz(vec2(ang * 0.9, d * 1.4 - uTime * 0.6));
  float band = smoothstep(0.55, 0.72, d) * smoothstep(1.0, 0.86, d);
  float flame = band * smoothstep(0.25, 0.7, n.b + n.r * 0.6 + (1.0 - abs(d - 0.8) * 5.0) * 0.35);
  vec3 c; float a = flame * inArc; float body = uBody;
  if (uStyle < 0.5) { c = mix(uColor, uColor2, bands(n.b, 3.0)) * uIntensity * 1.4; c = mix(c, vec3(2.0), smoothstep(0.75, 0.9, n.b)); }
  else if (uStyle < 1.5) { c = uColor * uIntensity * (0.6 + n.b * 1.8) + vec3(2.0) * pow(n.b, 5.0) * 3.0; body *= 0.5; }
  else { c = uColor * 0.12; body = 1.0; }
  gl_FragColor = fx(c, a * uOpacity, body);
}`;

/** Pulsa diNura: a whip of fire swept across the front arc; the tip lags, cracks, and leaves a burning arc on the ground. */
function createLash(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const whip = new Ribbon(64), glow = new Ribbon(64);
  for (const r of [glow, whip]) { r.u.uTaper.value = 0.35; root.add(r.mesh); }
  const arc = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), fxMaterial({ vertexShader: UV_VERT, fragmentShader: ARC_FRAG, uniforms: fxUniforms({ uHalf: { value: 1.2 }, uSweep: { value: 0 } }) }));
  arc.rotation.x = -Math.PI / 2; arc.position.y = 0.06; arc.renderOrder = 2;
  const tip = makeOrb(1), pop = new Pop(ctx);
  const embers = new Particles({ capacity: 900, shape: 'flipbook', map: ctx.assets.wisp, grid: 8, drag: 1.2, gravity: V(0, 2.2, 0), size0: 0.6, size1: 1.6, turbulence: 0.25, fade: 0.4 });
  const sparks = new Particles({ capacity: 400, shape: 'streak', stretch: 0.25, drag: 2, gravity: V(0, -4, 0) });
  root.add(arc, embers.mesh, sparks.mesh, tip, pop.group);
  let p: FxParams; let t = 99; let cracked = false; const line: THREE.Vector3[] = []; for (let i = 0; i < 32; i++) line.push(V());
  const tipPos = V();
  return {
    object: root,
    trigger() { t = 0; cracked = false; pop.reset(); whip.reset(HAND); glow.reset(HAND); },
    set(np) {
      p = np; for (const m of [whip.material, glow.material, arc.material, tip.material]) applyParams(m, p);
      glow.u.uStyle.value = 1; pop.set(p); styleParts(embers, p, 1.6); styleParts(sparks, p, 2.4);
      if (p.style !== 'ink') embers.setColors(p.color2, p.color, 1.5 * p.intensity);
    },
    update(dt) {
      const { dist, power } = spellArgs(p), s = p.scale;
      const L = dist, half = 1.0 + 0.35 * power, swing = 0.34;
      const k = t / swing;                          // 0..1 during the sweep
      const live = t < swing + 0.25;
      for (let i = 0; i < line.length; i++) {
        const u = i / (line.length - 1);           // 0 hand .. 1 tip
        const th = -half + 2 * half * ease.inOut(clamp01(k - u * 0.42));
        const r = 0.5 + u * (L - 0.5) * ease.out3(clamp01(k * 2.2));
        line[i].set(Math.sin(th) * r + HAND.x * (1 - u), HAND.y - u * 0.55 + Math.sin(u * Math.PI) * 0.5 * Math.sin(k * 5), Math.cos(th) * r);
      }
      tipPos.copy(line[line.length - 1]);
      const rev = [...line].reverse();
      whip.setPoints(rev); glow.setPoints(rev);
      whip.u.uWidth.value = (0.7 + 0.5 * power) * s; glow.u.uWidth.value = (2.6 + 1.4 * power) * s;
      const vis = live ? clamp01((swing + 0.25 - t) / 0.2) : 0;
      whip.u.uOpacity.value = vis; glow.u.uOpacity.value = p.style === 'ink' ? 0 : vis * 0.45;
      setOrb(tip, (1.2 + power) * s, vis); tip.position.copy(tipPos);
      if (live && k < 1.3) {
        embers.stream(260, dt, (e) => { const q = line[Math.floor(rand(8, line.length))]; e.pos.copy(q); e.vel.set(rand(-0.6, 0.6), rand(0.2, 1.4), rand(-0.6, 0.6)); e.life = rand(0.4, 0.9); e.size = rand(0.5, 1.1) * s; });
        sparks.stream(140, dt, (e) => { e.pos.copy(tipPos); randDir(e.vel).multiplyScalar(rand(2, 7)); e.life = rand(0.2, 0.5); e.size = rand(0.04, 0.09) * s; });
        driveLight(ctx, tipPos, p.color, 30 * p.intensity);
      }
      if (!cracked && k >= 1.42) { cracked = true; pop.fire(V(tipPos.x, 0.6, tipPos.z), (0.8 + 0.6 * power) * s); }
      pop.update(dt);
      // burning arc left on the ground
      arc.scale.setScalar(L * 1.08);
      const au = arc.material.uniforms; au.uHalf.value = half; au.uSweep.value = clamp01(k * 1.05 - 0.2);
      au.uOpacity.value = clamp01(t / 0.15) * clamp01((0.95 + 0.5 * power - t) / 0.5);
      arc.visible = au.uOpacity.value > 0.001;
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

/** Kav: one straight sustained line of light from the hand to the target; holds longer and thicker with charge. */
function createKav(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const core = new Ribbon(8), body = new Ribbon(8), glow = new Ribbon(8);
  for (const r of [glow, body, core]) { r.u.uTaper.value = 0; root.add(r.mesh); }
  const src = makeOrb(1), end = makeOrb(1), ring = groundRing(), pop = new Pop(ctx);
  const sparks = new Particles({ capacity: 500, shape: 'streak', stretch: 0.3, drag: 2.5, gravity: V(0, -5, 0) });
  const letters = new Particles({ capacity: 200, shape: 'glyph', map: ctx.assets.glyphs.kabbalah, grid: 4, drag: 1, size0: 0.5, size1: 1.2, fade: 0.4 });
  const motes = new Particles({ capacity: 500, shape: 'star', drag: 1.5, turbulence: 0.3, spin: 3, size1: 0.1 });
  root.add(ring, sparks.mesh, letters.mesh, motes.mesh, src, end, pop.group);
  let p: FxParams; let t = 99; let hit = false; const to = V(), tip = V(), q = V();
  return {
    object: root,
    trigger() { t = 0; hit = false; pop.reset(); },
    set(np) {
      p = np; for (const m of [core.material, body.material, glow.material, src.material, end.material, ring.material]) applyParams(m, p);
      glow.u.uStyle.value = 1; pop.set(p); styleParts(sparks, p, 2.4); styleParts(letters, p, 1.8); styleParts(motes, p, 2);
      if (p.style !== 'ink') letters.setColors(p.color2, p.color, 1.8 * p.intensity);
    },
    update(dt) {
      const { dist, power, flight } = spellArgs(p), s = p.scale * (1 + 0.8 * power);
      to.set(0, CHEST, dist);
      const hold = 0.5 + 1.5 * power, after = t - flight;
      const reach = ease.out3(clamp01(t / flight)), on = after < hold;
      const vis = on ? clamp01(t / 0.05) : Math.max(0, 1 - (after - hold) / 0.18);
      const flick = 0.9 + 0.1 * Math.sin(t * 60);
      tip.lerpVectors(HAND, to, reach);
      const pts = [HAND, tip];
      core.setPoints(pts); body.setPoints(pts); glow.setPoints(pts);
      core.u.uWidth.value = 0.14 * s * flick; body.u.uWidth.value = 0.5 * s * flick * vis; glow.u.uWidth.value = 1.8 * s;
      core.u.uOpacity.value = vis; body.u.uOpacity.value = vis * 0.9; glow.u.uOpacity.value = p.style === 'ink' ? 0 : vis * 0.4;
      core.mesh.visible = body.mesh.visible = glow.mesh.visible = vis > 0.001;
      src.position.copy(HAND); setOrb(src, 1.3 * s * flick, vis);
      end.position.copy(tip); setOrb(end, (1.6 + 0.6 * Math.sin(t * 30)) * s, vis);
      if (!hit && after >= 0) { hit = true; pop.fire(to, 0.7 * s); }
      if (after >= 0 && on) {
        sparks.stream(180, dt, (e) => { e.pos.copy(to); randDir(e.vel).multiplyScalar(rand(2, 9) * s); e.vel.z -= 3; e.life = rand(0.2, 0.5); e.size = rand(0.04, 0.09) * s; });
        driveLight(ctx, to, p.color, 40 * p.intensity * flick);
      }
      if (vis > 0.5) {
        letters.stream(10, dt, (e) => { e.pos.lerpVectors(HAND, tip, rand(0.1, 1)); randDir(e.vel).multiplyScalar(0.5); e.vel.y += 0.6; e.life = rand(0.4, 0.8); e.size = rand(0.25, 0.4) * s; });
        motes.stream(90, dt, (e) => { e.pos.lerpVectors(HAND, tip, rand(1)); randDir(q).multiplyScalar(0.25 * s); e.pos.add(q); randDir(e.vel).multiplyScalar(0.8); e.life = rand(0.3, 0.6); e.size = rand(0.04, 0.1) * s; });
      }
      const o = (after % 0.5) / 0.5;
      ring.position.set(0, 0.05, dist); setRing(ring, 5 * s, 0.1 + 0.8 * ease.out3(o), 0.06, after >= 0 && on ? (1 - o) * 0.8 : 0);
      pop.update(dt);
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

function vesselGeometry(): THREE.BufferGeometry {
  // amphora profile (radius, height), lathe-turned; origin at its middle
  const prof: [number, number][] = [[0.0, -1.0], [0.34, -0.98], [0.42, -0.9], [0.5, -0.6], [0.78, -0.1], [0.84, 0.25], [0.66, 0.6], [0.36, 0.8], [0.3, 0.92], [0.46, 1.0]];
  return new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 40);
}

/** Shevirat ha-Kelim: a vessel fills with light above the target, cracks, shatters; shards streak down in a ring. */
function createVessel(ctx: FxContext): Effect {
  const root = new THREE.Group(), at = new THREE.Group(); root.add(at);
  const mat = shellMaterial();
  const vessel = new THREE.Mesh(vesselGeometry(), mat); vessel.renderOrder = 4;
  const core = makeOrb(1), pour = makeWall(1, 1.6, 0.6), boom = new Pop(ctx);
  const N = 9;
  const streaks = Array.from({ length: N }, () => new Ribbon(20)), heads = Array.from({ length: N }, () => makeOrb(1)), pops = Array.from({ length: N }, () => new Pop(ctx));
  const land: THREE.Vector3[] = Array.from({ length: N }, () => V()), from: THREE.Vector3[] = Array.from({ length: N }, () => V());
  const shards = new Particles({ capacity: 700, shape: 'shard', drag: 0.6, gravity: V(0, -9, 0), spin: 7, size1: 0.6, fade: 0.8 });
  const nitzotzot = new Particles({ capacity: 600, shape: 'star', drag: 1.4, gravity: V(0, -0.6, 0), turbulence: 0.5, spin: 3, size1: 0.2, fade: 0.5 });
  at.add(pour, vessel, core, shards.mesh, nitzotzot.mesh, boom.group);
  for (let i = 0; i < N; i++) at.add(streaks[i].mesh, heads[i], pops[i].group);
  let p: FxParams; let t = 99; let broke = false; const done: boolean[] = new Array(N).fill(false); const pos = V(), top = V();
  return {
    object: root,
    trigger() {
      t = 0; broke = false; done.fill(false); boom.reset(); pops.forEach((x) => x.reset());
      const { power } = spellArgs(p), R = (2.6 + 3 * power) * p.scale;
      for (let i = 0; i < N; i++) {
        const a = (i / (N - 1)) * Math.PI * 2 + rand(-0.2, 0.2), r = i === 0 ? 0 : R * rand(0.45, 1);
        land[i].set(Math.cos(a) * r, 0.1, Math.sin(a) * r);
      }
    },
    set(np) {
      p = np; for (const m of [mat, core.material, pour.material, ...streaks.map((x) => x.material), ...heads.map((x) => x.material)]) applyParams(m, p);
      boom.set(p); pops.forEach((x) => x.set(p)); styleParts(shards, p, 1.6, { radiant: 'shard', glintstone: 'shard', ink: 'dot' }); styleParts(nitzotzot, p, 2.2);
      if (p.style !== 'ink') shards.setColors(p.color2, p.color, 1.6 * p.intensity);
    },
    update(dt) {
      const { dist, power, flight } = spellArgs(p), s = p.scale * (1 + 0.6 * power);
      at.position.set(0, 0, dist);
      const H = 4.3 + 1.0 * power; top.set(0, H, 0);
      const tBreak = flight * 0.62, k = clamp01(t / tBreak);
      const form = ease.out3(clamp01(t / 0.25));
      vessel.position.copy(top); vessel.scale.setScalar(1.5 * s * form * (1 + 0.12 * Math.max(0, k - 0.8) * 5)); vessel.rotation.y = t * 0.6;
      vessel.visible = !broke; mat.uniforms.uFill.value = k * 1.05; mat.uniforms.uCrack.value = clamp01((k - 0.45) / 0.55);
      core.position.copy(top); setOrb(core, s * (0.8 + 3.2 * k * k), broke ? 0 : 0.35 + 0.65 * k);
      pour.position.set(0, H + 1.2 * s, 0); pour.scale.set(0.2 * s, 12, 0.2 * s);
      pour.material.uniforms.uOpacity.value = broke ? 0 : form * 0.9; pour.visible = !broke;
      if (!broke) { driveLight(ctx, top, p.color, 20 * p.intensity * k); nitzotzot.stream(30 + 80 * k, dt, (e) => { randDir(e.pos).multiplyScalar(1.2 * s).add(top); randDir(e.vel).multiplyScalar(0.5); e.life = rand(0.5, 1); e.size = rand(0.06, 0.14) * s; }); }
      if (!broke && t >= tBreak) {
        broke = true; boom.fire(top, 1.5 * s);
        for (let i = 0; i < N; i++) { from[i].copy(top).add(randDir(V()).multiplyScalar(0.6 * s)); streaks[i].reset(from[i]); }
        shards.burst(260, (e) => { randDir(e.pos).multiplyScalar(rand(0.3, 1.1) * s).add(top); randDir(e.vel).multiplyScalar(rand(2, 9)); e.vel.y = Math.abs(e.vel.y) * 0.6 + 1; e.life = rand(0.8, 1.6); e.size = rand(0.12, 0.34) * s; });
        nitzotzot.burst(288, (e) => { e.pos.copy(top); randDir(e.vel).multiplyScalar(rand(1, 6) * s); e.life = rand(1, 2.2); e.size = rand(0.07, 0.18) * s; });
      }
      for (let i = 0; i < N; i++) {
        const st = tBreak + i * 0.012, fall = flight - tBreak + (i === 0 ? 0 : (i % 3) * 0.09);
        const f = clamp01((t - st) / fall);
        pos.lerpVectors(from[i], land[i], f * f); pos.x += (land[i].x - from[i].x) * (ease.out3(f) - f * f) * 0.9; pos.z += (land[i].z - from[i].z) * (ease.out3(f) - f * f) * 0.9;
        const live = broke && f < 1;
        heads[i].position.copy(pos); setOrb(heads[i], (i === 0 ? 1.6 : 1.0) * s, live ? 1 : 0);
        streaks[i].u.uWidth.value = (i === 0 ? 0.7 : 0.4) * s;
        streaks[i].u.uOpacity.value = live ? 1 : Math.max(0, streaks[i].u.uOpacity.value - dt * 4);
        if (broke) streaks[i].push(f >= 1 ? land[i] : pos);
        if (broke && f >= 1 && !done[i]) { done[i] = true; pops[i].fire(land[i].clone().setY(0.5), (i === 0 ? 1.3 : 0.7) * s); }
        pops[i].update(dt);
      }
      boom.update(dt);
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

const BAND_FRAG = /* glsl */ `
uniform sampler2D uMap; uniform vec3 uColor, uColor2; uniform float uIntensity, uStyle, uOpacity, uCount, uSpin;
varying vec2 vUv;
void main(){
  float x = vUv.x * uCount + uTime * uSpin; float id = floor(x); vec2 f = vec2(fract(x), vUv.y);
  float cellI = floor(hash11(id + 3.0) * 16.0); vec2 c = vec2(mod(cellI, 4.0), floor(cellI / 4.0));
  vec2 g2 = vec2((f.x - 0.5) * 1.15 + 0.5, f.y);
  vec2 uv = (c + vec2(g2.x, 1.0 - g2.y)) / 4.0 * vec2(1.0, -1.0) + vec2(0.0, 1.0);
  float inside = step(0.02, g2.x) * step(g2.x, 0.98);
  float g = texture2D(uMap, uv).r * inside, soft = texture2D(uMap, uv, 2.0).r * inside;
  float rule = smoothstep(0.035, 0.0, abs(vUv.y - 0.04)) + smoothstep(0.035, 0.0, abs(vUv.y - 0.96));
  vec3 col; float a; float body = uBody;
  if (uStyle > 1.5) { a = max(smoothstep(0.3, 0.6, g), rule * 0.7); col = uColor * 0.12; body = 1.0; }
  else { a = sat(smoothstep(0.25, 0.6, g) + soft * 0.7 + rule); col = mix(uColor, uColor2, soft) * uIntensity * 1.5; col = mix(col, vec3(2.2), smoothstep(0.5, 0.85, g)); }
  gl_FragColor = fx(col, a * uOpacity, body);
}`;

/** Shem ha-Mephorash: the seal is written under the target, rings of letter-triads turn around it, and a pillar of light comes down. */
function createName(ctx: FxContext): Effect {
  const root = new THREE.Group(), at = new THREE.Group(); root.add(at);
  const seal = makeSigilDisc(ctx.assets.sigil.kabbalah);
  const B = 3;
  const bands = Array.from({ length: B }, (_, i) => {
    const g = new THREE.CylinderGeometry(1, 1, 1, 96, 1, true);
    const m = new THREE.Mesh(g, fxMaterial({ vertexShader: UV_VERT, fragmentShader: BAND_FRAG, uniforms: fxUniforms({ uMap: { value: ctx.assets.glyphs.kabbalah }, uCount: { value: 24 }, uSpin: { value: (i % 2 ? -1 : 1) * (0.5 + i * 0.25) } }) }));
    m.renderOrder = 4; return m;
  });
  const pillar = makeWall(3, 1.4, 0.35), coreBeam = makeWall(1, 2.2, 0.15), flash = makeOrb(1), sky = makeOrb(1), shock = groundRing(), shock2 = groundRing(), pop = new Pop(ctx);
  const motes = new Particles({ capacity: 900, shape: 'star', drag: 0.5, turbulence: 0.3, spin: 2, size1: 0.2 });
  const letters = new Particles({ capacity: 200, shape: 'glyph', map: ctx.assets.glyphs.kabbalah, grid: 4, drag: 0.4, turbulence: 0.15, size0: 1, size1: 1.2, fade: 0.5 });
  at.add(seal, shock, shock2, pillar, coreBeam, ...bands, motes.mesh, letters.mesh, sky, flash, pop.group);
  let p: FxParams; let t = 99; let fired = false;
  return {
    object: root,
    trigger() { t = 0; fired = false; pop.reset(); },
    set(np) {
      p = np; for (const m of [seal.material, pillar.material, coreBeam.material, flash.material, sky.material, shock.material, shock2.material, ...bands.map((b) => b.material)]) applyParams(m, p);
      pop.set(p); styleParts(motes, p, 2.2); styleParts(letters, p, 1.8);
      if (p.style !== 'ink') letters.setColors(p.color2, p.color, 1.8 * p.intensity);
    },
    update(dt) {
      const { dist, power, flight } = spellArgs(p), s = p.scale * (1 + 0.55 * power);
      at.position.set(0, 0, dist);
      const R = 5.2 * s, after = t - flight, hold = 0.9 + 0.8 * power;
      const out = 1 - clamp01((after - hold - 0.4) / 0.6);
      const rev = ease.inOut(clamp01(t / (flight * 0.75)));
      setSigil(seal, R * 2.3, rev, out, [t * 0.25, -t * 0.4, 0], after > 0 && after < 0.8 ? after / 0.7 : -1);
      const nb = 1 + Math.round(power * 2);
      bands.forEach((b, i) => {
        const on = i < nb, appear = ease.out3(clamp01((t - 0.15 - i * 0.22) / 0.4));
        const r = R * (0.42 + i * 0.2) * (after > 0 ? 1 + 0.25 * ease.out3(clamp01(after / 0.4)) : 1);
        b.scale.set(r, 0.62 * s, r); b.position.y = 0.9 + i * 1.05 * s + Math.sin(t * 1.3 + i) * 0.08;
        b.material.uniforms.uCount.value = 24 + i * 12; b.material.uniforms.uOpacity.value = on ? appear * out : 0; b.visible = on && appear > 0;
      });
      // warning light from above while the seal is written
      sky.position.set(0, 16, 0); setOrb(sky, 6 * s * rev, after < 0 ? rev * 0.8 : 0);
      const surge = after > 0 ? Math.min(1, after / 0.12) * clamp01((hold + 0.4 - after) / 0.4) : 0;
      pillar.scale.set(R * 0.5 * (0.6 + 0.4 * surge), 26, R * 0.5 * (0.6 + 0.4 * surge)); pillar.material.uniforms.uOpacity.value = surge * 0.95 + (after < 0 ? rev * 0.12 : 0); pillar.visible = true;
      coreBeam.scale.set(R * 0.2 * surge, 26, R * 0.2 * surge); coreBeam.material.uniforms.uOpacity.value = surge; coreBeam.visible = surge > 0.01;
      flash.position.set(0, 1.2, 0); setOrb(flash, R * (1.5 + 2.5 * ease.out3(clamp01(after / 0.2))), after > 0 ? Math.max(0, 1 - after / 0.5) : 0);
      const o = clamp01(after / 0.8), o2 = clamp01((after - 0.15) / 0.9);
      setRing(shock, R * 4.2, 0.05 + 0.9 * ease.out5(o), 0.1, after > 0 && o < 1 ? 1 - o : 0);
      setRing(shock2, R * 5.5, 0.05 + 0.9 * ease.out3(o2), 0.04, o2 > 0 && o2 < 1 ? (1 - o2) * 0.7 : 0);
      if (!fired && after >= 0) { fired = true; pop.fire(V(0, 1, 0), 2.2 * s); }
      if (rev > 0.3 && out > 0.3) {
        letters.stream(8 + 40 * surge, dt, (e) => { const a = rand(Math.PI * 2), r = rand(0.2, 1) * R; e.pos.set(Math.cos(a) * r, 0.2, Math.sin(a) * r); e.vel.set(0, rand(0.6, 1.4) + 4 * surge, 0); e.life = rand(1.2, 2.2); e.size = rand(0.3, 0.5) * s; });
        motes.stream(60 + 400 * surge, dt, (e) => { const a = rand(Math.PI * 2), r = Math.sqrt(rand(1)) * R; e.pos.set(Math.cos(a) * r, 0.1, Math.sin(a) * r); e.vel.set(0, rand(0.5, 2) + 8 * surge, 0); e.life = rand(0.8, 1.6); e.size = rand(0.06, 0.16) * s; });
      }
      if (surge > 0) driveLight(ctx, V(0, 3, dist), p.color, 120 * p.intensity * surge);
      pop.update(dt);
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

const GOLD = { radiant: ['#ffb62e', '#fff2b8'] as [string, string], glintstone: ['#5fb4ff', '#fff3cf'] as [string, string] };
export const spellLetters = spellDef({
  id: 'spell-letters', name: 'Kabbalah I · Mother Letters', period: 1.8, pal: GOLD, dist: 12, flight: 0.4, create: createLetters,
  blurb: 'Glyph billboards from the Hebrew atlas inside a halo, ribbon tails, glyph + star wake, one to three letters by charge.',
  ref: 'ER Glintstone Pebble / Glintstone Stars (white-hot head, thin teal tail, 1-3 shots); Genshin catalyst normals (Ningguang: flat gold gems with a hard white core).',
});
export const spellLash = spellDef({
  id: 'spell-lash', name: 'Kabbalah II · Lashes of Fire', period: 2.0, pal: { radiant: ['#ff7a1f', '#fff0a8'], glintstone: ['#ffb14a', '#fff6dc'] }, dist: 9, flight: 0.16, create: createLash,
  blurb: 'Whip ribbon whose tip lags the hand, flipbook flame along its length, tip crack, burning ground arc that draws on with the sweep.',
  ref: "ER Lansseax's Glaive / Giantsflame sweep (thick red-white arc, long afterglow); Genshin Diluc skill (solid orange crescent with white edge).",
});
export const spellKav = spellDef({
  id: 'spell-kav', name: 'Kabbalah III · Line of Light', period: 3.0, pal: GOLD, dist: 12, flight: 0.12, create: createKav,
  blurb: 'Three stacked ribbons (white core, coloured body, wide glow) held from hand to target, letters and motes drifting off it, sparks and a pulsing ring at the hit.',
  ref: 'ER Comet Azur (thick held ray, white core, heavy bloom); Genshin Ningguang / Lisa charged channel (thin, clean, flat-coloured line).',
});
export const spellVessel = spellDef({
  id: 'spell-vessel', name: 'Kabbalah IV · Breaking of the Vessels', period: 3.6, pal: GOLD, dist: 10, flight: 1.0, create: createVessel,
  blurb: 'Lathe-turned vessel mesh that fills bottom-up and cracks along noise veins, then bursts into 288 sparks and nine streaking shards that land in a ring.',
  ref: 'ER Founding Rain of Stars / Elden Stars (bright source overhead, streaks raining down); Genshin Ganyu burst (conjured solid overhead, shards fall in an area).',
});
export const spellName = spellDef({
  id: 'spell-name', name: 'Kabbalah V · The Explicit Name', period: 5.0, pal: GOLD, dist: 10, flight: 1.5, create: createName,
  blurb: 'Tree-of-Life seal drawn on, up to three counter-rotating cylinders of letter triads, light pillar with white core, two shock rings.',
  ref: 'ER Elden Stars / Law of Regression (gold circle then column of light); Genshin Zhongli burst and Albedo skill (large geo seal, hard-edged pillar).',
});
