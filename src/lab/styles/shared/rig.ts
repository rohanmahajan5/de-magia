import * as THREE from 'three';
import type { StyleContext } from '../styles/types';
import { Bloom } from './bloom';
import { Finish, type FinishParams } from './finish';
import { GBuffer } from './gbuffer';
import { FullscreenPass, makeTarget, setCameraUniforms } from './post';

export interface RigConfig {
  /** Fragment shader of the style's composite pass; prepend the SCREEN snippet for its inputs. */
  composite: string;
  uniforms?: Record<string, THREE.IUniform>;
  bloom: { threshold: number; knee: number; radius: number };
  finish: FinishParams;
  /** MSAA samples for the scene pass. */
  samples?: number;
}

/**
 * The frame every style shares: G-buffer pre-pass -> lit scene (HDR, MSAA) -> the style's
 * composite pass -> bloom -> finish. Styles differ in materials, sky and the composite shader.
 */
export class Rig {
  readonly gbuffer = new GBuffer();
  readonly bloom = new Bloom();
  readonly finish: Finish;
  readonly composite: FullscreenPass;
  private sceneRT: THREE.WebGLRenderTarget;
  private compRT = makeTarget();
  private width = 4;
  private height = 4;
  private saved: { shadows: boolean; autoUpdate: boolean; toneMapping: THREE.ToneMapping; background: THREE.Scene['background']; fog: THREE.Scene['fog']; clear: THREE.Color; clearAlpha: number };
  private viewProj = new THREE.Matrix4();

  constructor(private ctx: StyleContext, cfg: RigConfig) {
    const { renderer, scene } = ctx;
    this.sceneRT = makeTarget({ depth: true, samples: cfg.samples ?? 4 });
    this.finish = new Finish(cfg.finish);
    this.bloom.threshold = cfg.bloom.threshold;
    this.bloom.knee = cfg.bloom.knee;
    this.bloom.radius = cfg.bloom.radius;
    this.composite = new FullscreenPass(cfg.composite, {
      tScene: { value: this.sceneRT.texture },
      tDepth: { value: this.sceneRT.depthTexture },
      tGbuf: { value: this.gbuffer.normalTexture },
      uTexel: { value: new THREE.Vector2() },
      uInvProj: { value: new THREE.Matrix4() },
      uInvView: { value: new THREE.Matrix4() },
      uViewProj: { value: this.viewProj },
      uCamPos: { value: new THREE.Vector3() },
      uNear: { value: 0.1 },
      uFar: { value: 100 },
      uTime: { value: 0 },
      ...cfg.uniforms,
    });
    this.saved = {
      shadows: renderer.shadowMap.enabled,
      autoUpdate: renderer.shadowMap.autoUpdate,
      toneMapping: renderer.toneMapping,
      background: scene.background,
      fog: scene.fog,
      clear: renderer.getClearColor(new THREE.Color()),
      clearAlpha: renderer.getClearAlpha(),
    };
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.toneMapping = THREE.NoToneMapping;
    scene.background = null;
    scene.fog = null;
    renderer.setClearColor(0x000000, 1);
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.resize(size.x, size.y);
  }

  resize(w: number, h: number) {
    this.width = w;
    this.height = h;
    this.gbuffer.resize(w, h);
    this.sceneRT.setSize(w, h);
    this.compRT.setSize(w, h);
    this.bloom.resize(w, h);
    this.composite.uniforms.uTexel.value.set(1 / w, 1 / h);
  }

  render(time: number) {
    const { renderer, scene, camera } = this.ctx;
    camera.updateMatrixWorld();
    renderer.shadowMap.needsUpdate = true;
    renderer.setRenderTarget(this.sceneRT);
    renderer.clear();
    renderer.render(scene, camera);
    this.gbuffer.render(renderer, scene, camera);

    const u = this.composite.uniforms;
    setCameraUniforms(u, camera);
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uTime.value = time;
    this.composite.render(renderer, this.compRT);
    this.bloom.render(renderer, this.compRT.texture, this.width, this.height);
    this.finish.render(renderer, this.compRT.texture, this.bloom.texture, this.width, this.height, time);
  }

  dispose() {
    const { renderer, scene } = this.ctx;
    const s = this.saved;
    renderer.shadowMap.enabled = s.shadows;
    renderer.shadowMap.autoUpdate = s.autoUpdate;
    renderer.toneMapping = s.toneMapping;
    scene.background = s.background;
    scene.fog = s.fog;
    renderer.setClearColor(s.clear, s.clearAlpha);
    renderer.setRenderTarget(null);
    this.gbuffer.dispose();
    this.bloom.dispose();
    this.finish.dispose();
    this.composite.dispose();
    this.sceneRT.depthTexture?.dispose();
    this.sceneRT.dispose();
    this.compRT.dispose();
  }
}
