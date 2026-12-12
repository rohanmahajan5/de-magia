import * as THREE from 'three';
import type { StyleContext, StyleInstance } from '../styles/types';
import type { FinishParams } from './finish';
import { HullOutlines, type HullOptions } from './hull';
import { Rig } from './rig';
import { disposeSky, makeSkyDome } from './sky';
import { Sun } from './sun';
import { MaterialSwap } from './surface';
import { makeToonMaterial, toonShared, type ToonLook, type ToonShared } from './toon';

export interface CelConfig {
  sunDirection: THREE.Vector3;
  keyColor: THREE.Color;
  /** Light colour in shade (multiplies the authored shade colours). */
  shadeLight: THREE.Color;
  skyLight: THREE.Color;
  /** Looks per surface group. */
  character: ToonLook;
  skin: ToonLook;
  environment: ToonLook;
  hull: HullOptions | null;
  sky: { fragment: string; uniforms: Record<string, THREE.IUniform> } | null;
  composite: string;
  uniforms: Record<string, THREE.IUniform>;
  bloom: { threshold: number; knee: number; radius: number };
  finish: FinishParams;
  fx: { core: THREE.Color; glow: THREE.Color; intensity: number; additive: boolean; light: THREE.Color };
  onFrame?(rig: Rig, shared: ToonShared, time: number): void;
}

const _v = new THREE.Vector3();

/**
 * Builds a cel-shaded style instance: toon materials on everything, inverted-hull outlines on
 * characters, a custom sky and the given composite pass. Shared by the anime styles.
 */
export function createCel(ctx: StyleContext, cfg: CelConfig): StyleInstance {
  const { scene, camera } = ctx;
  const shared = toonShared();
  shared.uSunDir.value.copy(cfg.sunDirection).normalize();
  shared.uKeyColor.value.copy(cfg.keyColor);
  shared.uShadeLight.value.copy(cfg.shadeLight);
  shared.uSkyLight.value.copy(cfg.skyLight);
  shared.uGlowColor.value.copy(cfg.fx.light);

  const sun = new Sun(scene, shared.uSunDir.value);
  const swap = new MaterialSwap(scene);
  swap.apply((info) =>
    makeToonMaterial(info, shared, !info.isCharacter ? cfg.environment : info.role === 'skin' || info.role === 'face' ? cfg.skin : cfg.character),
  );
  const hulls = cfg.hull ? new HullOutlines(scene, cfg.hull) : null;
  const sky = cfg.sky ? makeSkyDome(cfg.sky.fragment, cfg.sky.uniforms) : null;
  if (sky) scene.add(sky);
  const rig = new Rig(ctx, { composite: cfg.composite, uniforms: cfg.uniforms, bloom: cfg.bloom, finish: cfg.finish });
  if (ctx.fx) {
    ctx.fx.core.copy(cfg.fx.core);
    ctx.fx.glow.copy(cfg.fx.glow);
    ctx.fx.intensity = cfg.fx.intensity;
    ctx.fx.additive = cfg.fx.additive;
  }

  return {
    render(_dt, time) {
      if (ctx.head) {
        ctx.head.getWorldPosition(shared.uHeadPos.value);
        shared.uHeadPos.value.y += 0.06;
      }
      if (ctx.fxLight) shared.uGlowPos.value.copy(ctx.fxLight);
      const u = rig.composite.uniforms;
      if (u.uSunView) (u.uSunView.value as THREE.Vector3).copy(_v.copy(shared.uSunDir.value).transformDirection(camera.matrixWorldInverse));
      if (u.uSunDir) (u.uSunDir.value as THREE.Vector3).copy(shared.uSunDir.value);
      if (u.uHeroPos && ctx.hero) (u.uHeroPos.value as THREE.Vector3).copy(ctx.hero.getWorldPosition(_v)).setY(1.15);
      if (sky) (sky.material as THREE.ShaderMaterial).uniforms.uTime.value = time;
      cfg.onFrame?.(rig, shared, time);
      rig.render(time);
    },
    resize: (w, h) => rig.resize(w, h),
    dispose() {
      hulls?.dispose();
      swap.restore();
      if (sky) disposeSky(sky);
      sun.dispose();
      rig.dispose();
    },
  };
}

/** Linear HDR colour helper: components are not colour-managed and may exceed 1. */
export const hdr = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
