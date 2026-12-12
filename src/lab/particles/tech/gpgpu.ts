import * as THREE from 'three';
import { GPUComputationRenderer } from 'three/examples/jsm/misc/GPUComputationRenderer.js';
import { PRESETS, RETRIGGER } from '../presets';
import { Ctx, EffectId, Instance, Technique } from '../types';
import { GLSL_COMMON, makeBillboardMaterial, makeQuadGeometry, simUniforms } from './gpuShared';

/**
 * Stateful GPU simulation (FBO ping-pong via three's GPUComputationRenderer).
 * Position+age and velocity+life live in float textures and are integrated in
 * fragment shaders each frame, so forces can depend on where a particle is.
 */
const SIM_HEAD = /* glsl */ `
uniform float uDt;
uniform float uFire;
#define DORMANT -1000.0
// returns new age and whether the particle (re)spawns this step
float stepAge(float age, float life, vec3 r, out bool spawn) {
  spawn = false;
  float na = age + uDt;
  // a (re)fire pulse restarts every particle, live ones included
  if (uFire > 0.5) return -r.x * 0.05 - 0.0001;
  if (age < 0.0) {
    if (age < -100.0) na = age;
    if (na >= 0.0) { spawn = true; na = 0.0; }
  } else if (na > life) {
    na = uOneShot > 0.5 ? DORMANT : -0.0001;
  }
  return na;
}
`;

const POS_FRAG = /* glsl */ `
void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 P = texture2D(texturePosition, uv);
  vec4 V = texture2D(textureVelocity, uv);
  vec3 r = h33(vec3(uv * 311.7, fract(uTime * 0.137) * 91.0));
  bool spawn;
  float na = stepAge(P.w, V.w, r, spawn);
  if (spawn) P.xyz = spawnPos(h33(r * 17.0 + 1.7));
  else if (P.w >= 0.0) P.xyz += V.xyz * uDt;
  gl_FragColor = vec4(P.xyz, na);
}
`;

const VEL_FRAG = /* glsl */ `
void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 P = texture2D(texturePosition, uv);
  vec4 V = texture2D(textureVelocity, uv);
  vec3 r = h33(vec3(uv * 311.7, fract(uTime * 0.137) * 91.0));
  bool spawn;
  stepAge(P.w, V.w, r, spawn);
  if (spawn) {
    V.xyz = spawnVel(h33(r * 29.0 + 4.1));
    V.w = mix(uLife.x, uLife.y, fract(r.y * 7.3 + r.z));
  } else if (P.w >= 0.0) {
    vec3 acc = vec3(0.0, uGravity, 0.0) - V.xyz * uDrag;
    acc += uTurbAmp * 4.0 * abc(P.xyz * uTurbFreq * 2.0 + uTime * 0.5);
    vec3 axis = uAttract > 0.0 ? normalize(uTarget - uOrigin) : vec3(0.0, 1.0, 0.0);
    vec3 rel = P.xyz - uOrigin;
    vec3 radial = rel - axis * dot(rel, axis);
    acc += cross(axis, radial) * uSwirl * 4.0;
    if (uAttract > 0.0) {
      acc += normalize(uTarget - P.xyz) * uAttract * 0.4 - radial * uAttract * 3.0;
    }
    V.xyz += acc * uDt;
  }
  gl_FragColor = V;
}
`;

const RENDER_VERT = /* glsl */ `
attribute vec4 aSeed;
attribute vec2 aRef;
uniform sampler2D uPos;
uniform sampler2D uVel;
void main() {
  vec4 P = texture2D(uPos, aRef);
  vec4 V = texture2D(uVel, aRef);
  billboard(P.xyz, V.xyz, clamp(P.w / V.w, 0.0, 1.0), P.w, aSeed, P.w < 0.0);
}
`;

function create(effect: EffectId, ctx: Ctx): Instance {
  const preset = PRESETS[effect];
  const side = Math.max(2, Math.ceil(Math.sqrt(preset.count * ctx.mult)));
  const count = side * side;
  const gpu = new GPUComputationRenderer(side, side, ctx.renderer);
  const pos0 = gpu.createTexture();
  const vel0 = gpu.createTexture();
  const pd = pos0.image.data as Float32Array;
  const vd = vel0.image.data as Float32Array;
  for (let i = 0; i < count; i++) {
    pd[i * 4] = preset.origin.x;
    pd[i * 4 + 1] = preset.origin.y;
    pd[i * 4 + 2] = preset.origin.z;
    // negative age = waiting to spawn; staggers the first generation
    pd[i * 4 + 3] = preset.oneShot ? -1000 : -Math.random() * preset.life[1] - 1e-4;
    vd[i * 4 + 3] = preset.life[1];
  }
  const posVar = gpu.addVariable('texturePosition', GLSL_COMMON + SIM_HEAD + POS_FRAG, pos0);
  const velVar = gpu.addVariable('textureVelocity', GLSL_COMMON + SIM_HEAD + VEL_FRAG, vel0);
  gpu.setVariableDependencies(posVar, [posVar, velVar]);
  gpu.setVariableDependencies(velVar, [posVar, velVar]);
  for (const v of [posVar, velVar]) {
    Object.assign(v.material.uniforms, simUniforms(preset), { uDt: { value: 0 }, uFire: { value: 0 } });
  }
  const err = gpu.init();
  if (err) throw new Error(err);

  const geometry = makeQuadGeometry(count);
  const ref = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    ref[i * 2] = ((i % side) + 0.5) / side;
    ref[i * 2 + 1] = (Math.floor(i / side) + 0.5) / side;
  }
  geometry.setAttribute('aRef', new THREE.InstancedBufferAttribute(ref, 2));
  const material = makeBillboardMaterial(preset, ctx.palette, RENDER_VERT, {
    uPos: { value: null },
    uVel: { value: null },
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  ctx.scene.add(mesh);

  let last = -1e9;
  // particle ages advance by the clamped step, so the re-fire timer must too
  let sim = 0;
  return {
    update(dt, time) {
      const step = Math.min(dt, 0.05);
      sim += step;
      let fire = 0;
      if (preset.oneShot && sim - last > RETRIGGER) {
        last = sim;
        fire = 1;
      }
      for (const v of [posVar, velVar]) {
        v.material.uniforms.uDt.value = step;
        v.material.uniforms.uTime.value = time;
        v.material.uniforms.uFire.value = fire;
      }
      gpu.compute();
      material.uniforms.uTime.value = time;
      material.uniforms.uPos.value = gpu.getCurrentRenderTarget(posVar).texture;
      material.uniforms.uVel.value = gpu.getCurrentRenderTarget(velVar).texture;
    },
    count: () => count,
    trigger() {
      last = -1e9;
    },
    dispose() {
      ctx.scene.remove(mesh);
      geometry.dispose();
      material.dispose();
      gpu.dispose();
    },
  };
}

export const gpgpu: Technique = {
  id: 'gpgpu',
  label: 'GPU compute (FBO ping-pong)',
  blurb:
    'In-house on three/examples GPUComputationRenderer. Position and velocity live in float textures and are integrated in fragment shaders; forces can react to position (flow fields, attractors).',
  effects: ['fire', 'smoke', 'sparks', 'embers', 'dust', 'stream', 'burst'],
  mults: [1, 5, 25, 100, 250],
  backend: 'webgl',
  create,
};
