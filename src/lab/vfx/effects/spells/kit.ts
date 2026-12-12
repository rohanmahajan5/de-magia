import * as THREE from 'three';
import { BILLBOARD_VERT, fxMaterial, QUAD, UV_VERT } from '../../core/glsl';
import { Particles, rand, randDir, type ParticleShape } from '../../core/particles';
import { Ribbon } from '../../core/trail';
import type { EffectDef, FxContext, FxParams } from '../../core/types';
import { applyParams, clamp01, driveLight, ease, fxUniforms, makeBurst, makeOrb, makeRing, V } from '../util';

/**
 * Spell effects share one convention so a game can aim them:
 *   the effect's origin is the caster's feet, +Z points at the target;
 *   `dist`   metres to the target (ground point or enemy feet),
 *   `power`  0..1 charge (0 = tap),
 *   `flight` seconds from trigger to the hit (the roster supplies it, so damage and visuals agree).
 */
export interface SpellArgs { dist: number; power: number; flight: number }
export const spellArgs = (p: FxParams): SpellArgs => ({
  dist: Number(p.dist ?? 10), power: clamp01(Number(p.power ?? 0)), flight: Math.max(0.05, Number(p.flight ?? 0.6)),
});
/** Where a spell leaves the caster: right hand at the end of the cast clip. */
export const HAND = V(0.22, 1.38, 0.6);
export const CHEST = 1.15;

export const SPELL_EXTRA: EffectDef['extra'] = [
  { key: 'dist', label: 'Distance', type: 'range', min: 3, max: 36, step: 0.5 },
  { key: 'power', label: 'Charge', type: 'range', min: 0, max: 1, step: 0.05 },
  { key: 'flight', label: 'Time to hit', type: 'range', min: 0.1, max: 2.5, step: 0.05 },
];
/** Side-on gallery camera for effects that travel along +Z. */
export const SPELL_CAM: EffectDef['camera'] = { pos: [13, 5, 3], target: [0, 1.8, 6] };

export type OrbMesh = ReturnType<typeof makeOrb>;
export const setOrb = (o: OrbMesh, scale: number, opacity: number): void => {
  o.material.uniforms.uScale.value = scale; o.material.uniforms.uOpacity.value = opacity; o.visible = opacity > 0.001;
};
export const setRing = (r: ReturnType<typeof makeRing>, size: number, radius: number, width: number, opacity: number): void => {
  r.scale.setScalar(size); r.material.uniforms.uRadius.value = radius; r.material.uniforms.uWidth.value = width;
  r.material.uniforms.uOpacity.value = opacity; r.visible = opacity > 0.001;
};
export const groundRing = (): ReturnType<typeof makeRing> => { const r = makeRing(1); r.rotation.x = -Math.PI / 2; r.position.y = 0.05; return r; };

/** Colour particles for the current style (ink particles are dark and alpha-blended). */
export function styleParts(parts: Particles, p: FxParams, intensity = 2, shape?: Partial<Record<FxParams['style'], ParticleShape>>): void {
  const ink = p.style === 'ink';
  parts.setColors(ink ? '#141414' : '#ffffff', ink ? '#141414' : p.color, ink ? 1 : intensity * p.intensity);
  parts.u.uPBody.value = ink ? 1 : -1;
  const s = shape?.[p.style]; if (s) parts.setShape(s);
}

/** One-shot impact: flash, flipbook fireball, ground ring and sparks, placed anywhere and re-fired at will. */
export class Pop {
  readonly group = new THREE.Group();
  private flash = makeOrb(1);
  private burst: ReturnType<typeof makeBurst>;
  private ring = groundRing();
  private sparks = new Particles({ capacity: 260, shape: 'streak', stretch: 0.3, drag: 3, gravity: V(0, -6, 0), fade: 0.5 });
  private debris = new Particles({ capacity: 160, drag: 1.6, gravity: V(0, -6, 0), spin: 6, size1: 0.5, fade: 0.7 });
  private t = 99; private s = 1; private at = V(); private p!: FxParams;
  constructor(private ctx: FxContext) {
    this.burst = makeBurst(ctx.assets.burst, 1);
    this.group.add(this.burst, this.ring, this.sparks.mesh, this.debris.mesh, this.flash);
    this.reset();
  }
  set(p: FxParams): void {
    this.p = p;
    for (const m of [this.flash.material, this.burst.material, this.ring.material]) applyParams(m, p);
    styleParts(this.sparks, p, 2.2);
    styleParts(this.debris, p, 1.5, { radiant: 'petal', glintstone: 'shard', ink: 'dot' });
    if (p.style !== 'ink') this.debris.setColors(p.color2, p.color, 1.5 * p.intensity);
  }
  reset(): void { this.t = 99; this.flash.visible = this.burst.visible = this.ring.visible = false; }
  fire(at: THREE.Vector3, scale: number): void {
    this.t = 0; this.s = scale; this.at.copy(at);
    this.flash.position.copy(at); this.burst.position.copy(at); this.ring.position.set(at.x, 0.05, at.z);
    this.sparks.burst(Math.round(50 + 40 * scale), (e) => { e.pos.copy(at); randDir(e.vel).multiplyScalar(rand(3, 13) * scale); e.vel.y = Math.abs(e.vel.y) * 0.9; e.life = rand(0.25, 0.7); e.size = rand(0.04, 0.1) * scale; });
    this.debris.burst(Math.round(20 + 20 * scale), (e) => { e.pos.copy(at); randDir(e.vel).multiplyScalar(rand(1.5, 6) * scale); e.vel.y = Math.abs(e.vel.y) + 2; e.life = rand(0.6, 1.2); e.size = rand(0.1, 0.26) * scale; });
  }
  update(dt: number): void {
    const { t, s } = this;
    if (t > 1.2) { if (this.flash.visible) this.reset(); return; }
    const k = clamp01(t / 0.7), r = clamp01(t / 0.55);
    setOrb(this.flash, s * (1.2 + 3.4 * ease.out3(clamp01(t / 0.16))), t < 0.3 ? 1 - clamp01((t - 0.06) / 0.24) : 0);
    this.burst.material.uniforms.uScale.value = s * (2.4 + 2 * ease.out3(k));
    this.burst.material.uniforms.uFrame.value = k * 63; this.burst.visible = k < 1;
    setRing(this.ring, 7 * s, 0.06 + 0.85 * ease.out5(r), 0.12 * (1 - r) + 0.03, r < 1 ? 1 - r * r : 0);
    if (t < 0.4) driveLight(this.ctx, this.at, this.p.color, 60 * this.p.intensity * s * (1 - t / 0.4));
    this.t += dt;
  }
}

/** Midpoint-displaced polyline from a to b. */
export function jag(a: THREE.Vector3, b: THREE.Vector3, jitter: number, depth: number): THREE.Vector3[] {
  let pts = [a.clone(), b.clone()];
  for (let d = 0; d < depth; d++) {
    const next: THREE.Vector3[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const m = pts[i].clone().lerp(pts[i + 1], rand(0.35, 0.65));
      m.x += rand(-jitter, jitter); m.y += rand(-jitter, jitter); m.z += rand(-jitter, jitter);
      next.push(pts[i], m);
    }
    next.push(pts[pts.length - 1]);
    pts = next; jitter *= 0.52;
  }
  return pts;
}

/** A lightning bolt between two points: hot core ribbon, wide glow ribbon and forks, re-jagged on each strike. */
export class Bolt {
  readonly group = new THREE.Group();
  private main = new Ribbon(72); private glow = new Ribbon(72);
  private forks = [new Ribbon(24), new Ribbon(24), new Ribbon(24)];
  private t = 99; private strikes = 0; private a = V(); private b = V(); private w = 1; private p!: FxParams;
  constructor() {
    for (const r of [this.glow, this.main, ...this.forks]) { r.u.uTaper.value = 0; this.group.add(r.mesh); }
    this.group.visible = false;
  }
  set(p: FxParams): void {
    this.p = p;
    for (const r of [this.main, this.glow, ...this.forks]) applyParams(r.material, p);
    this.glow.u.uStyle.value = 1;
  }
  reset(): void { this.t = 99; this.group.visible = false; }
  get active(): boolean { return this.t < 0.6; }
  fire(a: THREE.Vector3, b: THREE.Vector3, width = 1): void { this.a.copy(a); this.b.copy(b); this.w = width; this.t = 0; this.strikes = 0; this.group.visible = true; }
  private strike(): void {
    const len = this.a.distanceTo(this.b), w = this.w;
    const line = jag(this.a, this.b, len * 0.07, 6);
    this.main.setPoints(line); this.glow.setPoints(line);
    for (const f of this.forks) {
      const i = Math.floor(rand(8, line.length - 10));
      const end = line[i].clone().add(randDir(V()).multiplyScalar(rand(0.1, 0.22) * len));
      f.setPoints(jag(line[i], end, len * 0.03, 4));
    }
    const st = this.p.style;
    this.main.u.uWidth.value = (st === 'radiant' ? 0.5 : st === 'ink' ? 0.45 : 0.32) * w;
    this.glow.u.uWidth.value = 2.4 * w;
    this.forks.forEach((f) => { f.u.uWidth.value = this.main.u.uWidth.value * 0.5; });
  }
  /** Returns the current brightness 0..1. */
  update(dt: number): number {
    const t = this.t;
    if (t > 0.6) { this.group.visible = false; return 0; }
    if ((this.strikes === 0) || (this.strikes === 1 && t > 0.08) || (this.strikes === 2 && t > 0.18)) { this.strikes++; this.strike(); }
    const since = t - [0, 0, 0.08, 0.18][this.strikes];
    const vis = Math.exp(-since * (this.strikes === 3 ? 7 : 3)) * (t < 0.55 ? 1 : 0);
    this.main.u.uOpacity.value = vis; this.glow.u.uOpacity.value = this.p.style === 'ink' ? 0 : vis * 0.4;
    this.forks.forEach((f) => { f.u.uOpacity.value = vis * 0.8; });
    this.t += dt;
    return vis;
  }
}

const SIGIL_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColor, uColor2, uRot; uniform float uIntensity, uStyle, uOpacity, uReveal, uPulse;
varying vec2 vUv;
void main(){
  vec2 p = vUv - 0.5; float d = length(p) * 2.0; float ang = atan(p.y, p.x) / TAU + 0.5;
  vec2 q0 = rot(uRot.x) * p + 0.5, q1 = rot(uRot.y) * p + 0.5, q2 = rot(uRot.z) * p + 0.5;
  vec3 line = vec3(texture2D(uMap, q0).r, texture2D(uMap, q1).g, texture2D(uMap, q2).b);
  vec3 soft = vec3(texture2D(uMap, q0, 3.5).r, texture2D(uMap, q1, 3.5).g, texture2D(uMap, q2, 3.5).b);
  vec3 rev = smoothstep(0.0, 0.25, clamp((uReveal * 3.4 - vec3(0.0, 0.8, 1.6)) - vec3(fract(ang + 0.25), fract(1.0 - ang), d * 1.5), 0.0, 1.0));
  line *= rev; soft *= rev;
  float wave = exp(-pow((d - uPulse) * 7.0, 2.0));
  float l = max(line.r, max(line.g, line.b)), g = max(soft.r, max(soft.g, soft.b));
  vec3 tint = (uColor * (line.r + soft.r * 2.0) + mix(uColor, uColor2, 0.5) * (line.g + soft.g * 2.0) + uColor2 * (line.b + soft.b * 2.0)) / max(l + g * 2.0, 1e-3);
  vec3 c; float a; float body = uBody;
  if (uStyle < 0.5) {
    a = max(smoothstep(0.25, 0.55, l), g * 0.9);
    c = tint * uIntensity * (1.2 + wave * 2.0); c = mix(c, vec3(1.8), smoothstep(0.75, 0.95, l) * 0.8);
    a = max(a, wave * 0.35 * step(d, 0.98));
  } else if (uStyle < 1.5) {
    float glit = pow(nz(vUv * 9.0 + uTime * 0.02).g, 7.0) * 9.0 * (0.5 + 0.5 * sin(uTime * 5.0 + nz(vUv * 5.0).r * 30.0));
    a = sat(l + g * 0.8);
    c = tint * uIntensity * (1.3 + wave * 1.5) + vec3(1.6) * l * (glit + wave + smoothstep(0.7, 1.0, l) * 0.5); body *= 0.6;
  } else {
    float brush = smoothstep(0.1, 0.45, nz(vUv * 3.0).b + 0.35);
    a = max(smoothstep(0.3, 0.6, l) * brush, g * 0.5);
    c = mix(uColor * 0.12, uColor2 * uIntensity, sat(line.b * 1.5) * 0.9); c = mix(mix(uColor2, vec3(1.0), 0.5), c, smoothstep(0.2, 0.5, l)); body = 1.0;
  }
  gl_FragColor = fx(c, a * uOpacity, body);
}`;

export type SigilDisc = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
/** Ground seal using one of the tradition sigil textures (three layers in RGB, each with its own rotation). */
export function makeSigilDisc(tex: THREE.Texture): SigilDisc {
  tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), fxMaterial({
    vertexShader: UV_VERT, fragmentShader: SIGIL_FRAG,
    uniforms: fxUniforms({ uMap: { value: tex }, uRot: { value: new THREE.Vector3() }, uReveal: { value: 0 }, uPulse: { value: -1 } }),
  }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.045; m.renderOrder = 2;
  return m;
}
export function setSigil(d: SigilDisc, size: number, reveal: number, opacity: number, rot: [number, number, number], pulse = -1): void {
  d.scale.setScalar(size); const u = d.material.uniforms;
  u.uReveal.value = reveal; u.uOpacity.value = opacity; u.uPulse.value = pulse; (u.uRot.value as THREE.Vector3).set(rot[0], rot[1], rot[2]);
  d.visible = opacity > 0.001;
}

const GLYPH_FRAG = /* glsl */ `
uniform sampler2D uMap; uniform vec3 uColor, uColor2; uniform float uIntensity, uStyle, uOpacity, uCell;
varying vec2 vUv;
void main(){
  vec2 c = vec2(mod(uCell, 4.0), floor(uCell / 4.0));
  vec2 uv = (c + vec2(vUv.x, 1.0 - vUv.y)) / 4.0 * vec2(1.0, -1.0) + vec2(0.0, 1.0);
  float g = texture2D(uMap, uv).r, soft = texture2D(uMap, uv, 2.5).r;
  vec2 q = vUv * 2.0 - 1.0; float halo = exp(-dot(q, q) * 3.0);
  vec3 col; float a; float body = uBody;
  if (uStyle > 1.5) { a = smoothstep(0.3, 0.6, g); col = uColor * 0.12; body = 1.0; }
  else {
    a = sat(smoothstep(0.25, 0.6, g) + soft * 0.9 + halo * 0.35);
    col = mix(uColor, uColor2, soft) * uIntensity * 1.4; col = mix(col, vec3(2.2), smoothstep(0.45, 0.8, g));
  }
  gl_FragColor = fx(col, a * uOpacity, body);
}`;
/** Camera-facing glyph from a tradition's 4x4 glyph atlas, with a soft halo. */
export function makeGlyph(tex: THREE.Texture): OrbMesh {
  const m = new THREE.Mesh(QUAD(), fxMaterial({
    vertexShader: BILLBOARD_VERT, fragmentShader: GLYPH_FRAG,
    uniforms: fxUniforms({ uScale: { value: 1 }, uMap: { value: tex }, uCell: { value: 0 } }),
  }));
  m.frustumCulled = false; m.renderOrder = 7;
  return m as OrbMesh;
}

const SHELL_VERT = /* glsl */ `
varying vec3 vN; varying vec3 vV; varying vec3 vO;
void main(){ vO = position; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const SHELL_FRAG = /* glsl */ `
uniform vec3 uColor, uColor2; uniform float uIntensity, uStyle, uOpacity, uFill, uCrack, uDark;
varying vec3 vN; varying vec3 vV; varying vec3 vO;
void main(){
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  vec3 n = nz(vec2(atan(vO.z, vO.x) / TAU * 2.0, vO.y * 0.35 - uTime * 0.08));
  float veins = smoothstep(0.62 - uCrack * 0.3, 0.7, n.b) * uCrack;      // cracks open as uCrack rises
  float fill = smoothstep(uFill + 0.06, uFill - 0.06, vO.y * 0.5 + 0.5);  // light level inside, bottom-up
  vec3 c; float a; float body = uBody;
  if (uStyle < 0.5) {
    float rim = smoothstep(0.42, 0.56, f);
    c = mix(uColor, uColor2, bands(sat(fill * 0.7 + n.r * 0.4), 3.0)) * uIntensity * 1.25;
    c = mix(c, vec3(2.2), max(rim, veins)); a = mix(0.35, 0.9, fill) + rim * 0.5 + veins;
  } else if (uStyle < 1.5) {
    a = 0.18 + pow(f, 1.6) * 0.8 + fill * 0.35 + veins;
    c = uColor * uIntensity * (0.6 + fill * 1.2 + n.g * 0.6) + vec3(2.2) * (pow(f, 3.0) + veins) + uColor2 * fill * 0.8; body *= 0.5;
  } else { a = 0.9 * smoothstep(0.2, 0.4, n.b + 0.3 + (1.0 - f) * 0.3); c = mix(uColor * 0.11, uColor2, veins); body = 1.0; }
  // uDark: an empty interior with only the rim lit (void sphere)
  c = mix(c, c * pow(f, 2.0) * 1.6, uDark); a = mix(a, max(0.94 * step(uStyle, 1.5), a), uDark);
  if (uDark > 0.5 && uStyle < 1.5) { c = mix(vec3(0.0), c, smoothstep(0.35, 0.9, f)); }
  gl_FragColor = fx(c, a * uOpacity, mix(body, 1.0, uDark));
}`;
/** Fresnel "glass of light" material for conjured solids: fills from the bottom (uFill), cracks (uCrack), or goes hollow-dark (uDark). */
export function shellMaterial(): THREE.ShaderMaterial {
  return fxMaterial({ vertexShader: SHELL_VERT, fragmentShader: SHELL_FRAG, uniforms: fxUniforms({ uFill: { value: 1 }, uCrack: { value: 0 }, uDark: { value: 0 } }) });
}

export { applyParams, clamp01, driveLight, ease, fxUniforms, makeBurst, makeOrb, makeRing, V, Particles, rand, randDir, Ribbon };

type Pal = [string, string];
/** EffectDef for a spell effect: shared category, camera, extra params and defaults. */
export function spellDef(o: {
  id: string; name: string; blurb: string; ref: string; period: number;
  pal: { radiant: Pal; glintstone: Pal; ink?: Pal }; style?: FxParams['style'];
  dist?: number; flight?: number; create: EffectDef['create'];
}): EffectDef {
  const style = o.style ?? 'radiant';
  const palettes = { ink: ['#14141a', '#d8402a'] as Pal, ...o.pal };
  return {
    id: o.id, name: o.name, category: 'Spells', blurb: o.blurb, ref: o.ref, period: o.period, dummy: true, camera: SPELL_CAM,
    defaults: { style, color: palettes[style][0], color2: palettes[style][1], scale: 1, intensity: 1, dist: o.dist ?? 10, power: 0.6, flight: o.flight ?? 0.6 },
    palettes, extra: SPELL_EXTRA, create: o.create,
  };
}
