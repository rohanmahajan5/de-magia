import * as THREE from 'three';
import { clothMaterial, sheetGeometry, type Ctx, type Technique } from '../garments';

/**
 * No simulation at all: each garment is a rigid mesh parented to its anchor bone, and the vertex shader
 * swings every column around its pinned vertex towards (gravity + inertia lag + wind) and adds sine flutter.
 * One damped spring per garment on the CPU supplies the lag. `params.droop = 0` gives the rigid baseline.
 */
export async function createShaderWind(ctx: Ctx): Promise<Technique> {
  const { rig, env } = ctx;
  interface Item { mesh: THREE.Mesh; uniforms: Record<string, THREE.IUniform>; lag: THREE.Vector3; lagVel: THREE.Vector3; last: THREE.Vector3; tipRest: THREE.Vector3; id: string; limp: number }
  const items: Item[] = [];
  const p = new THREE.Vector3(), pin = new THREE.Vector3();
  for (const s of ctx.sheets) {
    const geo = sheetGeometry(s);
    const inv = rig.restInvOf(s.anchor);
    geo.applyMatrix4(inv);
    const aPin = new Float32Array(s.nu * s.nv * 3);
    for (let j = 0; j < s.nv; j++) for (let i = 0; i < s.nu; i++) {
      s.pos(s.nu > 1 ? i / (s.nu - 1) : 0.5, 0, pin).applyMatrix4(inv).toArray(aPin, (j * s.nu + i) * 3);
    }
    geo.setAttribute('aPin', new THREE.BufferAttribute(aPin, 3));
    const uniforms = {
      uTime: { value: 0 }, uPull: { value: new THREE.Vector3(0, -1, 0) }, uFlutter: { value: new THREE.Vector3() }, uDroop: { value: 0 },
    };
    const mat = clothMaterial();
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec3 aPin;
          uniform float uTime; uniform vec3 uPull; uniform vec3 uFlutter; uniform float uDroop;`)
        .replace('#include <begin_vertex>', `
          vec3 transformed = position;
          {
            float v = uv.y;
            vec3 off = position - aPin;
            float len = length(off);
            if (len > 1e-5) {
              float wave = sin(uTime * 5.0 - v * 7.0 + uv.x * 3.0) * 0.6 + sin(uTime * 8.3 - v * 12.0 - uv.x * 5.0) * 0.4;
              vec3 target = normalize(uPull) + uFlutter * wave * v;
              vec3 dir = normalize(mix(off / len, target, uDroop * smoothstep(0.0, 0.5, v)));
              transformed = aPin + dir * len;
            }
          }`);
    };
    mat.customProgramCacheKey = () => 'cloth-shaderwind';
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    rig.bone(s.anchor).add(mesh);
    const tipRest = s.pos(0.5, 1, new THREE.Vector3()).applyMatrix4(inv);
    items.push({ mesh, uniforms, lag: new THREE.Vector3(), lagVel: new THREE.Vector3(), last: mesh.getWorldPosition(new THREE.Vector3()), tipRest, id: s.id, limp: s.limp });
  }
  const q = new THREE.Quaternion(), vel = new THREE.Vector3(), target = new THREE.Vector3(), f = new THREE.Vector3();

  return {
    update(dt) {
      const P = env.params;
      for (const it of items) {
        const anchor = it.mesh.parent!;
        p.copy(it.tipRest).multiplyScalar(0.5).applyMatrix4(anchor.matrixWorld);
        if (dt > 0) {
          vel.subVectors(p, it.last).divideScalar(dt);
          it.last.copy(p);
          // damped spring: lag chases -velocity, overshoots a little when the motion stops
          target.copy(vel).multiplyScalar(-P.lag);
          it.lagVel.addScaledVector(f.subVectors(target, it.lag), P.spring * dt).multiplyScalar(Math.max(0, 1 - P.springDamp * dt));
          it.lag.addScaledVector(it.lagVel, dt);
        }
        anchor.getWorldQuaternion(q).invert();
        const u = it.uniforms;
        u.uTime.value = env.time;
        u.uDroop.value = P.droop * (0.35 + 0.65 * it.limp);
        (u.uPull.value as THREE.Vector3).set(0, -1, 0).add(it.lag).addScaledVector(env.wind, P.windGain).applyQuaternion(q);
        f.copy(env.wind).multiplyScalar(P.windGain).add(it.lag);
        const strength = Math.min(f.length(), 1.5);
        if (strength > 1e-4) f.normalize(); else f.set(0, 0, 1);
        (u.uFlutter.value as THREE.Vector3).copy(f).multiplyScalar(P.flutter * (0.15 + strength)).applyQuaternion(q);
      }
    },
    tip(id, out) {
      const it = items.find((x) => x.id === id);
      if (!it) return false;
      // approximate: rest tip swung towards the pull direction is not reproduced on the CPU
      out.copy(it.tipRest).applyMatrix4(it.mesh.parent!.matrixWorld);
      return true;
    },
    info: () => `${items.length} meshes, 0 simulated points`,
    dispose() {
      for (const it of items) { it.mesh.removeFromParent(); it.mesh.geometry.dispose(); (it.mesh.material as THREE.Material).dispose(); }
    },
  };
}
export const shaderWindParams = { droop: 0.85, lag: 0.12, spring: 60, springDamp: 6, flutter: 0.12, windGain: 0.1 };
export const rigidParams = { droop: 0, lag: 0, spring: 60, springDamp: 6, flutter: 0, windGain: 0 };
