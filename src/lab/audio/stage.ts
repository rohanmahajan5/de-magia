import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Engine } from './engine';

export type Motion = 'idle' | 'circle' | 'flyby' | 'approach';
export type ListenerMode = 'camera' | 'marker';

const SURFACES: Record<string, { color: number; rough: number }> = {
  grass: { color: 0x7fc96b, rough: 1 },
  stone: { color: 0xb9bcc4, rough: 0.6 },
  wood: { color: 0xb98a55, rough: 0.7 },
  snow: { color: 0xf4f8ff, rough: 0.9 },
  carpet: { color: 0xb5524f, rough: 1 },
};

interface Pulse {
  mesh: THREE.Mesh;
  age: number;
  life: number;
  size: number;
}

export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly controls: OrbitControls;
  /** Root that moves around the scene; positional sounds attach here. */
  readonly actor = new THREE.Group();
  readonly listenerMarker = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private clips = new Map<string, THREE.AnimationClip>();
  private current: THREE.AnimationAction | null = null;
  private currentName = '';
  private feet: { bone: THREE.Object3D; down: boolean; min: number; max: number; last: number }[] = [];
  private ground: THREE.Mesh;
  private groundMat: THREE.MeshStandardMaterial;
  private pulses: Pulse[] = [];
  private clock = new THREE.Clock();
  private rangeRing: THREE.Mesh;
  private link: THREE.Line;
  /** Metres travelled and angle swept in the current motion, so speed/radius changes never teleport the actor. */
  private dist = 0;
  private angle = 0;

  motion: Motion = 'idle';
  radius = 5;
  speed = 1.5;
  onStep: ((foot: THREE.Object3D) => void) | null = null;
  onFrame: ((dt: number) => void) | null = null;
  ready: Promise<void>;

  constructor(host: HTMLElement, private engine: Engine) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    host.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
    this.camera.position.set(3.2, 2.2, 5.2);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1, 0);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minDistance = 1.5;
    this.controls.maxDistance = 40;

    // Bright daytime look: gradient sky dome, warm sun, cool fill.
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(90, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: { top: { value: new THREE.Color(0x4f9be8) }, mid: { value: new THREE.Color(0xbfe3ff) }, bot: { value: new THREE.Color(0xfff3d6) } },
        vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 p; void main(){ float h = normalize(p).y; vec3 c = h > 0.0 ? mix(mid, top, pow(h, 0.55)) : mix(mid, bot, clamp(-h * 6.0, 0.0, 1.0)); gl_FragColor = vec4(c, 1.0); }',
      }),
    );
    this.scene.add(sky);
    this.scene.fog = new THREE.Fog(0xcfe8ff, 30, 90);
    this.scene.add(new THREE.HemisphereLight(0xdcefff, 0x8fbf7a, 1.5));
    const sun = new THREE.DirectionalLight(0xfff1d0, 2.6);
    sun.position.set(6, 10, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -16;
    sc.right = sc.top = 16;
    sc.far = 40;
    this.scene.add(sun);

    this.groundMat = new THREE.MeshStandardMaterial({ color: SURFACES.grass.color, roughness: 1 });
    this.ground = new THREE.Mesh(new THREE.CircleGeometry(45, 96), this.groundMat);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
    const grid = new THREE.PolarGridHelper(20, 8, 10, 96, 0xffffff, 0xffffff);
    grid.position.y = 0.01;
    const gm = grid.material as THREE.Material;
    gm.transparent = true;
    gm.opacity = 0.22;
    this.scene.add(grid);

    // Listener marker: a head with ears and a nose pointing where the listener faces (-Z).
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 16), new THREE.MeshStandardMaterial({ color: 0xffd166, roughness: 0.4 }));
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 12), new THREE.MeshStandardMaterial({ color: 0xff8a3d }));
    nose.rotation.x = -Math.PI / 2;
    nose.position.z = -0.22;
    const earGeo = new THREE.SphereGeometry(0.07, 12, 8);
    const earL = new THREE.Mesh(earGeo, new THREE.MeshStandardMaterial({ color: 0x3fa7ff }));
    earL.position.x = -0.17;
    const earR = new THREE.Mesh(earGeo, new THREE.MeshStandardMaterial({ color: 0xff5c7a }));
    earR.position.x = 0.17;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.6, 8), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    post.position.y = -0.8;
    this.listenerMarker.add(head, nose, earL, earR, post);
    this.listenerMarker.position.set(0, 1.6, 0);
    this.listenerMarker.visible = false;
    this.scene.add(this.listenerMarker);

    this.rangeRing = new THREE.Mesh(new THREE.RingGeometry(0.98, 1.02, 96), new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
    this.rangeRing.rotation.x = -Math.PI / 2;
    this.rangeRing.position.y = 0.03;
    this.rangeRing.visible = false;
    this.scene.add(this.rangeRing);
    this.link = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.25, gapSize: 0.15 }));
    this.link.visible = false;
    this.scene.add(this.link);

    this.scene.add(this.actor);
    this.camera.add(engine.listener);
    this.scene.add(this.camera);

    this.ready = this.loadMannequin();
    new ResizeObserver(() => this.resize(host)).observe(host);
    this.resize(host);
    this.renderer.setAnimationLoop(() => this.frame());
  }

  private resize(host: HTMLElement): void {
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private async loadMannequin(): Promise<void> {
    const gltf = await new GLTFLoader().loadAsync('/models/AnimationLibrary_Godot_Standard.gltf');
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.frustumCulled = false;
      }
      if (/foot/i.test(o.name) && (o as THREE.Bone).isBone) this.feet.push({ bone: o, down: true, min: Infinity, max: -Infinity, last: 0 });
    });
    this.actor.add(gltf.scene);
    this.mixer = new THREE.AnimationMixer(gltf.scene);
    for (const c of gltf.animations) this.clips.set(c.name, c);
    this.mixer.addEventListener('finished', () => this.play(this.baseAnim()));
    this.play(this.baseAnim());
  }

  private baseAnim(): string {
    if (this.motion === 'idle') return 'Idle_Loop';
    return this.speed > 2.4 ? 'Jog_Fwd_Loop' : 'Walk_Loop';
  }

  play(name: string, restart = false): void {
    if (!this.mixer) return;
    const clip = this.clips.get(name);
    if (!clip || (name === this.currentName && !restart)) return;
    const loop = /Loop|Idle/.test(name);
    const action = this.mixer.clipAction(clip);
    action.reset();
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = true;
    action.fadeIn(0.12).play();
    if (this.current && this.current !== action) this.current.fadeOut(0.12);
    this.current = action;
    this.currentName = name;
    this.feet.forEach((f) => {
      f.min = Infinity;
      f.max = -Infinity;
    });
  }

  setSurface(name: string): void {
    const s = SURFACES[name] ?? SURFACES.grass;
    this.groundMat.color.setHex(s.color);
    this.groundMat.roughness = s.rough;
  }

  setListenerMode(mode: ListenerMode): void {
    const l = this.engine.listener;
    l.removeFromParent();
    (mode === 'camera' ? this.camera : this.listenerMarker).add(l);
    this.listenerMarker.visible = mode === 'marker';
    this.rangeRing.visible = mode === 'marker';
    this.link.visible = mode === 'marker';
  }

  setMotion(m: Motion): void {
    this.motion = m;
    this.dist = 0;
    this.angle = 0;
    if (m === 'idle') {
      this.actor.position.set(0, 0, 0);
      this.actor.rotation.y = 0;
    }
    this.play(this.baseAnim());
  }

  setView(view: 'orbit' | 'top' | 'ear'): void {
    if (view === 'top') {
      this.camera.position.set(0, 16, 0.01);
      this.controls.target.set(0, 0, 0);
    } else if (view === 'ear') {
      this.camera.position.set(0, 2.4, 3.2);
      this.controls.target.set(0, 1.4, -3);
    } else {
      this.camera.position.set(3.2, 2.2, 5.2);
      this.controls.target.set(0, 1, 0);
    }
  }

  /** Expanding ring where a sound was emitted, so every trigger is visible as well as audible. */
  pulse(color: number, at?: THREE.Vector3, size = 1.6): void {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.copy(at ?? this.actor.position);
    mesh.position.y = 0.04;
    this.scene.add(mesh);
    this.pulses.push({ mesh, age: 0, life: 0.7, size });
  }

  distance(): number {
    return this.actor.position.distanceTo(new THREE.Vector3(0, 0, 0));
  }

  /** Signed pan estimate (−1 left … +1 right) of the actor relative to the active listener. */
  pan(): number {
    const l = this.engine.listener;
    const local = l.worldToLocal(this.actor.getWorldPosition(new THREE.Vector3()).setY(l.getWorldPosition(new THREE.Vector3()).y));
    const len = Math.hypot(local.x, local.z) || 1;
    return local.x / len;
  }

  private frame(): void {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.dist += dt * this.speed;
    this.angle += (dt * this.speed) / this.radius;
    const a = this.actor;
    const prev = a.position.clone();
    if (this.motion === 'circle') {
      a.position.set(Math.sin(this.angle) * this.radius, 0, -Math.cos(this.angle) * this.radius);
    } else if (this.motion === 'flyby') {
      const span = 12;
      const ph = (this.dist % (span * 4)) / (span * 4);
      const x = ph < 0.5 ? -span + ph * 4 * span : span - (ph - 0.5) * 4 * span;
      a.position.set(x, 0, -Math.min(this.radius, 3));
    } else if (this.motion === 'approach') {
      const far = 18;
      const lap = (far - 1) * 2;
      const ph = (this.dist % lap) / lap;
      const d = ph < 0.5 ? far - ph * 2 * (far - 1) : 1 + (ph - 0.5) * 2 * (far - 1);
      a.position.set(0, 0, -d);
    }
    if (this.motion !== 'idle') {
      const dir = a.position.clone().sub(prev);
      if (dir.lengthSq() > 1e-8) a.rotation.y = Math.atan2(dir.x, dir.z);
    }

    this.mixer?.update(dt);
    this.detectSteps();

    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.age += dt;
      const k = p.age / p.life;
      p.mesh.scale.setScalar(0.2 + k * p.size);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
      if (k >= 1) {
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        this.pulses.splice(i, 1);
      }
    }

    if (this.link.visible) {
      const pos = this.link.geometry.attributes.position as THREE.BufferAttribute;
      pos.setXYZ(0, 0, 0.05, 0);
      pos.setXYZ(1, a.position.x, 0.05, a.position.z);
      pos.needsUpdate = true;
      this.link.computeLineDistances();
      this.rangeRing.scale.setScalar(this.engine.refDistance);
    }

    this.onFrame?.(dt);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  /** Foot-plant detection from the animated foot bones: fire when a foot drops into the low quarter of its range. */
  private detectSteps(): void {
    if (!/Walk|Jog|Sprint/.test(this.currentName)) return;
    const now = performance.now();
    const v = new THREE.Vector3();
    for (const f of this.feet) {
      const y = f.bone.getWorldPosition(v).y;
      f.min = Math.min(f.min, y);
      f.max = Math.max(f.max, y);
      const range = f.max - f.min;
      if (range < 0.03) continue;
      const down = y < f.min + range * 0.25;
      if (down && !f.down && now - f.last > 180) {
        f.last = now;
        this.onStep?.(f.bone);
      }
      f.down = down;
    }
  }
}
