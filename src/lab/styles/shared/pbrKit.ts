import * as THREE from 'three';
import type { EnvMap, StyleContext, StyleInstance } from '../styles/types';
import type { FinishParams } from './finish';
import { makePbrMaterial, pbrShared, type PbrLook, type PbrShared } from './pbr';
import { Rig } from './rig';
import { disposeSky, makeSkyDome } from './sky';
import { Sun } from './sun';
import { MaterialSwap } from './surface';

export interface PbrConfig {
  env: EnvMap;
  /** Compass direction (x,z) the sky's sun should sit in; the HDR is rotated to match. */
  sunAzimuth: THREE.Vector2;
  /** Minimum sun elevation (sin) used for lighting and shadows. */
  minElevation: number;
  sunColor: THREE.Color;
  envTint: THREE.Color;
  envIntensity: number;
  ambient: THREE.Color;
  look: PbrLook;
  sky: string;
  skyUniforms?: Record<string, THREE.IUniform>;
  composite: string;
  uniforms: Record<string, THREE.IUniform>;
  bloom: { threshold: number; knee: number; radius: number };
  finish: FinishParams;
  fx: { core: THREE.Color; glow: THREE.Color; intensity: number; light: THREE.Color };
}

/**
 * Builds a physically based style instance: custom PBR materials lit by a rotated HDR sky, a
 * shadow-mapped sun aligned to that sky, a sky dome and the given composite pass.
 */
export function createPbr(ctx: StyleContext, cfg: PbrConfig): StyleInstance {
  const { scene } = ctx;
  const shared: PbrShared = pbrShared();
  const sunEnv = cfg.env.sunDirection;
  const rot = Math.atan2(sunEnv.z, sunEnv.x) - Math.atan2(cfg.sunAzimuth.y, cfg.sunAzimuth.x);
  const elev = Math.max(sunEnv.y, cfg.minElevation);
  const flat = Math.sqrt(1 - elev * elev);
  const az = cfg.sunAzimuth.clone().normalize();
  // Where the sun disc is in the sky, and the (possibly raised) direction used for lighting.
  const sunSky = new THREE.Vector3(az.x * Math.sqrt(1 - sunEnv.y * sunEnv.y), sunEnv.y, az.y * Math.sqrt(1 - sunEnv.y * sunEnv.y));
  shared.uSunDir.value.set(az.x * flat, elev, az.y * flat);
  shared.uSunColor.value.copy(cfg.sunColor);
  shared.uEnv.value = cfg.env.texture;
  shared.uEnvMaxLod.value = Math.log2((cfg.env.texture.image as { width: number }).width);
  shared.uEnvRot.value = rot;
  shared.uEnvTint.value.copy(cfg.envTint);
  shared.uEnvIntensity.value = cfg.envIntensity;
  shared.uAmbient.value.copy(cfg.ambient);
  shared.uGlowColor.value.copy(cfg.fx.light);

  const sun = new Sun(scene, shared.uSunDir.value);
  const swap = new MaterialSwap(scene);
  swap.apply((info) => makePbrMaterial(info, shared, cfg.look));
  const sky = makeSkyDome(cfg.sky, { uEnv: shared.uEnv, uEnvMaxLod: shared.uEnvMaxLod, uEnvRot: shared.uEnvRot, uEnvTint: shared.uEnvTint, uSunDir: { value: sunSky }, uTime: shared.uTime, ...cfg.skyUniforms });
  scene.add(sky);
  const rig = new Rig(ctx, { composite: cfg.composite, uniforms: { uSunDir: { value: sunSky }, ...cfg.uniforms }, bloom: cfg.bloom, finish: cfg.finish });
  if (ctx.fx) {
    ctx.fx.core.copy(cfg.fx.core);
    ctx.fx.glow.copy(cfg.fx.glow);
    ctx.fx.intensity = cfg.fx.intensity;
    ctx.fx.additive = true;
  }

  return {
    render(_dt, time) {
      shared.uTime.value = time;
      if (ctx.fxLight) shared.uGlowPos.value.copy(ctx.fxLight);
      const u = rig.composite.uniforms;
      if (u.uGlowPos && ctx.fxLight) (u.uGlowPos.value as THREE.Vector3).copy(ctx.fxLight);
      rig.render(time);
    },
    resize: (w, h) => rig.resize(w, h),
    dispose() {
      swap.restore();
      disposeSky(sky);
      sun.dispose();
      rig.dispose();
    },
  };
}
