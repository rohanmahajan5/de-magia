import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export type EnvId = 'day' | 'dusk';

const ENVS: Record<EnvId, { sky: [string, string, string]; ground: string; hemi: [string, string, number]; sun: [string, number] }> = {
  // bright open-field look of Genshin combat footage
  day: { sky: ['#2f7fd6', '#7fc0f2', '#d6eeff'], ground: '#5f9a48', hemi: ['#dff1ff', '#7fa860', 1.5], sun: ['#fff4dc', 2.2] },
  // deep teal/indigo night of Elden Ring's Rennala arena and glintstone caves
  dusk: { sky: ['#071226', '#123a5c', '#2f7f93'], ground: '#1d3f55', hemi: ['#7fb6d8', '#16283a', 0.9], sun: ['#bcd8ff', 0.8] },
};

function skyTexture(stops: [string, string, string]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, stops[0]);
  grad.addColorStop(0.55, stops[1]);
  grad.addColorStop(0.8, stops[2]);
  grad.addColorStop(1, stops[2]);
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** One renderer + scene + orbit camera. WebGL and WebGPU each get their own. */
export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);
  readonly controls: OrbitControls;
  readonly canvas: HTMLCanvasElement;
  bloom = false;
  backendLabel: string;
  private composer?: EffectComposer;
  private hemi = new THREE.HemisphereLight();
  private sun = new THREE.DirectionalLight();
  private ground: THREE.Mesh;
  private mannequin?: THREE.Object3D;
  private mixer?: THREE.AnimationMixer;

  private constructor(readonly kind: 'webgl' | 'webgpu', readonly renderer: any, host: HTMLElement) {
    this.canvas = renderer.domElement;
    this.canvas.classList.add('stage');
    host.appendChild(this.canvas);
    this.backendLabel = kind === 'webgl' ? 'WebGL2' : renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGPURenderer on WebGL2 fallback';
    this.camera.position.set(0.9, 1.7, 5.4);
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.target.set(0.6, 1.15, 0);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.52;
    this.controls.update();

    this.sun.position.set(4, 8, 3);
    this.scene.add(this.hemi, this.sun);
    this.ground = new THREE.Mesh(
      new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ roughness: 1 }),
    );
    this.scene.add(this.ground);
    this.setEnv('day');

    new GLTFLoader().load('/models/AnimationLibrary_Godot_Standard.gltf', (gltf) => {
      const m = gltf.scene;
      m.position.set(-1.45, 0, 0);
      m.rotation.y = Math.PI / 2;
      m.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
          mat.color.lerp(new THREE.Color('#e8e4f0'), 0.75);
          mesh.material = mat;
        }
      });
      this.mixer = new THREE.AnimationMixer(m);
      const clip = gltf.animations.find((a) => a.name === 'Spell_Simple_Idle_Loop') ?? gltf.animations[0];
      if (clip) this.mixer.clipAction(clip).play();
      m.visible = this.mannequinVisible;
      this.mannequin = m;
      this.scene.add(m);
    });

    if (kind === 'webgl') {
      const size = new THREE.Vector2(1, 1);
      this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.composer.addPass(new UnrealBloomPass(size, 0.55, 0.5, 0.82));
      this.composer.addPass(new OutputPass());
    }
  }

  static async create(kind: 'webgl' | 'webgpu', host: HTMLElement): Promise<Stage> {
    let renderer: any;
    if (kind === 'webgl') {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } else {
      const { WebGPURenderer } = await import('three/webgpu');
      renderer = new WebGPURenderer({ antialias: true });
      await renderer.init();
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    return new Stage(kind, renderer, host);
  }

  private mannequinVisible = true;
  setMannequin(v: boolean) {
    this.mannequinVisible = v;
    if (this.mannequin) this.mannequin.visible = v;
  }

  setEnv(id: EnvId) {
    const e = ENVS[id];
    this.scene.background = skyTexture(e.sky);
    (this.ground.material as THREE.MeshStandardMaterial).color.set(e.ground);
    this.hemi.color.set(e.hemi[0]);
    this.hemi.groundColor.set(e.hemi[1]);
    this.hemi.intensity = e.hemi[2];
    this.sun.color.set(e.sun[0]);
    this.sun.intensity = e.sun[1];
  }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  copyViewFrom(other: Stage) {
    this.camera.position.copy(other.camera.position);
    this.controls.target.copy(other.controls.target);
    this.controls.update();
  }

  render(dt: number) {
    this.mixer?.update(dt);
    this.controls.update();
    if (this.bloom && this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }

  drawCalls(): number {
    return this.renderer.info?.render?.calls ?? this.renderer.info?.render?.drawCalls ?? 0;
  }
}
