import * as THREE from 'three';
import type { Tradition } from '../core/assets';
import { fxMaterial, UV_VERT } from '../core/glsl';
import { Particles, rand } from '../core/particles';
import { disposeTree, type Effect, type EffectDef, type FxContext, type FxParams } from '../core/types';
import { applyParams, clamp01, driveLight, ease, fxUniforms, makeWall, V } from './util';

const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColor, uColor2, uRot; uniform float uIntensity, uStyle, uOpacity, uReveal, uPulse;
varying vec2 vUv;
void main(){
  vec2 p = vUv - 0.5; float d = length(p) * 2.0; float ang = atan(p.y, p.x) / TAU + 0.5;
  vec2 q0 = rot(uRot.x) * p + 0.5, q1 = rot(uRot.y) * p + 0.5, q2 = rot(uRot.z) * p + 0.5;
  vec3 line = vec3(texture2D(uMap, q0).r, texture2D(uMap, q1).g, texture2D(uMap, q2).b);
  vec3 soft = vec3(texture2D(uMap, q0, 3.5).r, texture2D(uMap, q1, 3.5).g, texture2D(uMap, q2, 3.5).b);
  // draw-on: the outer band sweeps round first, then the middle, then the core
  vec3 rev = clamp((uReveal * 3.4 - vec3(0.0, 0.8, 1.6)) - vec3(fract(ang + 0.25), fract(1.0 - ang), d * 1.5), 0.0, 1.0);
  rev = smoothstep(0.0, 0.25, rev);
  line *= rev; soft *= rev;
  float wave = exp(-pow((d - uPulse) * 7.0, 2.0));          // activation ring running outward
  float l = max(line.r, max(line.g, line.b));
  float g = max(soft.r, max(soft.g, soft.b));
  vec3 tint = (uColor * (line.r + soft.r * 2.0) + mix(uColor, uColor2, 0.5) * (line.g + soft.g * 2.0) + uColor2 * (line.b + soft.b * 2.0)) / max(l + g * 2.0, 1e-3);
  vec3 c; float a; float body = uBody;
  if (uStyle < 0.5) {
    // radiant: solid saturated strokes with a white centre line and a wide soft halo
    a = max(smoothstep(0.25, 0.55, l), g * 0.9);
    c = tint * uIntensity * (1.2 + wave * 2.0);
    c = mix(c, vec3(1.8), smoothstep(0.75, 0.95, l) * 0.8);
    a = max(a, wave * 0.35 * step(d, 0.98));
  } else if (uStyle < 1.5) {
    // glintstone: light written on the ground, glittering along the strokes
    float glit = pow(nz(vUv * 9.0 + uTime * 0.02).g, 7.0) * 9.0 * (0.5 + 0.5 * sin(uTime * 5.0 + nz(vUv * 5.0).r * 30.0));
    a = sat(l + g * 0.8);
    c = tint * uIntensity * (1.3 + wave * 1.5) + vec3(1.6) * l * (glit + wave + smoothstep(0.7, 1.0, l) * 0.5);
    body *= 0.6;
  } else {
    // ink: black brush strokes, vermilion core seal, faint wash under it
    float brush = smoothstep(0.1, 0.45, nz(vUv * 3.0).b + 0.35);
    a = max(smoothstep(0.3, 0.6, l) * brush, g * 0.5);
    c = mix(uColor * 0.12, uColor2 * uIntensity, sat(line.b * 1.5) * 0.9);
    c = mix(mix(uColor2, vec3(1.0), 0.5), c, smoothstep(0.2, 0.5, l));
    body = 1.0;
  }
  gl_FragColor = fx(c, a * uOpacity, body);
}`;

const SPEEDS: Record<Tradition, [number, number, number]> = {
  kabbalah: [0.12, -0.2, 0.0],   // letter ring turns; the Tree of Life stays upright
  vedic: [0.0, 0.16, -0.3],      // square bhupura is fixed; lotus and triangles counter-rotate
  daoist: [-0.1, 0.18, 0.7],     // bagua drifts, taiji spins
};

/** Ground sigil for one tradition: three independently rotating layers baked into the RGB channels of one texture. */
export function createSigil(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), fxMaterial({
    vertexShader: UV_VERT, fragmentShader: FRAG,
    uniforms: fxUniforms({ uMap: { value: null }, uRot: { value: new THREE.Vector3() }, uReveal: { value: 0 }, uPulse: { value: -1 } }),
  }));
  disc.rotation.x = -Math.PI / 2; disc.position.y = 0.04; disc.renderOrder = 2;
  const pillar = makeWall(2, 0.35, 1.6);
  const glyphs = new Particles({ capacity: 120, shape: 'glyph', grid: 4, drag: 0.4, turbulence: 0.12, size0: 1, size1: 1.1, fade: 0.55 });
  const motes = new Particles({ capacity: 400, shape: 'star', drag: 0.6, turbulence: 0.25, turbFreq: 2, spin: 2, size1: 0.2 });
  root.add(disc, pillar, glyphs.mesh, motes.mesh);
  let p: FxParams; let t = 0; let trad: Tradition = 'kabbalah';
  const rotv = new THREE.Vector3();
  return {
    object: root,
    trigger() { t = 0; },
    set(np) {
      p = np; trad = (np.tradition as Tradition) ?? 'kabbalah';
      for (const m of [disc.material, pillar.material]) applyParams(m, p);
      const tex = ctx.assets.sigil[trad];
      tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
      disc.material.uniforms.uMap.value = tex;
      glyphs.u.uMap.value = ctx.assets.glyphs[trad];
      const ink = p.style === 'ink';
      glyphs.setColors(ink ? '#121212' : p.color2, ink ? '#121212' : p.color, ink ? 1 : 2 * p.intensity);
      glyphs.u.uPBody.value = motes.u.uPBody.value = ink ? 1 : -1;
      motes.setShape(p.style === 'radiant' ? 'star' : p.style === 'glintstone' ? 'dot' : 'dot');
      motes.setColors(ink ? '#222' : '#ffffff', ink ? '#222' : p.color, 2 * p.intensity);
    },
    update(dt) {
      const s = p.scale, R = 8 * s;
      const life = 6.0;
      const rev = ease.inOut(clamp01(t / 1.4));
      const out = 1 - clamp01((t - (life - 0.7)) / 0.7);
      const act = clamp01((t - 3.2) / 0.9);
      const sp = SPEEDS[trad];
      rotv.set(sp[0], sp[1], sp[2]).multiplyScalar(t * (1 + 2 * (act > 0 && act < 1 ? Math.sin(act * Math.PI) : 0)));
      disc.scale.setScalar(R);
      const u = disc.material.uniforms;
      (u.uRot.value as THREE.Vector3).copy(rotv);
      u.uReveal.value = rev; u.uOpacity.value = out;
      u.uPulse.value = act > 0 && act < 1 ? act * 1.1 : -1;
      const surge = act > 0 ? Math.exp(-(t - 3.2) * 1.2) : 0;
      pillar.scale.set(R * 0.36, (1.2 + 5 * surge) * s, R * 0.36);
      pillar.material.uniforms.uOpacity.value = out * rev * (0.18 + 0.5 * surge);
      if (rev > 0.6 && out > 0.5) {
        glyphs.stream(5 + 30 * surge, dt, (e) => {
          const a = rand(Math.PI * 2), r = rand(0.15, 0.46) * R;
          e.pos.set(Math.cos(a) * r, 0.1, Math.sin(a) * r); e.vel.set(0, rand(0.5, 1.2) + 2 * surge, 0);
          e.life = rand(1.6, 2.6); e.size = rand(0.25, 0.42) * s;
        });
        motes.stream(40 + 200 * surge, dt, (e) => {
          const a = rand(Math.PI * 2), r = Math.sqrt(rand(1)) * 0.47 * R;
          e.pos.set(Math.cos(a) * r, 0.05, Math.sin(a) * r); e.vel.set(0, rand(0.4, 1.6) + 3 * surge, 0);
          e.life = rand(0.8, 1.8); e.size = rand(0.06, 0.16) * s;
        });
      }
      driveLight(ctx, V(0, 1.2, 0), p.color, (10 + 40 * surge) * p.intensity * rev * out);
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

const base = {
  category: 'Sigils', period: 6.4,
  camera: { pos: [0, 7.5, 9.5] as [number, number, number], target: [0, 0.4, 0] as [number, number, number] },
  extra: [{ key: 'tradition', label: 'Tradition', type: 'select' as const, options: ['kabbalah', 'vedic', 'daoist'] }],
  create: createSigil,
};

export const sigilKabbalah: EffectDef = {
  ...base, id: 'sigil-kabbalah', name: 'Sigil · Kabbalah',
  blurb: 'Hebrew letter ring, hexagram and Tree of Life (ten sefirot, 22 paths). Three layers in RGB rotate separately; draw-on reveal, activation surge.',
  ref: 'ER Golden Land / Erdtree incantation seals (gold filigree on the ground, sparks rising); Genshin Geo constructs and burst circles.',
  defaults: { style: 'glintstone', color: '#ffc840', color2: '#fff6d0', scale: 1, intensity: 1, tradition: 'kabbalah' },
  palettes: { radiant: ['#3aa0ff', '#fff0a0'], glintstone: ['#ffc840', '#fff6d0'], ink: ['#14141a', '#c8321e'] },
};
export const sigilVedic: EffectDef = {
  ...base, id: 'sigil-vedic', name: 'Sigil · Vedic / Yogic',
  blurb: 'Bhupura gate square, Devanagari bija ring, two lotus rings and interlocked Sri-Yantra-style triangles.',
  ref: 'Genshin Dendro / Sumeru skill circles (Nahida: bright green-white geometry with leaf motifs); ER golden seals for line weight.',
  defaults: { style: 'radiant', color: '#ff6a1f', color2: '#ff3fa0', scale: 1, intensity: 1, tradition: 'vedic' },
  palettes: { radiant: ['#ff6a1f', '#ff3fa0'], glintstone: ['#ffb347', '#ffe9c0'], ink: ['#14141a', '#c8321e'] },
};
export const sigilDaoist: EffectDef = {
  ...base, id: 'sigil-daoist', name: 'Sigil · Daoist / Neidan',
  blurb: 'Bagua trigrams, twelve earthly branches, five-phase (wuxing) star and a spinning taiji core.',
  ref: 'Genshin Liyue characters (Zhongli, Xiao, Chongyun talisman circles: jade/gold on stone); ER Terra Magica for the lit-floor read.',
  defaults: { style: 'radiant', color: '#19c9a0', color2: '#eaffd8', scale: 1, intensity: 1, tradition: 'daoist' },
  palettes: { radiant: ['#19c9a0', '#eaffd8'], glintstone: ['#58d8ff', '#e0fbff'], ink: ['#14141a', '#c8321e'] },
};
