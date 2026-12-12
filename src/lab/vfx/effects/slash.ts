import * as THREE from 'three';
import { fxMaterial } from '../core/glsl';
import { Particles, rand } from '../core/particles';
import { disposeTree, type Effect, type EffectDef, type FxContext, type FxParams } from '../core/types';
import { applyParams, clamp01, driveLight, ease, fxUniforms, sparkShape, V } from './util';

const ARC = 2.9; // radians swept
const FRAG = /* glsl */ `
uniform vec3 uColor, uColor2; uniform float uIntensity, uStyle, uOpacity, uHead, uTail;
varying vec2 vP;
void main(){
  float d = length(vP);
  float u = (atan(vP.y, vP.x) + ${(ARC / 2).toFixed(3)}) / ${ARC.toFixed(3)};   // 0 start .. 1 end of swing
  float r = (d - 0.45) / 0.55;                                                   // 0 inner .. 1 outer edge
  if (u < 0.0 || u > 1.0 || r < 0.0 || r > 1.0) discard;
  float thick = pow(sin(PI * clamp(u / max(uHead, 1e-3), 0.0, 1.0) * 0.5 + 0.0), 0.8) * pow(sat(u * 6.0), 0.5);
  thick *= 0.75;
  float inner = 1.0 - thick;
  float blade = smoothstep(inner, inner + 0.06, r) * smoothstep(1.0, 0.985, r) * step(u, uHead);
  vec3 n = nz(vec2(u * 1.2 - uTime * 0.15, r * 2.5));
  float erode = smoothstep(uTail, uTail + 0.35, u + (n.g - 0.5) * 0.35);
  float x = (r - inner) / max(thick, 1e-3);   // 0 inner .. 1 outer within the blade
  vec3 c; float a; float body = uBody;
  if (uStyle < 0.5) {
    float cuts = smoothstep(0.42, 0.5, nz(vec2(u * 0.7, r * 9.0)).b + x * 0.55);
    a = blade * cuts * erode;
    c = mix(uColor, uColor2, bands(x, 3.0)) * uIntensity * 1.3;
    c = mix(c, vec3(2.4), smoothstep(0.8, 0.86, x));
  } else if (uStyle < 1.5) {
    float streak = pow(nz(vec2(u * 0.6 - uTime * 0.1, r * 7.0)).b, 2.0);
    a = blade * erode * (0.25 + 0.75 * x * x + streak * 0.6);
    c = uColor * uIntensity * (0.7 + streak * 1.5) + vec3(2.6) * pow(x, 10.0) * uIntensity + uColor2 * pow(n.g, 6.0) * 6.0;
    body *= 0.5;
  } else {
    float brush = smoothstep(0.25, 0.5, nz(vec2(u * 0.35, r * 6.0)).b + 0.42 - u * 0.35);
    a = blade * brush * erode;
    c = mix(uColor * 0.12, uColor2 * uIntensity, smoothstep(0.9, 1.0, x) * 0.6);
    body = 1.0;
  }
  gl_FragColor = fx(c, a * uOpacity, body);
}`;

/** Melee slash trail: a crescent mesh revealed head-first then eroded from the tail, with sparks thrown off the tip. */
export function createSlash(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const pivot = new THREE.Group();
  pivot.position.set(0, 1.35, 0.3);
  const geo = new THREE.RingGeometry(0.45, 1, 96, 1, -ARC / 2, ARC);
  const blade = new THREE.Mesh(geo, fxMaterial({
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: FRAG, uniforms: fxUniforms({ uHead: { value: 0 }, uTail: { value: -1 } }),
  }));
  blade.renderOrder = 4;
  pivot.add(blade);
  const sparks = new Particles({ capacity: 400, drag: 2.5, gravity: V(0, -2, 0), spin: 4, size1: 0.2 });
  root.add(pivot, sparks.mesh);
  let p: FxParams; let t = 99; let n = 0; const tip = V(), vel = V();
  const poses: [number, number, number][] = [[-1.25, 0.25, 0.5], [-1.45, -0.2, -2.6], [-0.35, 0.0, 1.57]];
  return {
    object: root,
    trigger() { t = 0; const q = poses[n++ % poses.length]; pivot.rotation.set(q[0], q[1], q[2]); },
    set(np) {
      p = np; applyParams(blade.material, p);
      pivot.scale.setScalar(2.6 * p.scale);
      sparks.setShape(sparkShape(p.style));
      sparks.setColors(p.style === 'ink' ? '#141414' : '#ffffff', p.style === 'ink' ? '#141414' : p.color, 1.8 * p.intensity);
      sparks.u.uPBody.value = p.style === 'ink' ? 1 : -1;
    },
    update(dt) {
      const h = ease.out3(clamp01(t / 0.2));
      blade.material.uniforms.uHead.value = h;
      blade.material.uniforms.uTail.value = -0.4 + 1.6 * clamp01((t - 0.12) / 0.5);
      if (t < 0.22) {
        const a = -ARC / 2 + ARC * h;
        tip.set(Math.cos(a), Math.sin(a), 0); vel.set(-Math.sin(a), Math.cos(a), 0);
        pivot.updateMatrixWorld();
        tip.applyMatrix4(pivot.matrixWorld); vel.transformDirection(pivot.matrixWorld);
        sparks.stream(420, dt, (e) => {
          e.pos.copy(tip); e.vel.copy(vel).multiplyScalar(rand(1, 7) * p.scale).add(V(rand(-1, 1), rand(-1, 1), rand(-1, 1)));
          e.life = rand(0.3, 0.8); e.size = rand(0.08, 0.2) * p.scale;
        });
        driveLight(ctx, tip, p.color, 25 * p.intensity);
      }
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

export const slash: EffectDef = {
  id: 'slash', name: 'Slash trail', category: 'Combat',
  blurb: 'Crescent mesh with a head-first reveal and noise-eroded tail; three swing poses cycle. Sparks leave the tip.',
  ref: 'ER Carian Greatsword / Adula\'s Moonblade (pale blue glass blade, bright rim, frost glitter); Genshin sword normal attacks (hard-edged two-tone crescents).',
  period: 1.0, dummy: true,
  camera: { pos: [2.5, 2.3, 7], target: [0, 1.3, 0] },
  defaults: { style: 'glintstone', color: '#5fb4ff', color2: '#e6f4ff', scale: 1, intensity: 1 },
  palettes: { radiant: ['#12c9a8', '#d8fff0'], glintstone: ['#5fb4ff', '#e6f4ff'], ink: ['#15151c', '#d8402a'] },
  create: createSlash,
};
