import * as THREE from 'three';
import { PRESETS, RETRIGGER } from '../presets';
import { Ctx, EffectId, Instance, Technique } from '../types';
import { makeBillboardMaterial, makeQuadGeometry } from './gpuShared';

/**
 * "Stateless" GPU particles: nothing is simulated or uploaded per frame.
 * Each instance derives its whole trajectory in the vertex shader from a
 * random seed and the clock (closed-form drag + gravity, plus a flow-field
 * displacement). One draw call, zero CPU cost per particle.
 */
const VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTrigger;

vec3 simPos(float t, float u, vec3 p0, vec3 v0, vec3 r) {
  vec3 p;
  if (uAttract > 0.0) {
    // energy stream: ride a helix from the emitter to the target
    vec3 axis = normalize(uTarget - uOrigin);
    vec3 side = normalize(cross(axis, vec3(0.0, 1.0, 0.0)));
    vec3 upv = cross(side, axis);
    float ang = r.x * 6.2831853 + u * 9.0 - uTime * 3.0;
    float rad = uSwirl * 0.07 * sin(3.14159 * u) * (0.25 + r.y);
    p = mix(p0, uTarget, u) + (side * cos(ang) + upv * sin(ang)) * rad;
  } else {
    float k = max(uDrag, 0.05);
    float e = (1.0 - exp(-k * t)) / k;
    p = p0 + v0 * e + vec3(0.0, uGravity, 0.0) * ((t - e) / k);
    if (uSwirl > 0.0) {
      float ang = uSwirl * t * 0.6;
      vec3 rel = p - uOrigin;
      float cs = cos(ang), sn = sin(ang);
      p = uOrigin + vec3(rel.x * cs - rel.z * sn, rel.y, rel.x * sn + rel.z * cs);
    }
  }
  p += uTurbAmp * 0.3 * (1.0 - exp(-1.5 * t)) * abc(p * uTurbFreq * 2.0 + r * 6.0 + uTime * 0.5);
  return p;
}

void main() {
  float life = mix(uLife.x, uLife.y, aSeed.y);
  float t, cycle;
  if (uOneShot > 0.5) {
    t = uTime - uTrigger - aSeed.z * 0.05;
    cycle = uTrigger;
  } else {
    float ph = uTime / life + aSeed.z * 61.0;
    cycle = floor(ph);
    t = fract(ph) * life;
  }
  float u = t / life;
  bool dead = t < 0.0 || u > 1.0;
  vec3 r1 = h33(vec3(aSeed.xy * 91.7, cycle * 0.37 + aSeed.w * 13.0));
  vec3 r2 = h33(r1 * 57.0 + 3.1);
  vec3 p0 = spawnPos(r1);
  vec3 v0 = spawnVel(r2);
  vec3 P = simPos(t, u, p0, v0, r1);
  vec3 P2 = simPos(t + 0.016, (t + 0.016) / life, p0, v0, r1);
  billboard(P, (P2 - P) / 0.016, clamp(u, 0.0, 1.0), t, aSeed, dead);
}
`;

function create(effect: EffectId, ctx: Ctx): Instance {
  const preset = PRESETS[effect];
  const count = Math.round(preset.count * ctx.mult);
  const geometry = makeQuadGeometry(count);
  const material = makeBillboardMaterial(preset, ctx.palette, VERT, { uTrigger: { value: 0 } });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  ctx.scene.add(mesh);
  let last = -1e9;
  return {
    update(_dt, time) {
      material.uniforms.uTime.value = time;
      if (preset.oneShot && time - last > RETRIGGER) {
        last = time;
        material.uniforms.uTrigger.value = time;
      }
    },
    count: () => count,
    trigger() {
      last = -1e9;
    },
    dispose() {
      ctx.scene.remove(mesh);
      geometry.dispose();
      material.dispose();
    },
  };
}

export const stateless: Technique = {
  id: 'stateless',
  label: 'Stateless shader particles',
  blurb:
    'In-house. Instanced quads; the whole trajectory is a closed-form function of seed and time in the vertex shader. No simulation state at all.',
  effects: ['fire', 'smoke', 'sparks', 'embers', 'dust', 'stream', 'burst'],
  mults: [1, 5, 25, 100, 250],
  backend: 'webgl',
  create,
};
