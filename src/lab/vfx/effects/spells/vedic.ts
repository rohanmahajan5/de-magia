import * as THREE from 'three';
import { fxMaterial, UV_VERT } from '../../core/glsl';
import { disposeTree, type Effect, type FxContext, type FxParams } from '../../core/types';
import { makeWall } from '../util';
import {
  applyParams, Bolt, CHEST, clamp01, driveLight, ease, fxUniforms, groundRing, HAND, makeOrb, makeSigilDisc, Particles, Pop, rand, randDir,
  Ribbon, setOrb, setRing, setSigil, shellMaterial, spellArgs, spellDef, styleParts, V,
} from './kit';

const flame = (ctx: FxContext, cap = 700) => new Particles({ capacity: cap, shape: 'flipbook', map: ctx.assets.wisp, grid: 8, drag: 1.2, gravity: V(0, 2.4, 0), size0: 0.6, size1: 1.7, turbulence: 0.25, fade: 0.4 });

/** Agneyastra: a dart of fire with a flipbook-flame wake; charged, it grows and explodes. */
function createAgni(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const head = makeOrb(1), tail = new Ribbon(36), glow = new Ribbon(36), pop = new Pop(ctx), muzzle = makeOrb(1);
  const fire = flame(ctx), sparks = new Particles({ capacity: 400, shape: 'streak', stretch: 0.3, drag: 2, gravity: V(0, -3, 0) });
  root.add(glow.mesh, tail.mesh, fire.mesh, sparks.mesh, head, muzzle, pop.group);
  let p: FxParams; let t = 99; let hit = false; const pos = V(), to = V();
  return {
    object: root,
    trigger() { t = 0; hit = false; pop.reset(); tail.reset(HAND); glow.reset(HAND); },
    set(np) {
      p = np; for (const m of [head.material, tail.material, glow.material, muzzle.material]) applyParams(m, p);
      glow.u.uStyle.value = 1; pop.set(p); styleParts(fire, p, 1.5); styleParts(sparks, p, 2.4);
      if (p.style !== 'ink') fire.setColors(p.color2, p.color, 1.5 * p.intensity);
    },
    update(dt) {
      const { dist, power, flight } = spellArgs(p), s = p.scale * (1 + 0.9 * power);
      to.set(0, CHEST, dist);
      const k = clamp01(t / flight), live = k < 1;
      pos.lerpVectors(HAND, to, k); pos.y += Math.sin(k * Math.PI) * 0.25;
      head.position.copy(pos); setOrb(head, 1.5 * s, live ? 1 : 0);
      muzzle.position.copy(HAND); setOrb(muzzle, 2.2 * s * (1 - clamp01(t / 0.18)) + 0.01, t < 0.18 ? 1 : 0);
      tail.u.uWidth.value = 0.6 * s; glow.u.uWidth.value = 1.8 * s;
      tail.u.uOpacity.value = live ? 1 : Math.max(0, tail.u.uOpacity.value - dt * 5); glow.u.uOpacity.value = p.style === 'ink' ? 0 : tail.u.uOpacity.value * 0.4;
      tail.push(pos); glow.push(pos);
      if (live) {
        fire.stream(150, dt, (e) => { e.pos.copy(pos); randDir(e.vel).multiplyScalar(0.7); e.life = rand(0.3, 0.65); e.size = rand(0.5, 1.0) * s; });
        sparks.stream(70, dt, (e) => { e.pos.copy(pos); randDir(e.vel).multiplyScalar(rand(1, 4)); e.life = rand(0.2, 0.5); e.size = rand(0.04, 0.08) * s; });
        driveLight(ctx, pos, p.color, 18 * p.intensity);
      }
      if (!hit && k >= 1) {
        hit = true; pop.fire(to, 0.8 * s);
        fire.burst(Math.round(30 + 90 * power), (e) => { e.pos.copy(to); randDir(e.vel).multiplyScalar(rand(1, 5) * s); e.vel.y = Math.abs(e.vel.y); e.life = rand(0.5, 1); e.size = rand(0.8, 1.6) * s; });
      }
      pop.update(dt);
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

/** Vajra: a straight thunderbolt from the hand to the target; charged, it forks to ground around the target. */
function createVajra(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const main = new Bolt(), grounds = [new Bolt(), new Bolt(), new Bolt(), new Bolt()];
  const a = makeOrb(1), b = makeOrb(1), ring = groundRing(), pop = new Pop(ctx);
  const sparks = new Particles({ capacity: 500, shape: 'streak', stretch: 0.3, drag: 2.5, gravity: V(0, -9, 0) });
  root.add(main.group, ...grounds.map((g) => g.group), sparks.mesh, ring, a, b, pop.group);
  let p: FxParams; let t = 99; let fired = false; const to = V();
  return {
    object: root,
    trigger() { t = 0; fired = false; main.reset(); grounds.forEach((g) => g.reset()); pop.reset(); },
    set(np) { p = np; main.set(p); grounds.forEach((g) => g.set(p)); for (const m of [a.material, b.material, ring.material]) applyParams(m, p); pop.set(p); styleParts(sparks, p, 2.5); },
    update(dt) {
      const { dist, power, flight } = spellArgs(p), s = p.scale * (1 + 0.7 * power);
      to.set(0, CHEST, dist);
      const after = t - flight;
      // gather at the hand before release
      a.position.copy(HAND); setOrb(a, s * (after < 0 ? 0.6 + 1.6 * (t / flight) : 2.6 * Math.max(0, 1 - after / 0.25)), after < 0.25 ? 1 : 0);
      if (!fired && after >= 0) {
        fired = true; main.fire(HAND, to, s); pop.fire(to, 0.9 * s);
        const ng = Math.round(power * 4);
        for (let i = 0; i < ng; i++) { const an = (i / 4) * Math.PI * 2 + rand(0.6), r = rand(1.5, 3) * s; grounds[i].fire(to, V(Math.cos(an) * r, 0, dist + Math.sin(an) * r), 0.6 * s); }
        sparks.burst(120, (e) => { e.pos.copy(to); randDir(e.vel).multiplyScalar(rand(3, 13) * s); e.vel.y = Math.abs(e.vel.y) + 1; e.life = rand(0.3, 0.8); e.size = rand(0.04, 0.1) * s; });
      }
      const vis = main.update(dt); grounds.forEach((g) => g.update(dt));
      b.position.copy(to); setOrb(b, s * 3.2, vis);
      const o = clamp01(after / 0.6);
      ring.position.set(0, 0.05, dist); setRing(ring, 9 * s, 0.05 + 0.85 * ease.out5(o), 0.1, after > 0 && o < 1 ? 1 - o : 0);
      if (vis > 0) driveLight(ctx, to, p.color, 90 * p.intensity * vis);
      pop.update(dt);
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

const CHAKRA_FRAG = /* glsl */ `
uniform vec3 uColor, uColor2; uniform float uIntensity, uStyle, uOpacity, uSpin;
varying vec2 vUv;
void main(){
  vec2 q = vUv * 2.0 - 1.0; float d = length(q); float ang = atan(q.y, q.x) + uSpin;
  // 108 serrations in six groups of eighteen, swept back like saw teeth
  float tooth = fract(ang / TAU * 36.0 + d * 1.5);
  float rimR = 0.78 + 0.16 * (1.0 - tooth) * step(tooth, 0.92);
  float blade = smoothstep(rimR, rimR - 0.02, d) * smoothstep(0.56, 0.6, d);
  float hubRing = smoothstep(0.03, 0.0, abs(d - 0.56)) + smoothstep(0.025, 0.0, abs(d - 0.3)) + smoothstep(0.1, 0.07, d);
  float spokes = smoothstep(0.12, 0.0, abs(fract(ang / TAU * 8.0) - 0.5) * (d * 6.0)) * step(0.1, d) * step(d, 0.56);
  float petals = smoothstep(0.0, 0.05, 0.5 * abs(cos(ang * 8.0)) + 0.06 - abs(d - 0.43) * 3.0) * step(0.3, d) * step(d, 0.56) * 0.6;
  float n = nz(vec2(ang / TAU * 3.0, d - uTime * 0.6)).b;
  float fire = smoothstep(1.0, 0.75, d) * smoothstep(0.7, 0.95, d + n * 0.25) * 0.8;      // flame licking off the rim
  float solid = max(blade, max(hubRing, max(spokes, petals)));
  vec3 c; float a; float body = uBody;
  if (uStyle < 0.5) {
    c = mix(uColor, uColor2, bands(sat(1.2 - d + n * 0.3), 3.0)) * uIntensity * 1.4; c = mix(c, vec3(2.2), max(hubRing, blade * smoothstep(rimR - 0.07, rimR - 0.02, d)));
    a = max(solid, fire * 0.8);
  } else if (uStyle < 1.5) {
    c = uColor * uIntensity * (0.8 + n * 1.4) + vec3(2.2) * (hubRing + blade * pow(n, 3.0) * 2.0) + uColor2 * fire; a = sat(solid * 0.85 + fire); body *= 0.5;
  } else { c = mix(uColor * 0.12, uColor2, hubRing * 0.8); a = solid * smoothstep(0.15, 0.4, n + 0.3); body = 1.0; }
  gl_FragColor = fx(c, a * uOpacity, body);
}`;

/** Sudarshana Chakra: a serrated spinning wheel that flies out, cuts through (charged: circles the target) and returns to the hand. */
function createChakra(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const mat = fxMaterial({ vertexShader: UV_VERT, fragmentShader: CHAKRA_FRAG, uniforms: fxUniforms({ uSpin: { value: 0 } }) });
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat); disc.renderOrder = 5;
  const halo = makeOrb(1), trail = new Ribbon(48), glow = new Ribbon(48), pop = new Pop(ctx), pop2 = new Pop(ctx);
  const sparks = new Particles({ capacity: 700, shape: 'streak', stretch: 0.35, drag: 2, gravity: V(0, -5, 0) });
  const fire = flame(ctx, 400);
  root.add(glow.mesh, trail.mesh, fire.mesh, sparks.mesh, halo, disc, pop.group, pop2.group);
  let p: FxParams; let t = 99; let hits = 0; const pos = V(), prev = V(), to = V(), vel = V();
  return {
    object: root,
    trigger() { t = 0; hits = 0; pop.reset(); pop2.reset(); trail.reset(HAND); glow.reset(HAND); prev.copy(HAND); },
    set(np) {
      p = np; for (const m of [mat, halo.material, trail.material, glow.material]) applyParams(m, p);
      glow.u.uStyle.value = 1; pop.set(p); pop2.set(p); styleParts(sparks, p, 2.4); styleParts(fire, p, 1.4);
      if (p.style !== 'ink') fire.setColors(p.color2, p.color, 1.4 * p.intensity);
    },
    update(dt) {
      const { dist, power, flight } = spellArgs(p), s = p.scale * (1 + 0.8 * power);
      to.set(0, CHEST, dist);
      const orbitT = 0.25 + 0.9 * power, back = flight * 0.85, total = flight + orbitT + back;
      const R = 1.2 + 1.3 * power;
      if (t < flight) { const k = ease.inOut(t / flight); pos.lerpVectors(HAND, to, k); pos.x += Math.sin(k * Math.PI) * 2.2; pos.z -= R * k; }
      else if (t < flight + orbitT) { const a = -Math.PI / 2 + ((t - flight) / orbitT) * Math.PI * (1 + 2 * Math.round(power * 2)); pos.set(Math.cos(a) * R, CHEST + Math.sin(a * 2) * 0.25, dist + Math.sin(a) * R); }
      else { const k = ease.inOut(clamp01((t - flight - orbitT) / back)); pos.lerpVectors(V(0, CHEST, dist + R), HAND, k); pos.x -= Math.sin(k * Math.PI) * 2.2; }
      const live = t < total;
      vel.copy(pos).sub(prev); prev.copy(pos);
      disc.position.copy(pos); disc.rotation.set(-Math.PI / 2 + 0.35, 0, Math.sin(t * 3) * 0.15); disc.scale.setScalar(2.8 * s);
      mat.uniforms.uSpin.value = t * 22; mat.uniforms.uOpacity.value = live ? clamp01(t / 0.08) : 0; disc.visible = live;
      halo.position.copy(pos); setOrb(halo, 1.6 * s, live ? 0.2 : 0);
      trail.u.uWidth.value = 0.5 * s; glow.u.uWidth.value = 1.4 * s;
      trail.u.uOpacity.value = live ? 0.9 : Math.max(0, trail.u.uOpacity.value - dt * 4); glow.u.uOpacity.value = p.style === 'ink' ? 0 : trail.u.uOpacity.value * 0.35;
      trail.push(pos); glow.push(pos);
      if (live) {
        sparks.stream(160, dt, (e) => { const a = rand(Math.PI * 2); e.pos.set(pos.x + Math.cos(a) * 1.1 * s, pos.y, pos.z + Math.sin(a) * 1.1 * s); e.vel.set(-Math.sin(a), rand(-0.2, 0.5), Math.cos(a)).multiplyScalar(rand(3, 8)); e.life = rand(0.15, 0.4); e.size = rand(0.04, 0.09) * s; });
        fire.stream(24, dt, (e) => { e.pos.copy(pos); randDir(e.vel).multiplyScalar(0.6); e.life = rand(0.25, 0.45); e.size = rand(0.3, 0.6) * s; });
        driveLight(ctx, pos, p.color, 22 * p.intensity);
      }
      // hits: on arrival, then every half orbit
      const due = t < flight ? 0 : 1 + Math.floor((Math.min(t, flight + orbitT) - flight) / 0.3);
      if (hits < due) { (hits % 2 ? pop2 : pop).fire(to, 0.5 * s); hits = due; }
      pop.update(dt); pop2.update(dt);
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

const CHAKRA_COLORS = ['#ff3b30', '#ff8a1f', '#ffd60a', '#34c759', '#32ade6', '#5e5ce6', '#bf5af2'];

/** Kundalini: twin serpents of fire coil up the spine through seven centres, then burst from the crown as a ring of flame. */
function createKundalini(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const coils = [new Ribbon(80), new Ribbon(80)], glows = [new Ribbon(80), new Ribbon(80)];
  const lotus = CHAKRA_COLORS.map(() => makeOrb(1));
  const crown = makeOrb(1), wall = makeWall(4, 1.6, 1.2), ring = groundRing(), ring2 = groundRing(), pop = new Pop(ctx);
  const fire = flame(ctx, 1200), sparks = new Particles({ capacity: 500, shape: 'streak', stretch: 0.3, drag: 1.5, gravity: V(0, 3, 0) });
  root.add(ring, ring2, wall, ...glows.map((r) => r.mesh), ...coils.map((r) => r.mesh), fire.mesh, sparks.mesh, ...lotus, crown, pop.group);
  for (const r of [...coils, ...glows]) r.u.uTaper.value = 0.5;
  let p: FxParams; let t = 99; let fired = false; const line: THREE.Vector3[] = Array.from({ length: 60 }, () => V());
  return {
    object: root,
    trigger() { t = 0; fired = false; pop.reset(); },
    set(np) {
      p = np; for (const m of [crown.material, wall.material, ring.material, ring2.material, ...coils.map((r) => r.material), ...glows.map((r) => r.material)]) applyParams(m, p);
      glows.forEach((g) => { g.u.uStyle.value = 1; });
      lotus.forEach((l, i) => { applyParams(l.material, { ...p, color: p.style === 'ink' ? p.color : CHAKRA_COLORS[i], color2: '#ffffff' }); });
      pop.set(p); styleParts(fire, p, 1.5); styleParts(sparks, p, 2.2);
      if (p.style !== 'ink') fire.setColors(p.color2, p.color, 1.5 * p.intensity);
    },
    update(dt) {
      const { dist, power, flight } = spellArgs(p), s = p.scale;
      const R = Math.max(3, dist), top = 2.0, k = clamp01(t / flight), after = t - flight;
      const rise = ease.inOut(k), out = after > 0 ? clamp01(1 - after / 0.5) : 1;
      for (let c = 0; c < 2; c++) {
        for (let i = 0; i < line.length; i++) {
          const u = (i / (line.length - 1)) * rise;                 // 0 base .. rise head
          const a = u * Math.PI * 7 + c * Math.PI + t * 2.5, r = 0.55 - 0.3 * u;
          line[i].set(Math.cos(a) * r, 0.15 + u * top, Math.sin(a) * r);
        }
        const rev = [...line].reverse();
        coils[c].setPoints(rev); glows[c].setPoints(rev);
        coils[c].u.uWidth.value = 0.3 * s; glows[c].u.uWidth.value = 0.9 * s;
        coils[c].u.uOpacity.value = out; glows[c].u.uOpacity.value = p.style === 'ink' ? 0 : out * 0.5;
      }
      lotus.forEach((l, i) => {
        const y = 0.75 + (i / 6) * 1.05, lit = clamp01((rise * top + 0.15 - y) / 0.15);
        l.position.set(0, y, 0.12); setOrb(l, (0.38 + 0.25 * Math.sin(lit * Math.PI)) * s, lit * out);
      });
      const head = line[line.length - 1];
      if (after < 0) {
        fire.stream(120, dt, (e) => { e.pos.copy(line[Math.floor(rand(line.length))]); e.vel.set(rand(-0.3, 0.3), rand(0.4, 1.2), rand(-0.3, 0.3)); e.life = rand(0.3, 0.6); e.size = rand(0.3, 0.6) * s; });
        sparks.stream(80, dt, (e) => { e.pos.copy(head); randDir(e.vel).multiplyScalar(2); e.life = rand(0.2, 0.5); e.size = rand(0.03, 0.07) * s; });
        driveLight(ctx, head, p.color, 14 * p.intensity);
      }
      crown.position.set(0, 2.25, 0); setOrb(crown, s * (after < 0 ? 0.3 + 1.4 * k * k : 2 + 5 * ease.out3(clamp01(after / 0.2))), after < 0 ? k : Math.max(0, 1 - after / 0.6));
      if (!fired && after >= 0) { fired = true; pop.fire(V(0, 1.2, 0), (1.2 + 0.6 * power) * s); }
      // ring of flame running out along the ground
      const o = clamp01(after / 0.75), rr = R * ease.out3(o);
      wall.scale.set(rr, (2.2 + 1.5 * power) * s * (1 - o * 0.5), rr); wall.material.uniforms.uOpacity.value = after > 0 && o < 1 ? (1 - o * o) * 0.5 : 0; wall.visible = after > 0 && o < 1;
      setRing(ring, R * 2.3, 0.04 + 0.86 * ease.out3(o), 0.1, after > 0 && o < 1 ? 1 - o : 0);
      const o2 = clamp01((after - 0.12) / 0.8); setRing(ring2, R * 2.6, 0.04 + 0.9 * ease.out3(o2), 0.04, o2 > 0 && o2 < 1 ? (1 - o2) * 0.8 : 0);
      if (after > 0 && o < 1) {
        fire.stream(700, dt, (e) => { const a = rand(Math.PI * 2); e.pos.set(Math.cos(a) * rr, rand(0.1, 0.8), Math.sin(a) * rr); e.vel.set(Math.cos(a) * 2, rand(1, 3), Math.sin(a) * 2); e.life = rand(0.4, 0.9); e.size = rand(0.9, 1.8) * s; });
        driveLight(ctx, V(0, 1.5, 0), p.color, 80 * p.intensity * (1 - o));
      }
      pop.update(dt);
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

/** Brahmastra: a yantra is drawn at the target and a second sun falls onto it; dome of fire, pillar, rings. */
function createBrahmastra(ctx: FxContext): Effect {
  const root = new THREE.Group(), at = new THREE.Group(); root.add(at);
  const yantra = makeSigilDisc(ctx.assets.sigil.vedic);
  const sun = makeOrb(1), corona = makeOrb(1), tail = new Ribbon(40), glow = new Ribbon(40);
  const domeMat = shellMaterial(); const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), domeMat); dome.renderOrder = 4;
  const pillar = makeWall(3, 1.8, 0.5), flash = makeOrb(1), r1 = groundRing(), r2 = groundRing(), r3 = groundRing(), pop = new Pop(ctx);
  const fire = flame(ctx, 1400), embers = new Particles({ capacity: 800, shape: 'streak', stretch: 0.3, drag: 0.8, gravity: V(0, -3, 0) });
  const bija = new Particles({ capacity: 160, shape: 'glyph', map: ctx.assets.glyphs.vedic, grid: 4, drag: 0.4, size0: 1, size1: 1.2, fade: 0.5 });
  at.add(yantra, r1, r2, r3, pillar, dome, glow.mesh, tail.mesh, fire.mesh, embers.mesh, bija.mesh, corona, sun, flash, pop.group);
  let p: FxParams; let t = 99; let fired = false; const pos = V(), from = V(), to = V(0, 1, 0);
  return {
    object: root,
    trigger() { t = 0; fired = false; pop.reset(); from.set(-7, 26, -9); tail.reset(from); glow.reset(from); },
    set(np) {
      p = np; for (const m of [yantra.material, sun.material, corona.material, tail.material, glow.material, domeMat, pillar.material, flash.material, r1.material, r2.material, r3.material]) applyParams(m, p);
      glow.u.uStyle.value = 1; sun.material.uniforms.uSpin.value = 1.5;
      pop.set(p); styleParts(fire, p, 1.5); styleParts(embers, p, 2.4); styleParts(bija, p, 1.8);
      if (p.style !== 'ink') { fire.setColors(p.color2, p.color, 1.5 * p.intensity); bija.setColors(p.color2, p.color, 1.8 * p.intensity); }
    },
    update(dt) {
      const { dist, power, flight } = spellArgs(p), s = p.scale * (1 + 0.65 * power);
      at.position.set(0, 0, dist);
      const R = 4.2 * s, after = t - flight, k = clamp01(t / flight);
      const out = 1 - clamp01((after - 1.2) / 0.8);
      setSigil(yantra, R * 2.0, ease.inOut(clamp01(t / (flight * 0.6))), out, [0, t * 0.3, -t * 0.5], after > 0 && after < 0.8 ? after / 0.7 : -1);
      // the sun appears high up, hangs, then drops
      const drop = ease.inOut(clamp01((k - 0.35) / 0.65)); const fall = drop * drop;
      pos.lerpVectors(from, to, fall);
      const live = after < 0, born = ease.out3(clamp01(t / 0.3));
      sun.position.copy(pos); corona.position.copy(pos);
      setOrb(sun, s * 4.2 * born, live ? 1 : 0); setOrb(corona, s * 9 * born * (0.9 + 0.1 * Math.sin(t * 20)), live ? 0.5 : 0);
      tail.u.uWidth.value = 2.2 * s; glow.u.uWidth.value = 5 * s;
      tail.u.uOpacity.value = live ? clamp01(fall * 4) : Math.max(0, tail.u.uOpacity.value - dt * 3); glow.u.uOpacity.value = p.style === 'ink' ? 0 : tail.u.uOpacity.value * 0.4;
      tail.push(pos); glow.push(pos);
      if (live) {
        fire.stream(160, dt, (e) => { randDir(e.pos).multiplyScalar(1.2 * s).add(pos); randDir(e.vel).multiplyScalar(1); e.life = rand(0.4, 0.8); e.size = rand(1, 2.2) * s; });
        bija.stream(10, dt, (e) => { const a = rand(Math.PI * 2), r = rand(0.3, 1) * R; e.pos.set(Math.cos(a) * r, 0.2, Math.sin(a) * r); e.vel.set(0, rand(0.6, 1.4), 0); e.life = rand(1, 1.8); e.size = rand(0.3, 0.5) * s; });
        driveLight(ctx, V(pos.x, pos.y, pos.z + dist), p.color, 50 * p.intensity);
      }
      if (!fired && after >= 0) {
        fired = true; pop.fire(to, 1.8 * s);
        embers.burst(500, (e) => { e.pos.copy(to); randDir(e.vel).multiplyScalar(rand(4, 22) * s); e.vel.y = Math.abs(e.vel.y) + 2; e.life = rand(0.6, 1.6); e.size = rand(0.05, 0.14) * s; });
        fire.burst(140, (e) => { const a = rand(Math.PI * 2), r = rand(0, 1) * R; e.pos.set(Math.cos(a) * r, rand(0.2, 2), Math.sin(a) * r); e.vel.set(Math.cos(a) * 3, rand(2, 7), Math.sin(a) * 3); e.life = rand(0.6, 1.2); e.size = rand(1, 2) * s; });
      }
      const d = clamp01(after / 0.9);
      dome.scale.setScalar(Math.max(1e-3, R * (0.2 + 0.95 * ease.out5(d)))); domeMat.uniforms.uFill.value = 1; domeMat.uniforms.uCrack.value = d;
      domeMat.uniforms.uOpacity.value = after > 0 && d < 1 ? (1 - d * d) * 0.7 : 0; dome.visible = after > 0 && d < 1;
      const surge = after > 0 ? Math.max(0, 1 - after / 1.1) : 0;
      pillar.scale.set(R * 0.35, 30, R * 0.35); pillar.material.uniforms.uOpacity.value = surge; pillar.visible = surge > 0.01;
      flash.position.copy(to); setOrb(flash, R * (1.2 + 1.6 * ease.out3(clamp01(after / 0.2))), after > 0 ? Math.max(0, 1 - after / 0.45) : 0);
      const o1 = clamp01(after / 0.7), o2 = clamp01((after - 0.12) / 0.9), o3 = clamp01((after - 0.3) / 1.1);
      setRing(r1, R * 3.6, 0.05 + 0.9 * ease.out5(o1), 0.12, after > 0 && o1 < 1 ? 1 - o1 : 0);
      setRing(r2, R * 4.6, 0.05 + 0.9 * ease.out3(o2), 0.05, o2 > 0 && o2 < 1 ? (1 - o2) * 0.8 : 0);
      setRing(r3, R * 5.6, 0.05 + 0.9 * ease.out3(o3), 0.03, o3 > 0 && o3 < 1 ? (1 - o3) * 0.6 : 0);
      if (surge > 0) driveLight(ctx, V(0, 3, dist), p.color, 160 * p.intensity * surge);
      pop.update(dt);
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

const FIRE = { radiant: ['#ff6a1f', '#ffd35a'] as [string, string], glintstone: ['#ff8a3a', '#fff0c8'] as [string, string] };
export const spellAgni = spellDef({
  id: 'spell-agni', name: 'Vedic I · Fire Arrow', period: 1.8, pal: FIRE, dist: 12, flight: 0.4, create: createAgni,
  blurb: 'Orb head, two ribbons, flipbook-flame wake and sparks; charge scales the head and adds a fireball on impact.',
  ref: 'ER Flame Sling / Catch Flame (orange core, smoke-edged fire trail); Genshin Yanfei / Klee normals (flat saturated fireball, star sparks).',
});
export const spellVajra = spellDef({
  id: 'spell-vajra', name: 'Vedic II · Thunderbolt', period: 1.8, pal: { radiant: ['#ffc21f', '#fffbe0'], glintstone: ['#ffb02e', '#ff5a2a'] }, dist: 12, flight: 0.2, create: createVajra,
  blurb: 'Hand flare, then a triple-strike jagged bolt to the target with forks; charged adds up to four bolts to ground.',
  ref: "ER Lightning Spear / Fortissax's Lightning Spear (thick red-gold bolt, white core, heavy bloom); Genshin Raiden skill (violet slash with a flat white core).",
});
export const spellChakra = spellDef({
  id: 'spell-chakra', name: 'Vedic III · Discus of Good Sight', period: 3.2, pal: FIRE, dist: 10, flight: 0.5, create: createChakra,
  blurb: 'Shader-drawn wheel (108 saw teeth, eight spokes, lotus ring) that curves out, orbits the target by charge and returns; rim sparks, ribbon trail.',
  ref: 'ER Discus of Light / Triple Rings of Light (thin gold ring that returns); Genshin Xiangling Pyronado (thick flaming wheel orbiting).',
});
export const spellKundalini = spellDef({
  id: 'spell-kundalini', name: 'Vedic IV · Serpent Fire', period: 3.4, pal: FIRE, dist: 7, flight: 1.0, create: createKundalini,
  blurb: 'Two helical ribbons climbing the spine, seven coloured centres lighting in order, crown flare, then an expanding wall and ring of flame.',
  ref: 'ER Burn, O Flame! / Flame of the Fell God (pillars and ring of fire around the caster); Genshin Bennett / Dehya bursts (ground ring, upward fire).',
});
export const spellBrahmastra = spellDef({
  id: 'spell-brahmastra', name: 'Vedic V · Brahmastra', period: 5.2, pal: FIRE, dist: 12, flight: 1.6, create: createBrahmastra,
  blurb: 'Sri-Yantra seal, a sun billboard with corona and ribbon tail that hangs then drops, hemisphere blast dome, pillar and three shock rings.',
  ref: "ER Placidusax's Ruin / Flame of the Fell God / Meteorite (huge bright body, long fall, screen-filling blast); Genshin Zhongli Planet Befall (meteor onto a seal).",
});
