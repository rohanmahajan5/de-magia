import * as THREE from 'three';
import { fxMaterial, UV_VERT } from '../../core/glsl';
import { disposeTree, type Effect, type FxContext, type FxParams } from '../../core/types';
import { makeWall } from '../util';
import {
  applyParams, Bolt, CHEST, clamp01, driveLight, ease, fxUniforms, groundRing, HAND, makeGlyph, makeOrb, makeSigilDisc, Particles, Pop, rand, randDir,
  Ribbon, setOrb, setRing, setSigil, spellArgs, spellDef, styleParts, V,
} from './kit';

const PAPER_FRAG = /* glsl */ `
uniform sampler2D uMap; uniform vec3 uColor, uColor2; uniform float uIntensity, uStyle, uOpacity, uSeed, uHot;
varying vec2 vUv;
float cellTex(float cellI, vec2 f){
  vec2 c = vec2(mod(cellI, 4.0), floor(cellI / 4.0));
  return texture2D(uMap, (c + vec2(f.x, 1.0 - f.y)) / 4.0 * vec2(1.0, -1.0) + vec2(0.0, 1.0)).r;
}
void main(){
  // a tall strip: header bar, three stacked characters, a seal dot
  vec2 uv = vUv; float y = uv.y * 3.4 - 0.25; float row = floor(y);
  vec2 f = vec2((uv.x - 0.5) * 1.25 + 0.5, fract(y));
  float inside = step(0.0, row) * step(row, 2.0) * step(0.0, f.x) * step(f.x, 1.0);
  float glyph = cellTex(8.0 + floor(hash11(row + uSeed * 7.0) * 8.0), f) * inside;
  float bar = step(0.9, uv.y) * step(uv.y, 0.96) * step(0.12, uv.x) * step(uv.x, 0.88);
  float edge = step(uv.x, 0.04) + step(0.96, uv.x) + step(uv.y, 0.015) + step(0.985, uv.y);
  float ink = max(smoothstep(0.3, 0.55, glyph), bar);
  float fibre = nz(uv * vec2(2.0, 0.7) + uSeed).r;
  vec3 paper = uStyle > 1.5 ? vec3(0.93, 0.9, 0.84) : uColor * (0.8 + 0.25 * fibre);
  vec3 inkc = uStyle > 1.5 ? vec3(0.07) : uColor2;
  vec3 c = mix(paper, inkc, max(ink, edge * 0.6));
  c = mix(c, vec3(1.0) + inkc * 2.0 * uIntensity, ink * uHot);            // the writing lights up before it goes off
  c += uColor * uHot * 0.5 * uIntensity;
  gl_FragColor = vec4(c * uOpacity, uOpacity);
}`;

/** Fu: paper talismans flicked from the fingers; they tumble, stick upright at the target, the writing lights, and they go off. */
function createFu(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const N = 5, geo = new THREE.PlaneGeometry(0.42, 1.05);
  const papers = Array.from({ length: N }, (_, i) => {
    const m = new THREE.Mesh(geo, fxMaterial({ vertexShader: UV_VERT, fragmentShader: PAPER_FRAG, uniforms: fxUniforms({ uMap: { value: ctx.assets.glyphs.daoist }, uSeed: { value: i * 0.37 + 0.1 }, uHot: { value: 0 } }) }));
    m.renderOrder = 5; return m;
  });
  const tails = papers.map(() => new Ribbon(20)), pops = papers.map(() => new Pop(ctx)), glows = papers.map(() => makeOrb(1));
  const scraps = new Particles({ capacity: 300, shape: 'petal', drag: 2, gravity: V(0, -2.5, 0), spin: 8, turbulence: 0.4, size1: 0.8, fade: 0.7, body: 1 });
  const glyphs = new Particles({ capacity: 120, shape: 'glyph', map: ctx.assets.glyphs.daoist, grid: 4, drag: 1.5, size0: 0.6, size1: 1.6, fade: 0.4 });
  for (let i = 0; i < N; i++) root.add(tails[i].mesh, glows[i], papers[i], pops[i].group);
  root.add(scraps.mesh, glyphs.mesh);
  let p: FxParams; let t = 99; const done: boolean[] = new Array(N).fill(false); const pos = V(), to = V();
  return {
    object: root,
    trigger() { t = 0; done.fill(false); pops.forEach((x) => x.reset()); tails.forEach((r) => r.reset(HAND)); },
    set(np) {
      p = np;
      for (let i = 0; i < N; i++) { applyParams(papers[i].material, p); applyParams(tails[i].material, p); applyParams(glows[i].material, p); pops[i].set(p); tails[i].u.uWidth.value = 0.3 * p.scale; }
      scraps.setColors(p.style === 'ink' ? '#ece6d8' : p.color, p.style === 'ink' ? '#ece6d8' : p.color, 1);
      styleParts(glyphs, p, 2); if (p.style !== 'ink') glyphs.setColors(p.color2, p.color2, 2 * p.intensity);
    },
    update(dt) {
      const { dist, power, flight } = spellArgs(p), s = p.scale;
      const count = 1 + Math.round(power * 4), stick = 0.3, travel = Math.max(0.08, flight - stick);
      for (let i = 0; i < N; i++) {
        const on = i < count, st = i * 0.035, k = clamp01((t - st) / travel);
        const side = (i - (count - 1) / 2);
        to.set(side * 0.55, CHEST + 0.25 - Math.abs(side) * 0.12, dist - 0.35);
        pos.lerpVectors(HAND, to, k); pos.x += Math.sin(k * Math.PI) * side * 1.5; pos.y += Math.sin(k * Math.PI) * (0.4 + Math.abs(side) * 0.2);
        const stuck = k >= 1, gone = t - st >= travel + stick;
        const m = papers[i]; m.position.copy(pos);
        if (stuck) m.rotation.set(0, Math.PI, side * 0.12); else m.rotation.set(t * 9 + i, Math.PI + Math.sin(t * 14 + i) * 0.5, t * 6);
        m.scale.setScalar(s * (0.8 + 0.5 * clamp01(k * 3)));
        const hot = stuck ? clamp01((t - st - travel) / stick) : 0;
        m.material.uniforms.uHot.value = hot * hot; m.material.uniforms.uOpacity.value = on && t >= st && !gone ? 1 : 0; m.visible = on && t >= st && !gone;
        glows[i].position.copy(pos); setOrb(glows[i], s * (0.8 + 2.2 * hot), m.visible ? (stuck ? hot : 0.25) : 0);
        tails[i].u.uOpacity.value = on && t >= st && !stuck ? 0.8 : Math.max(0, tails[i].u.uOpacity.value - dt * 6);
        if (on && t >= st) tails[i].push(pos);
        if (on && gone && !done[i]) {
          done[i] = true; const at = to.clone();
          pops[i].fire(at, (count === 1 ? 0.9 : 0.6) * s);
          scraps.burst(22, (e) => { e.pos.copy(at); randDir(e.vel).multiplyScalar(rand(1, 5)); e.life = rand(0.6, 1.2); e.size = rand(0.08, 0.18) * s; });
          glyphs.burst(3, (e) => { e.pos.copy(at); randDir(e.vel).multiplyScalar(rand(0.4, 1.2)); e.vel.y = Math.abs(e.vel.y) + 0.6; e.life = rand(0.5, 0.9); e.size = rand(0.5, 0.9) * s; });
        }
        pops[i].update(dt);
      }
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

const CRESCENT_FRAG = /* glsl */ `
uniform vec3 uColor, uColor2; uniform float uIntensity, uStyle, uOpacity;
varying vec2 vUv;
void main(){
  float x = vUv.x * 2.0 - 1.0, y = vUv.y;                    // x across the arc, y up
  float prof = sqrt(sat(1.0 - x * x));                       // crescent: tall in the middle, pointed ends
  float h = y / max(prof, 1e-3);
  vec3 n = nz(vec2(x * 0.8 + 0.3, y * 0.5 - uTime * 0.9));
  float body_ = smoothstep(1.0, 0.75, h) * smoothstep(0.0, 0.05, y);
  float streak = smoothstep(0.3, 0.75, n.b + n.r * 0.5);
  float edge = smoothstep(0.75, 0.98, h) * step(h, 1.0);
  vec3 c; float a; float body = uBody;
  if (uStyle < 0.5) { a = max(body_ * (0.35 + 0.5 * streak), edge); c = mix(uColor, uColor2, bands(streak, 3.0)) * uIntensity * 1.3; c = mix(c, vec3(2.1), edge); }
  else if (uStyle < 1.5) { a = body_ * (0.12 + pow(streak, 2.0) * 0.8) + edge * 0.9; c = uColor * uIntensity * (0.7 + streak) + vec3(2.2) * edge + uColor2 * pow(n.b, 5.0) * 3.0; body *= 0.5; }
  else { a = max(body_ * smoothstep(0.35, 0.6, n.b + 0.2) * 0.85, edge * step(0.4, n.r)); c = uColor * 0.12; body = 1.0; }
  gl_FragColor = fx(c, a * uOpacity, body);
}`;

/** Breath Palm: a crescent of breath pushed from the palm that runs along the ground, growing as it goes. */
function createPalm(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const mk = (r: number) => {
    const g = new THREE.CylinderGeometry(r, r, 1, 48, 1, true, -1.15, 2.3); g.translate(0, 0.5, 0);
    const m = new THREE.Mesh(g, fxMaterial({ vertexShader: UV_VERT, fragmentShader: CRESCENT_FRAG, uniforms: fxUniforms() })); m.renderOrder = 4; return m;
  };
  const wave = mk(1), wave2 = mk(0.86), puff = makeOrb(1), swirl = groundRing(), pop = new Pop(ctx);
  const edges = [new Ribbon(30), new Ribbon(30)];
  const dust = new Particles({ capacity: 800, shape: 'flipbook', map: ctx.assets.wisp, grid: 8, drag: 1.6, gravity: V(0, 0.8, 0), size0: 0.6, size1: 2, fade: 0.35 });
  const leaves = new Particles({ capacity: 300, shape: 'petal', drag: 1.2, gravity: V(0, -1, 0), spin: 6, turbulence: 0.6, size1: 0.6 });
  root.add(swirl, dust.mesh, edges[0].mesh, edges[1].mesh, wave2, wave, leaves.mesh, puff, pop.group);
  let p: FxParams; let t = 99; let hit = false; const e0 = V(), e1 = V();
  return {
    object: root,
    trigger() { t = 0; hit = false; pop.reset(); edges.forEach((r) => r.reset(V(0, 0.2, 0.8))); },
    set(np) {
      p = np; for (const m of [wave.material, wave2.material, puff.material, swirl.material, edges[0].material, edges[1].material]) applyParams(m, p);
      pop.set(p); styleParts(dust, p, 1.1); styleParts(leaves, p, 1.4);
      if (p.style !== 'ink') { dust.setColors(p.color2, p.color, 0.9 * p.intensity); leaves.setColors(p.color2, p.color, 1.4 * p.intensity); }
    },
    update(dt) {
      const { dist, power, flight } = spellArgs(p), s = p.scale * (1 + 0.7 * power);
      const k = clamp01(t / flight), live = k < 1;
      const z = 0.8 + (dist - 0.8) * k, r = (0.9 + 1.0 * ease.out3(k)) * s, h = (1.2 + 0.6 * ease.out3(k)) * s;
      const fade = live ? clamp01(t / 0.06) : Math.max(0, 1 - (t - flight) / 0.2);
      for (const [m, kk, back] of [[wave, 1, 0], [wave2, 0.8, 0.5]] as [THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>, number, number][]) {
        m.position.set(0, 0, z - r - back * s); m.scale.set(r, h * kk, r); m.material.uniforms.uOpacity.value = fade * (kk === 1 ? 0.7 : 0.4); m.visible = fade > 0.001;
      }
      puff.position.copy(HAND); setOrb(puff, 2.4 * s * (1 - clamp01(t / 0.22)) + 0.01, t < 0.22 ? 0.9 : 0);
      swirl.position.set(0, 0.05, 0.6); setRing(swirl, 5 * s, 0.1 + 0.8 * ease.out3(clamp01(t / 0.4)), 0.08, t < 0.4 ? 1 - t / 0.4 : 0);
      const ex = Math.sin(1.15) * r, ez = z - r + Math.cos(1.15) * r;
      e0.set(-ex, 0.15, ez); e1.set(ex, 0.15, ez);
      edges.forEach((rb, i) => { rb.u.uWidth.value = 0.35 * s; rb.u.uOpacity.value = fade * 0.9; rb.push(i ? e1 : e0); });
      if (live) {
        dust.stream(220, dt, (e) => { const a = rand(-1.1, 1.1); e.pos.set(Math.sin(a) * r, rand(0.05, 0.4), z - r + Math.cos(a) * r); e.vel.set(rand(-0.5, 0.5), rand(0.3, 1.2), rand(2, 5)); e.life = rand(0.4, 0.8); e.size = rand(0.6, 1.3) * s; });
        leaves.stream(50, dt, (e) => { const a = rand(-1.1, 1.1); e.pos.set(Math.sin(a) * r, rand(0.2, h), z - r + Math.cos(a) * r); e.vel.set(rand(-2, 2), rand(0.5, 2.5), rand(1, 4)); e.life = rand(0.5, 1); e.size = rand(0.08, 0.2) * s; });
        driveLight(ctx, V(0, 1, z), p.color, 14 * p.intensity);
      }
      if (!hit && k >= 1) { hit = true; pop.fire(V(0, CHEST, dist), (0.8 + 0.5 * power) * s); }
      pop.update(dt);
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

// The Northern Dipper as drawn for bugang: bowl (Tianshu, Tianxuan, Tianji, Tianquan) then handle (Yuheng, Kaiyang, Yaoguang).
const DIPPER: [number, number][] = [[-0.95, -0.55], [-0.9, 0.05], [-0.35, 0.2], [-0.25, -0.4], [0.2, -0.5], [0.62, -0.28], [1.0, 0.25]];
const DIPPER_ORDER = [0, 1, 2, 3, 4, 5, 6];

/** Pacing the Dipper: seven stars are stepped out on the ground, joined by a line, and then each one falls from the sky. */
function createDipper(ctx: FxContext): Effect {
  const root = new THREE.Group(), at = new THREE.Group(); root.add(at);
  const N = 7;
  const marks = DIPPER.map(() => makeOrb(1)), circles = DIPPER.map(() => groundRing());
  const heads = DIPPER.map(() => makeOrb(1)), streaks = DIPPER.map(() => new Ribbon(22)), pops = DIPPER.map(() => new Pop(ctx));
  const line = new Ribbon(64); line.u.uTaper.value = 0; line.u.uFlow.value = 0.3;
  const motes = new Particles({ capacity: 500, shape: 'star', drag: 0.6, turbulence: 0.25, spin: 2, size1: 0.2 });
  at.add(line.mesh, motes.mesh);
  for (let i = 0; i < N; i++) at.add(circles[i], streaks[i].mesh, marks[i], heads[i], pops[i].group);
  let p: FxParams; let t = 99; const done: boolean[] = new Array(N).fill(false);
  const pts = DIPPER.map(() => V()), pos = V(), from = V(), path: THREE.Vector3[] = [];
  return {
    object: root,
    trigger() { t = 0; done.fill(false); pops.forEach((x) => x.reset()); },
    set(np) {
      p = np; for (const m of [line.material, ...marks.map((x) => x.material), ...circles.map((x) => x.material), ...heads.map((x) => x.material), ...streaks.map((x) => x.material)]) applyParams(m, p);
      pops.forEach((x) => x.set(p)); styleParts(motes, p, 2.2);
    },
    update(dt) {
      const { dist, power, flight } = spellArgs(p), s = p.scale * (1 + 0.6 * power);
      at.position.set(0, 0, dist);
      const R = 3.4 * s, tDraw = flight * 0.5, after = t - flight, out = 1 - clamp01((after - 0.5) / 0.5);
      for (let i = 0; i < N; i++) pts[i].set(DIPPER[i][0] * R, 0.12, DIPPER[i][1] * R);
      const prog = clamp01(t / tDraw) * (N - 1);       // how far the walk has got along the seven stars
      path.length = 0;
      for (let i = 0; i <= Math.floor(prog) && i < N; i++) path.push(pts[i]);
      if (prog < N - 1) path.push(pos.lerpVectors(pts[Math.floor(prog)], pts[Math.floor(prog) + 1], prog % 1).clone());
      if (path.length < 2) path.push(pts[0]);
      line.setPoints(path); line.u.uWidth.value = 0.16 * s; line.u.uOpacity.value = out * 0.9;
      for (let j = 0; j < N; j++) {
        const i = DIPPER_ORDER[j];
        const lit = clamp01(prog - i + 0.4);
        const fallAt = tDraw + (j / (N - 1)) * (flight - tDraw) - 0.32;      // last star lands exactly at `flight`
        const f = clamp01((t - fallAt) / 0.32), landed = f >= 1;
        marks[i].position.copy(pts[i]).setY(0.25); setOrb(marks[i], s * (0.7 + 0.5 * Math.sin(lit * Math.PI)), lit * (landed ? out * 0.6 : 1));
        circles[i].position.copy(pts[i]).setY(0.05); setRing(circles[i], 2.2 * s, 0.75 - 0.3 * clamp01((t - fallAt + 0.5) / 0.8), 0.06, lit * (landed ? 0 : 0.9));
        from.copy(pts[i]).add(V(2.5, 20, -4));
        if (t < fallAt) streaks[i].reset(from);
        pos.lerpVectors(from, pts[i], f * f);
        const live = t >= fallAt && !landed;
        heads[i].position.copy(pos); setOrb(heads[i], 1.5 * s, live ? 1 : 0);
        streaks[i].u.uWidth.value = 0.5 * s; streaks[i].u.uOpacity.value = live ? 1 : Math.max(0, streaks[i].u.uOpacity.value - dt * 4);
        if (t >= fallAt) streaks[i].push(landed ? pts[i] : pos);
        if (landed && !done[i]) { done[i] = true; pops[i].fire(pts[i].clone().setY(0.5), (0.7 + 0.25 * power) * s * (j === N - 1 ? 1.5 : 1)); }
        pops[i].update(dt);
        if (lit > 0.5 && out > 0.5) motes.stream(8, dt, (e) => { e.pos.copy(pts[i]); e.pos.x += rand(-0.4, 0.4); e.pos.z += rand(-0.4, 0.4); e.vel.set(0, rand(0.5, 1.5), 0); e.life = rand(0.6, 1.2); e.size = rand(0.05, 0.12) * s; });
      }
      if (after < 0.6) driveLight(ctx, V(0, 2, dist), p.color, 20 * p.intensity);
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

// one tint per phase: wood, fire, earth, metal, water
const WUXING = ['#3fd27a', '#ff5a3a', '#ffc94a', '#f2f6ff', '#3f8cff'];

/** Five Thunders: a bagua seal, five bolts (one per phase) round the target, then the centre strike. */
function createWulei(ctx: FxContext): Effect {
  const root = new THREE.Group(), at = new THREE.Group(); root.add(at);
  const seal = makeSigilDisc(ctx.assets.sigil.daoist);
  const bolts = WUXING.map(() => new Bolt()), pops = WUXING.map(() => new Pop(ctx)), marks = WUXING.map((_, i) => { const g = makeGlyph(ctx.assets.glyphs.daoist); g.material.uniforms.uCell.value = i; return g; });
  const big = new Bolt(), big2 = new Bolt(), boom = new Pop(ctx), flash = makeOrb(1), cloud = makeOrb(1), r1 = groundRing(), r2 = groundRing();
  const sparks = new Particles({ capacity: 700, shape: 'streak', stretch: 0.3, drag: 2.2, gravity: V(0, -9, 0) });
  at.add(seal, r1, r2, ...bolts.map((b) => b.group), big.group, big2.group, sparks.mesh, ...marks, cloud, flash, ...pops.map((x) => x.group), boom.group);
  let p: FxParams; let t = 99; let n = 0; let fired = false; const pts = WUXING.map(() => V()), sky = V();
  const tint = (i: number): FxParams => (p.style === 'ink' ? p : { ...p, color: WUXING[i], color2: '#ffffff' });
  return {
    object: root,
    trigger() { t = 0; n = 0; fired = false; bolts.forEach((b) => b.reset()); big.reset(); big2.reset(); pops.forEach((x) => x.reset()); boom.reset(); },
    set(np) {
      p = np; for (const m of [seal.material, flash.material, cloud.material, r1.material, r2.material]) applyParams(m, p);
      bolts.forEach((b, i) => b.set(tint(i))); pops.forEach((x, i) => x.set(tint(i))); marks.forEach((g, i) => applyParams(g.material, tint(i)));
      big.set(p); big2.set(p); boom.set(p); styleParts(sparks, p, 2.5);
    },
    update(dt) {
      const { dist, power, flight } = spellArgs(p), s = p.scale * (1 + 0.6 * power);
      at.position.set(0, 0, dist);
      const R = 3.6 * s, after = t - flight, out = 1 - clamp01((after - 0.5) / 0.5);
      setSigil(seal, R * 2.9, ease.inOut(clamp01(t / (flight * 0.4))), out, [t * -0.2, t * 0.3, t * 1.2], after > 0 && after < 0.7 ? after / 0.6 : -1);
      sky.set(0, 18, -2); cloud.position.copy(sky); setOrb(cloud, 10 * s, after < 0.3 ? clamp01(t / 0.3) * 0.5 : 0);
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i / 5) * Math.PI * 2; pts[i].set(Math.cos(a) * R, 0, Math.sin(a) * R);
        const due = flight * (0.3 + 0.12 * i);
        marks[i].position.copy(pts[i]).setY(1.1 + Math.sin(t * 3 + i) * 0.1); setOrb(marks[i], 1.3 * s, t < due ? clamp01(t / 0.2) : Math.max(0, 1 - (t - due) / 0.3));
        if (n === i && t >= due) {
          n++; bolts[i].fire(V(pts[i].x * 0.4 + rand(-1, 1), 18, pts[i].z * 0.4 - 2), pts[i], 0.8 * s); pops[i].fire(pts[i].clone().setY(0.4), 0.8 * s);
          sparks.burst(50, (e) => { e.pos.copy(pts[i]); randDir(e.vel).multiplyScalar(rand(3, 10) * s); e.vel.y = Math.abs(e.vel.y) + 2; e.life = rand(0.3, 0.7); e.size = rand(0.04, 0.09) * s; });
        }
        const v = bolts[i].update(dt); pops[i].update(dt);
        if (v > 0.05) driveLight(ctx, V(pts[i].x, 2, pts[i].z + dist), WUXING[i], 60 * p.intensity * v);
      }
      if (!fired && after >= 0) {
        fired = true; big.fire(sky, V(0, 0, 0), (1.6 + power) * s); big2.fire(V(1.5, 18, -1), V(0, 0, 0), (1 + power) * s); boom.fire(V(0, 0.8, 0), (1.6 + 0.6 * power) * s);
        sparks.burst(200, (e) => { e.pos.set(0, 0.2, 0); randDir(e.vel).multiplyScalar(rand(4, 18) * s); e.vel.y = Math.abs(e.vel.y) + 3; e.life = rand(0.4, 1); e.size = rand(0.05, 0.12) * s; });
      }
      const v = big.update(dt); big2.update(dt); boom.update(dt);
      flash.position.set(0, 1.2, 0); setOrb(flash, R * (1.5 + 2 * ease.out3(clamp01(after / 0.15))), v);
      const o = clamp01(after / 0.7), o2 = clamp01((after - 0.1) / 0.9);
      setRing(r1, R * 5, 0.05 + 0.9 * ease.out5(o), 0.1, after > 0 && o < 1 ? 1 - o : 0);
      setRing(r2, R * 6, 0.05 + 0.9 * ease.out3(o2), 0.04, o2 > 0 && o2 < 1 ? (1 - o2) * 0.7 : 0);
      if (v > 0.05) driveLight(ctx, V(0, 3, dist), p.color, 150 * p.intensity * v);
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

const TAIJI_FRAG = /* glsl */ `
uniform vec3 uColor, uColor2; uniform float uIntensity, uStyle, uOpacity, uSpin, uWhite;
varying vec2 vUv;
void main(){
  vec2 q = rot(uSpin) * (vUv * 2.0 - 1.0); float d = length(q);
  float w = 0.012;
  float yang = smoothstep(-w, w, q.x);
  yang = mix(yang, 1.0, smoothstep(0.5 + w, 0.5 - w, length(q - vec2(0.0, 0.5))));
  yang = mix(yang, 0.0, smoothstep(0.5 + w, 0.5 - w, length(q + vec2(0.0, 0.5))));
  yang = mix(yang, 0.0, smoothstep(0.13 + w, 0.13 - w, length(q - vec2(0.0, 0.5))));
  yang = mix(yang, 1.0, smoothstep(0.13 + w, 0.13 - w, length(q + vec2(0.0, 0.5))));
  float disc = smoothstep(1.0, 0.985, d);
  float rim = smoothstep(0.03, 0.0, abs(d - 0.97));
  vec3 n = nz(vec2(atan(q.y, q.x) / TAU * 2.0 + d * 0.6, d * 0.8 - uTime * 0.15));
  float swirl = smoothstep(0.35, 0.8, n.b);
  vec3 c; float a; float body = uBody;
  if (uStyle < 0.5) {
    c = mix(uColor * (0.25 + 0.35 * swirl), uColor2 * 1.5 + uColor * swirl * 0.6, yang) * uIntensity; c = mix(c, vec3(2.0), rim);
    a = disc * mix(0.55, 0.9, yang) + rim;
  } else if (uStyle < 1.5) {
    c = uColor * uIntensity * (0.25 + swirl * 0.9) * (0.4 + yang) + vec3(1.8) * (rim + yang * pow(n.g, 5.0) * 3.0) + uColor2 * yang * 0.7;
    a = disc * mix(0.3, 0.75, yang) + rim; body *= 0.6;
  } else {
    float brush = smoothstep(0.1, 0.45, n.b + 0.3);
    c = mix(vec3(0.07), vec3(0.95, 0.93, 0.88), yang); a = disc * 0.92 * mix(brush, 1.0, yang) + rim; body = 1.0;
  }
  c = mix(c, vec3(2.4), uWhite); a = mix(a, disc, uWhite);
  gl_FragColor = fx(c, a * uOpacity, body);
}`;

/** Jindan: the elixir rises from the lower field, a taiji opens over the ground inside the eight trigrams, turns, and collapses to nothing. */
function createJindan(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const bagua = makeSigilDisc(ctx.assets.sigil.daoist);
  const taiji = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), fxMaterial({ vertexShader: UV_VERT, fragmentShader: TAIJI_FRAG, uniforms: fxUniforms({ uSpin: { value: 0 }, uWhite: { value: 0 } }) }));
  taiji.rotation.x = -Math.PI / 2; taiji.position.y = 0.06; taiji.renderOrder = 3;
  const pill = makeOrb(1), halo = makeOrb(1), thread = new Ribbon(40), wall = makeWall(5, 0.9, 1.4), flash = makeOrb(1), r1 = groundRing(), r2 = groundRing(), pop = new Pop(ctx);
  const tri = new Particles({ capacity: 200, shape: 'glyph', map: ctx.assets.glyphs.daoist, grid: 4, drag: 0.4, turbulence: 0.1, size0: 1, size1: 1.2, fade: 0.5 });
  const mist = new Particles({ capacity: 700, shape: 'flipbook', map: ctx.assets.wisp, grid: 8, drag: 1, size0: 0.7, size1: 2.2, fade: 0.3, attract: 0 });
  const motes = new Particles({ capacity: 800, shape: 'star', drag: 0.5, turbulence: 0.3, spin: 2, size1: 0.2 });
  root.add(bagua, taiji, r1, r2, wall, mist.mesh, tri.mesh, motes.mesh, thread.mesh, halo, pill, flash, pop.group);
  let p: FxParams; let t = 99; let fired = false; const pos = V(), base = V(0, 1.0, 0.22);
  return {
    object: root,
    trigger() { t = 0; fired = false; pop.reset(); thread.reset(base); },
    set(np) {
      p = np; for (const m of [bagua.material, taiji.material, pill.material, halo.material, thread.material, wall.material, flash.material, r1.material, r2.material]) applyParams(m, p);
      pop.set(p); styleParts(tri, p, 1.8); styleParts(mist, p, 0.9); styleParts(motes, p, 2.2);
      if (p.style !== 'ink') { tri.setColors(p.color2, p.color, 1.8 * p.intensity); mist.setColors(p.color2, p.color, 0.8 * p.intensity); }
    },
    update(dt) {
      const { dist, power, flight } = spellArgs(p), s = p.scale;
      const R = Math.max(4, dist), after = t - flight, k = clamp01(t / flight);
      const open = ease.out3(clamp01((t - flight * 0.25) / (flight * 0.6)));
      const collapse = after > 0 ? ease.inOut(clamp01(after / 0.35)) : 0;
      const rr = R * open * (1 - collapse);
      // elixir: dantian -> above the crown, on a small spiral
      const up = ease.inOut(clamp01(t / (flight * 0.55)));
      pos.set(Math.sin(up * 9) * 0.25 * (1 - up), 1.0 + 1.9 * up, base.z * (1 - up) + Math.cos(up * 9) * 0.25 * (1 - up));
      pill.position.copy(pos); halo.position.copy(pos);
      setOrb(pill, s * (0.5 + 0.7 * k + 0.1 * Math.sin(t * 12)), after < 0.35 ? 1 : 0); setOrb(halo, s * (1.6 + 3 * k), after < 0.35 ? 0.5 : 0);
      thread.u.uWidth.value = 0.22 * s; thread.u.uOpacity.value = after < 0 ? 0.9 : Math.max(0, thread.u.uOpacity.value - dt * 3); thread.push(pos);
      taiji.scale.setScalar(Math.max(rr, 1e-3)); const tu = taiji.material.uniforms;
      tu.uSpin.value = t * (0.8 + 3 * k * k) + collapse * 8; tu.uWhite.value = after > 0 ? clamp01(after / 0.3) : 0; tu.uOpacity.value = after < 0.4 ? clamp01(open * 3) : 0; taiji.visible = tu.uOpacity.value > 0.001 && rr > 0.01;
      setSigil(bagua, R * 3.0 * (1 - collapse), ease.inOut(clamp01(t / (flight * 0.5))), after < 0.4 ? 1 : 0, [-t * 0.35, 0, 0]);
      wall.scale.set(Math.max(rr, 1e-3), (1.2 + 3.5 * k) * s, Math.max(rr, 1e-3)); wall.material.uniforms.uOpacity.value = after < 0.35 ? open * (0.35 + 0.5 * k) : 0; wall.visible = wall.material.uniforms.uOpacity.value > 0.001;
      if (after < 0 && open > 0.1) {
        tri.stream(14, dt, (e) => { const a = rand(Math.PI * 2); e.pos.set(Math.cos(a) * rr * 0.92, 0.3, Math.sin(a) * rr * 0.92); e.vel.set(0, rand(0.6, 1.5), 0); e.life = rand(1, 1.8); e.size = rand(0.35, 0.6) * s; });
        mist.stream(120, dt, (e) => { const a = rand(Math.PI * 2), r = Math.sqrt(rand(1)) * rr; e.pos.set(Math.cos(a) * r, rand(0.1, 0.5), Math.sin(a) * r); e.vel.set(-Math.sin(a) * 2.5, rand(0.1, 0.6), Math.cos(a) * 2.5); e.life = rand(0.6, 1.2); e.size = rand(0.8, 1.8) * s; });
        motes.stream(120, dt, (e) => { const a = rand(Math.PI * 2), r = Math.sqrt(rand(1)) * rr; e.pos.set(Math.cos(a) * r, 0.1, Math.sin(a) * r); e.vel.set(0, rand(0.5, 2.5), 0); e.life = rand(0.8, 1.6); e.size = rand(0.06, 0.15) * s; });
        driveLight(ctx, pos, p.color, 20 * p.intensity * k);
      }
      // emptiness: everything is drawn into the elixir, a white beat, then one clean ring
      const rel = after - 0.35;
      if (!fired && rel >= 0) { fired = true; pop.fire(V(0, 1.2, 0), (1.2 + 0.3 * power) * s); motes.burst(400, (e) => { e.pos.copy(pos); randDir(e.vel).multiplyScalar(rand(3, 16)); e.life = rand(0.6, 1.4); e.size = rand(0.06, 0.16) * s; }); }
      flash.position.set(0, 1.5, 0); setOrb(flash, R * (0.5 + 1.1 * ease.out3(clamp01(rel / 0.25))), rel > 0 ? Math.max(0, 1 - rel / 0.4) * 0.7 : collapse * 0.5);
      const o = clamp01(rel / 0.8), o2 = clamp01((rel - 0.15) / 1.0);
      setRing(r1, R * 2.6, 0.04 + 0.9 * ease.out5(o), 0.1, rel > 0 && o < 1 ? 1 - o : 0);
      setRing(r2, R * 3.2, 0.04 + 0.9 * ease.out3(o2), 0.03, o2 > 0 && o2 < 1 ? (1 - o2) * 0.7 : 0);
      if (rel > 0 && rel < 0.6) driveLight(ctx, V(0, 2, 0), p.color, 140 * p.intensity * (1 - rel / 0.6));
      pop.update(dt);
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

const JADE = { radiant: ['#2fd8b0', '#eafff2'] as [string, string], glintstone: ['#7a6bff', '#d8f6ff'] as [string, string] };
export const spellFu = spellDef({
  id: 'spell-fu', name: 'Daoist I · Paper Talisman', period: 2.0, pal: { radiant: ['#ffd24a', '#e8402a'], glintstone: ['#ffe9a8', '#ff5a3a'], ink: ['#14141a', '#d8402a'] }, dist: 10, flight: 0.7, create: createFu,
  blurb: 'Opaque paper strips with three atlas characters and a header bar; they tumble, stick, the writing heats to white and they burst into scraps.',
  ref: 'Genshin Shenhe / Chongyun / Yanfei talismans (yellow paper, red script, hard flat shapes); ER has no paper talisman, compared with Glintstone Pebble for speed and read.',
});
export const spellPalm = spellDef({
  id: 'spell-palm', name: 'Daoist II · Breath Palm', period: 2.0, pal: JADE, dist: 12, flight: 0.6, create: createPalm,
  blurb: 'Two nested arc meshes with a crescent profile and scrolling streaks, ground-edge ribbons, flipbook dust and leaves swept along.',
  ref: 'ER Glintstone Arc / Carian Slicer (thin bright crescent); Genshin Xiao / Jean wind blades (pale teal crescent, white edge, leaves).',
});
export const spellDipper = spellDef({
  id: 'spell-dipper', name: 'Daoist III · Pacing the Dipper', period: 3.4, pal: { radiant: ['#49b8ff', '#f4fbff'], glintstone: ['#7a6bff', '#d8f6ff'] }, dist: 10, flight: 0.9, create: createDipper,
  blurb: 'Seven ground stars lit in walking order and joined by a ribbon, then seven streaking stars that land on them one by one.',
  ref: 'ER Star Shower / Founding Rain of Stars (stars arcing down with thin tails); Genshin Mona / Keqing (constellation lines drawn on the ground, star impacts).',
});
export const spellWulei = spellDef({
  id: 'spell-wulei', name: 'Daoist IV · Five Thunders', period: 3.6, pal: { radiant: ['#a04bff', '#f0d8ff'], glintstone: ['#7a6bff', '#d8f6ff'] }, dist: 10, flight: 1.05, create: createWulei,
  blurb: 'Bagua seal, five phase-tinted bolts on a pentagon marked by trigram glyphs, then a double centre bolt with flash and two rings.',
  ref: "ER Ancient Dragons' Lightning Strike (several red-gold bolts walking over an area); Genshin Raiden / Keqing bursts (violet bolts with flat white cores over a ground seal).",
});
export const spellJindan = spellDef({
  id: 'spell-jindan', name: 'Daoist V · Golden Elixir', period: 5.0, pal: { radiant: ['#ffcf4a', '#f6fff4'], glintstone: ['#ffd76a', '#d8f6ff'] }, dist: 9, flight: 1.7, create: createJindan,
  blurb: 'Elixir orb spiralling up from the lower field, procedural taiji disc inside the bagua seal, rim wall, mist circulating, collapse to a white beat and one ring.',
  ref: "ER Terra Magica / Ranni's Dark Moon (large ground seal, slow build, single release); Genshin Zhongli / Shenhe fields (big readable ground disc with a hard rim).",
});
