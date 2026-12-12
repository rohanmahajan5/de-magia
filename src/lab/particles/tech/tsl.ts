import * as THREE from 'three';
import { PRESETS, RETRIGGER } from '../presets';
import { ATLAS_URL, Ctx, EffectId, Instance, Technique, loadTexture } from '../types';

/**
 * Compute-shader particles written in TSL (Three Shading Language) for
 * WebGPURenderer. Same forces as the FBO version, but state lives in storage
 * buffers and the update is a compute pass. On browsers without WebGPU three
 * runs the same node graph through WebGL2 transform feedback.
 */
async function create(effect: EffectId, ctx: Ctx): Promise<Instance> {
  // TSL's node types are too loose/strict in turn to be worth fighting in a lab file.
  const T: any = await import('three/tsl');
  const { SpriteNodeMaterial }: any = await import('three/webgpu');
  const {
    Fn, If, instancedArray, instanceIndex, hash, uniform, vec2, vec3, vec4, float, texture, uv, mix, smoothstep,
    sin, cos, atan2, normalize, cross, dot, length, max, pow, select, floor, mod, cameraViewMatrix,
  } = T;

  const p = PRESETS[effect];
  const count = Math.round(p.count * ctx.mult);
  const pos = instancedArray(count, 'vec3');
  const vel = instancedArray(count, 'vec3');
  /** x = age (negative = waiting), y = life, z/w = per-particle randoms */
  const info = instancedArray(count, 'vec4');

  const uDt = uniform(0);
  const uTime = uniform(0);
  const uSeed = uniform(0);
  const uFire = uniform(0);
  const origin = uniform(p.origin);
  const dir = uniform(p.dir);
  const target = uniform(p.target ?? new THREE.Vector3());
  const rnd = (k: number) => hash(float(instanceIndex).mul(3).add(uSeed).add(k));
  const sphere = (a: any, b: any) => {
    const z = a.mul(2).sub(1);
    const ang = b.mul(Math.PI * 2);
    const s = max(float(1).sub(z.mul(z)), 0).sqrt();
    return vec3(s.mul(cos(ang)), z, s.mul(sin(ang)));
  };
  const abc = (q: any) => vec3(sin(q.z).add(cos(q.y)), sin(q.x).add(cos(q.z)), sin(q.y).add(cos(q.x)));

  const init = Fn(() => {
    const i = float(instanceIndex);
    pos.element(instanceIndex).assign(origin);
    vel.element(instanceIndex).assign(vec3(0));
    const wait = p.oneShot ? float(-1000) : hash(i.add(7)).mul(-p.life[1]).sub(1e-4);
    info.element(instanceIndex).assign(vec4(wait, p.life[1], hash(i.add(13)), hash(i.add(29))));
  })().compute(count);

  const update = Fn(() => {
    const P = pos.element(instanceIndex);
    const V = vel.element(instanceIndex);
    const I = info.element(instanceIndex);
    const age = I.x.toVar();
    const next = age.add(uDt).toVar();
    If(age.lessThan(0), () => {
      If(age.lessThan(-100), () => {
        next.assign(age);
      });
      If(next.greaterThanEqual(0), () => {
        // spawn
        const d = sphere(rnd(2), rnd(3)).mul(rnd(4).sqrt()).mul(p.radius).toVar();
        d.y.mulAssign(1 - p.flatten);
        P.assign(origin.add(d));
        const vd = normalize(mix(dir, sphere(rnd(5), rnd(6)), p.spread).add(1e-4));
        V.assign(vd.mul(mix(p.speed[0], p.speed[1], rnd(7))));
        I.y.assign(mix(p.life[0], p.life[1], rnd(8)));
        next.assign(0);
      });
    }).Else(() => {
      const acc = vec3(0, p.gravity, 0).sub(V.mul(p.drag)).toVar();
      acc.addAssign(abc(P.mul(p.turbFreq * 2).add(uTime.mul(0.5))).mul(p.turbAmp * 4));
      const axis = p.attract > 0 ? normalize(target.sub(origin)) : vec3(0, 1, 0);
      const rel = P.sub(origin);
      const radial = rel.sub(axis.mul(dot(rel, axis)));
      acc.addAssign(cross(axis, radial).mul(p.swirl * 4));
      if (p.attract > 0) {
        acc.addAssign(normalize(target.sub(P)).mul(p.attract * 0.4).sub(radial.mul(p.attract * 3)));
      }
      V.addAssign(acc.mul(uDt));
      P.addAssign(V.mul(uDt));
      If(next.greaterThan(I.y), () => {
        next.assign(p.oneShot ? -1000 : -1e-4);
      });
    });
    // a (re)fire pulse restarts every particle, live ones included
    If(uFire.greaterThan(0.5), () => {
      next.assign(rnd(1).mul(-0.05).sub(1e-4));
    });
    I.x.assign(next);
  })().compute(count);

  const renderer: any = ctx.renderer;
  await renderer.computeAsync(init);

  const [c0, c1, c2] = p.colors(ctx.palette);
  const I = info.toAttribute();
  const Vv = vel.toAttribute();
  const a = I.x.div(I.y).clamp(0, 1);
  const alive = I.x.greaterThanEqual(0);
  const size = mix(p.size[0], p.size[1], a).mul(I.w.mul(0.8).add(0.6));
  const material = new SpriteNodeMaterial({ transparent: true, depthWrite: false });
  material.positionNode = pos.toAttribute();
  if (p.stretch > 0) {
    const vv = cameraViewMatrix.mul(vec4(Vv, 0)).xyz;
    material.rotationNode = atan2(vv.y, vv.x).sub(Math.PI / 2);
    material.scaleNode = select(alive, vec2(size, size.mul(float(1).add(length(vv).mul(p.stretch).div(max(size, 1e-3))))), vec2(0));
  } else {
    material.rotationNode = I.z.mul(Math.PI * 2).add(I.w.sub(0.5).mul(2 * p.spin).mul(I.x));
    material.scaleNode = select(alive, vec2(size), vec2(0));
  }
  const tile = floor(mix(p.tiles[0], p.tiles[1] + 0.999, I.z));
  const cell = vec2(mod(tile, 4), float(3).sub(floor(tile.div(4))));
  const tex = texture(loadTexture(ATLAS_URL), uv().add(cell).div(4));
  const col = select(a.lessThan(0.35), mix(c0, c1, a.div(0.35)), mix(c1, c2, a.sub(0.35).div(0.65)));
  const tw = sin(uTime.mul(I.z.mul(9).add(5)).add(I.w.mul(40))).mul(0.5).add(0.5);
  const alpha = tex.a
    .mul(p.alpha)
    .mul(smoothstep(0, p.fadeIn, a))
    .mul(pow(max(float(1).sub(a), 0), p.fadeOut))
    .mul(mix(1, tw.mul(tw).mul(0.85).add(0.15), p.twinkle));
  const whiten = smoothstep(0.5, 1, tex.a).mul(Math.max(0, p.additive - 0.5) * 1.2).mul(float(1).sub(a));
  // premultiplied "additive-to-alpha" output, matching the WebGL techniques
  material.colorNode = vec4(mix(col, vec3(1), whiten).mul(alpha), alpha.mul(1 - p.additive));
  material.blending = THREE.CustomBlending;
  material.blendSrc = THREE.OneFactor;
  material.blendDst = THREE.OneMinusSrcAlphaFactor;
  material.blendSrcAlpha = THREE.OneFactor;
  material.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;

  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, count);
  mesh.frustumCulled = false;
  ctx.scene.add(mesh);

  let last = -1e9;
  // particle ages advance by the clamped step, so the re-fire timer must too
  let sim = 0;
  return {
    update(dt, time) {
      const step = Math.min(dt, 0.05);
      sim += step;
      uFire.value = 0;
      if (p.oneShot && sim - last > RETRIGGER) {
        last = sim;
        uFire.value = 1;
      }
      uDt.value = step;
      uTime.value = time;
      uSeed.value = Math.floor(Math.random() * 1e6);
      renderer.compute(update);
    },
    count: () => count,
    trigger() {
      last = -1e9;
    },
    dispose() {
      ctx.scene.remove(mesh);
      mesh.geometry.dispose();
      material.dispose();
    },
    note: renderer.backend?.isWebGPUBackend ? '' : 'WebGPU is not available in this browser: running the TSL graph on the WebGL2 fallback (transform feedback).',
  };
}

export const tsl: Technique = {
  id: 'tsl',
  label: 'WebGPU / TSL compute',
  blurb:
    'In-house on three/webgpu. Simulation is a TSL compute pass over storage buffers, drawn as an instanced SpriteNodeMaterial. Own renderer, so no bloom toggle here.',
  effects: ['fire', 'smoke', 'sparks', 'embers', 'dust', 'stream', 'burst'],
  mults: [1, 5, 25, 100, 250],
  backend: 'webgpu',
  create,
};
