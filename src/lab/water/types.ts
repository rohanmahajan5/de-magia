import * as THREE from 'three';
import type { GUI } from 'three/addons/libs/lil-gui.module.min.js';

export interface Ctx {
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  canvas: HTMLCanvasElement;
  gui: GUI;
}
export interface DemoInstance {
  scene: THREE.Scene;
  update(dt: number, t: number): void;
  render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): void;
  dispose(): void;
}
export interface DemoDef {
  id: string;
  title: string;
  kind: 'in-house' | 'three.js addon';
  blurb: string;
  camera: { pos: [number, number, number]; target: [number, number, number] };
  create(ctx: Ctx): DemoInstance;
}

export function disposeScene(scene: THREE.Scene) {
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose?.();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    mats.forEach((x) => x.dispose());
    (o as THREE.Light).shadow?.map?.dispose();
  });
}
