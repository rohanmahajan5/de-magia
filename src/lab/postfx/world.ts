// Test scene for the postfx lab: mannequin, plaza, columns, emissive "magic" props and distant
// scenery, plus the lighting options (HDRI/IBL, sun, shadow techniques incl. cascaded shadow maps).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { CSM } from 'three/addons/csm/CSM.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export type EnvName = 'day' | 'sunset' | 'night' | 'none';
export type ShadowMode = 'off' | 'basic' | 'pcfsoft' | 'vsm' | 'csm';

interface EnvCfg { file?: string; sun: number; sunI: number; fog: number; fogSun: number; envI: number; bgI: number; minElev: number }
export const ENVS: Record<EnvName, EnvCfg> = {
  day: { file: 'kloofendal_48d_partly_cloudy_puresky_1k.hdr', sun: 0xfff1d6, sunI: 3.4, fog: 0xa8d0ff, fogSun: 0xfff3d0, envI: 0.85, bgI: 0.9, minElev: 32 },
  sunset: { file: 'venice_sunset_1k.hdr', sun: 0xffb866, sunI: 3.6, fog: 0xe8b678, fogSun: 0xffd890, envI: 1.0, bgI: 1.1, minElev: 27 },
  night: { file: 'moonless_golf_1k.hdr', sun: 0x8fb4ff, sunI: 1.6, fog: 0x1c3a8a, fogSun: 0x5c8cff, envI: 2.2, bgI: 1.6, minElev: 35 },
  none: { sun: 0xffffff, sunI: 3.0, fog: 0xbfd4e6, fogSun: 0xffffff, envI: 0, bgI: 1, minElev: 40 },
};

const SUN_AZIMUTH = new THREE.Vector2(-0.85, -0.5);

export const ANIMS = ['Spell_Simple_Idle_Loop', 'Idle_Loop', 'Sword_Attack', 'Sword_Idle', 'Punch_Jab', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Roll', 'Dance_Loop'];

export interface LightState {
  env: EnvName; background: boolean; envIntensity: number; sun: boolean; sunIntensity: number;
  shadows: ShadowMode; magicLights: boolean; hemisphere: boolean; sceneFog: boolean; anim: string; animSpeed: number;
}

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const texLoader = new THREE.TextureLoader().setPath('/postfx/tex/');
/** Poly Haven PBR set: diffuse + GL normal + packed AO/roughness/metalness. */
function pbr(name: string, repeat: number, extra: THREE.MeshStandardMaterialParameters = {}) {
  const load = (kind: string, srgb = false) => {
    const t = texLoader.load(`${name}_${kind}_1k.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const arm = extra.aoMap === null ? null : load('arm');
  return new THREE.MeshStandardMaterial({ map: extra.map === null ? null : load('diff', true), normalMap: load('nor'), roughnessMap: arm, aoMap: arm, roughness: 1, ...extra, ...(extra.map === null ? { map: null } : {}) });
}

function sigilTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.translate(256, 256);
  g.strokeStyle = '#fff';
  g.lineWidth = 6;
  for (const rad of [240, 200, 120]) { g.beginPath(); g.arc(0, 0, rad, 0, Math.PI * 2); g.stroke(); }
  g.lineWidth = 4;
  for (let k = 0; k < 2; k++) {
    g.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + k * Math.PI - Math.PI / 2;
      g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * 200, Math.sin(a) * 200);
    }
    g.closePath(); g.stroke();
  }
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    g.beginPath(); g.moveTo(Math.cos(a) * 206, Math.sin(a) * 206); g.lineTo(Math.cos(a) * 234, Math.sin(a) * 234); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class World {
  scene = new THREE.Scene();
  sun = new THREE.DirectionalLight(0xffffff, 3);
  sunDir = new THREE.Vector3(0.4, 0.7, 0.3).normalize();
  sunMesh: THREE.Mesh;
  hemi = new THREE.HemisphereLight(0xcfe4ff, 0x6a8f4a, 1.2);
  magic: { mesh: THREE.Mesh; light: THREE.PointLight; base: THREE.Vector3; phase: number }[] = [];
  sigil!: THREE.Mesh;
  mannequins: THREE.Object3D[] = [];
  outlineTargets: THREE.Object3D[] = [];
  reflective: THREE.Mesh[] = [];
  focus = new THREE.Vector3(0, 1.1, 0);
  fogColor = new THREE.Color();
  fogSunColor = new THREE.Color();
  private mixers: THREE.AnimationMixer[] = [];
  private clips: THREE.AnimationClip[] = [];
  private mainAction?: THREE.AnimationAction;
  private csm?: CSM;
  private hdr = new Map<string, { tex: THREE.DataTexture; dir: THREE.Vector3 }>();
  private t = 0;

  constructor(private renderer: THREE.WebGLRenderer, private camera: THREE.PerspectiveCamera, public state: LightState) {
    const s = this.scene;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -22; sc.right = sc.top = 22; sc.near = 1; sc.far = 140;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    s.add(this.sun, this.sun.target, this.hemi);
    this.sunMesh = new THREE.Mesh(new THREE.SphereGeometry(5, 24, 16), new THREE.MeshBasicMaterial({ color: 0xfff2c8, transparent: true, depthWrite: false, fog: false }));
    this.sunMesh.visible = new URLSearchParams(location.search).has('sunmesh');
    s.add(this.sunMesh);
    this.buildProps();
  }

  private std(o: THREE.MeshStandardMaterialParameters) { return new THREE.MeshStandardMaterial(o); }

  private add(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, cast = true) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    this.scene.add(m);
    return m;
  }

  private buildProps() {
    const grass = pbr('leafy_grass', 150, { color: 0x62b548, map: null });
    const g = this.add(new THREE.PlaneGeometry(600, 600), grass, 0, 0, 0, false);
    g.rotation.x = -Math.PI / 2;

    const plazaMat = pbr('marble_tiles', 4, { color: 0xfff4e2, normalScale: new THREE.Vector2(0.6, 0.6) });
    const plaza = this.add(new THREE.CylinderGeometry(9.5, 9.8, 0.3, 64), plazaMat, 0, -0.05, 0, false);
    plaza.name = 'plaza';
    this.add(new THREE.CylinderGeometry(10.6, 10.9, 0.14, 64), plazaMat, 0, -0.06, 0, false);

    // Polished pool: the surface screen-space reflections are judged on.
    const inlay = this.add(new THREE.CylinderGeometry(2.3, 2.3, 0.04, 64), this.std({ color: 0x1d3a6e, roughness: 0.05, metalness: 0.8 }), -3.3, 0.105, 3.4, false);
    this.reflective.push(inlay);
    const rim = this.add(new THREE.TorusGeometry(2.35, 0.09, 10, 64), this.std({ color: 0xe8c66a, roughness: 0.3, metalness: 1 }), -3.3, 0.12, 3.4, false);
    rim.rotation.x = Math.PI / 2;

    const marble = pbr('marble_01', 1.5, { color: 0xf6f1e6, map: null, aoMap: null, roughness: 0.5, roughnessMap: null });
    const n = 10;
    for (let i = 0; i < n; i++) {
      if (i === 2 || i === 3) continue; // gap towards the default camera
      const a = (i / n) * Math.PI * 2;
      const x = Math.cos(a) * 8.2, z = Math.sin(a) * 8.2;
      this.add(new THREE.CylinderGeometry(0.42, 0.5, 6, 20), marble, x, 3.1, z);
      this.add(new THREE.BoxGeometry(1.3, 0.35, 1.3), marble, x, 6.25, z);
      this.add(new THREE.BoxGeometry(1.4, 0.3, 1.4), marble, x, 0.25, z);
    }
    for (let i = 4; i < n - 1; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const p0 = new THREE.Vector3(Math.cos(a0) * 8.2, 6.7, Math.sin(a0) * 8.2);
      const p1 = new THREE.Vector3(Math.cos(a1) * 8.2, 6.7, Math.sin(a1) * 8.2);
      const lintel = this.add(new THREE.BoxGeometry(p0.distanceTo(p1) + 1.2, 0.55, 1.1), marble, (p0.x + p1.x) / 2, 6.7, (p0.z + p1.z) / 2);
      lintel.rotation.y = -Math.atan2(p1.z - p0.z, p1.x - p0.x);
    }

    // Pergola over the back half: slats for the sun to cut into shafts (god rays, volumetric fog, shadow stripes).
    // Wide slabs with narrow gaps: volumetric shafts only read when most of the air is in shadow.
    const roof = marble.clone();
    roof.side = THREE.DoubleSide;
    for (const rad of [1.6, 2.9, 4.2, 5.5, 6.8]) {
      const slab = this.add(new THREE.RingGeometry(rad, rad + 1.0, 48, 1, 0, Math.PI), roof, 0, 6.75, 0);
      slab.rotation.set(-Math.PI / 2, 0, -(4 / n) * Math.PI * 2 - Math.PI);
    }
    for (let i = 4; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const beam = this.add(new THREE.BoxGeometry(5.2, 0.3, 0.3), marble, Math.cos(a) * 5.6, 6.75, Math.sin(a) * 5.6);
      beam.rotation.y = -a;
    }

    // Material probes for IBL: chrome, gold, rough dielectric.
    const ped = this.std({ color: 0xd8cfbd, roughness: 0.8 });
    const probes: [THREE.Material, number][] = [
      [this.std({ color: 0xffffff, roughness: 0.03, metalness: 1 }), -1.3],
      [this.std({ color: 0xffc45a, roughness: 0.25, metalness: 1 }), 0],
      [this.std({ color: 0xd8453a, roughness: 0.6 }), 1.3],
    ];
    for (const [m, dz] of probes) {
      this.add(new THREE.BoxGeometry(0.7, 0.8, 0.7), ped, 5.6, 0.5, 2.6 + dz);
      const sph = this.add(new THREE.SphereGeometry(0.45, 48, 32), m, 5.6, 1.35, 2.6 + dz);
      this.reflective.push(sph);
    }

    // Emissive "magic": glintstone-blue crystals, gold sigil, three floating orbs with point lights.
    const crystal = this.std({ color: 0x2a6cff, emissive: 0x3aa0ff, emissiveIntensity: 2.2, roughness: 0.15, metalness: 0.1, flatShading: true });
    const r = rng(11);
    for (let i = 0; i < 9; i++) {
      const h = 0.8 + r() * 1.8;
      const c = this.add(new THREE.ConeGeometry(0.18 + r() * 0.22, h, 5), crystal, -5.6 + (r() - 0.5) * 1.6, h / 2 + 0.1, 0.4 + (r() - 0.5) * 1.6);
      c.rotation.set((r() - 0.5) * 0.7, r() * 3, (r() - 0.5) * 0.7);
    }
    const sigilMat = new THREE.MeshBasicMaterial({ map: sigilTexture(), color: new THREE.Color(3.2, 2.2, 0.7), transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.sigil = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), sigilMat);
    this.sigil.position.set(0, 1.9, -1.6);
    this.scene.add(this.sigil);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.03, 8, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.4, 4.0), toneMapped: false }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.16;
    this.scene.add(ring);

    const orbs: [number, number, number, number][] = [[0x48b8ff, -2.2, 2.0, 1.2], [0xffc24a, 2.3, 2.4, -0.6], [0xb46cff, 0.4, 3.0, -3.4]];
    orbs.forEach(([col, x, y, z], i) => {
      const c = new THREE.Color(col);
      const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 3), new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(5), toneMapped: false }));
      const light = new THREE.PointLight(col, 26, 14, 2);
      mesh.add(light);
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      this.magic.push({ mesh, light, base: mesh.position.clone(), phase: i * 2.1 });
    });

    // Distant scenery so cascaded shadows, fog and depth of field have range to work with.
    const rr = rng(3);
    const leaves = [0x58b84a, 0x7fcf52, 0x3f9a58, 0xf2a0c8, 0xb48cf0].map((color) => this.std({ color, roughness: 0.85, flatShading: true }));
    const trunk = this.std({ color: 0x7a5a3c, roughness: 0.9 });
    const blob = new THREE.IcosahedronGeometry(1, 1);
    for (let i = 0; i < 70; i++) {
      const a = rr() * Math.PI * 2, d = 15 + rr() * 150;
      const x = Math.cos(a) * d, z = Math.sin(a) * d, h = 3 + rr() * 4;
      this.add(new THREE.CylinderGeometry(0.16, 0.3, h, 7), trunk, x, h / 2, z);
      const mat = leaves[rr() < 0.72 ? Math.floor(rr() * 3) : 3 + Math.floor(rr() * 2)];
      for (let k = 0; k < 4; k++) {
        const f = this.add(blob, mat, x + (rr() - 0.5) * 2.2, h + (rr() - 0.3) * 1.6, z + (rr() - 0.5) * 2.2);
        f.scale.set(1.3 + rr(), 1 + rr() * 0.8, 1.3 + rr());
        f.rotation.set(rr() * 3, rr() * 3, rr() * 3);
      }
    }
    for (let i = 0; i < 14; i++) {
      const z = -16 - i * 9;
      for (const sx of [-5, 5]) this.add(new THREE.CylinderGeometry(0.5, 0.6, 7, 16), marble, sx, 3.5, z);
    }
    const stone = this.std({ color: 0xcfc6b4, roughness: 0.85 });
    for (let i = 0; i < 12; i++) {
      const a = rr() * Math.PI * 2, d = 30 + rr() * 90, h = 4 + rr() * 16;
      this.add(new THREE.BoxGeometry(4 + rr() * 6, h, 4 + rr() * 6), stone, Math.cos(a) * d, h / 2, Math.sin(a) * d);
    }
  }

  async load(onStatus: (s: string) => void) {
    onStatus('loading HDRIs and mannequin…');
    const rgbe = new RGBELoader().setPath('/postfx/hdri/');
    const jobs: Promise<unknown>[] = [];
    for (const cfg of Object.values(ENVS)) {
      if (!cfg.file) continue;
      jobs.push(rgbe.loadAsync(cfg.file).then((tex) => {
        tex.mapping = THREE.EquirectangularReflectionMapping;
        this.hdr.set(cfg.file!, { tex, dir: brightestDirection(tex) });
      }));
    }
    jobs.push(new GLTFLoader().loadAsync('/models/AnimationLibrary_Godot_Standard.gltf').then((gltf) => {
      this.clips = gltf.animations;
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const scale = 1.78 / (box.max.y - box.min.y);
      const place = (o: THREE.Object3D, x: number, z: number, ry: number, clip: string, main = false) => {
        o.scale.setScalar(scale);
        o.position.set(x, 0.12, z);
        o.rotation.y = ry;
        o.traverse((c) => {
          const m = c as THREE.Mesh;
          if (m.isMesh) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; }
        });
        this.scene.add(o);
        this.mannequins.push(o);
        const mixer = new THREE.AnimationMixer(o);
        this.mixers.push(mixer);
        const a = mixer.clipAction(THREE.AnimationClip.findByName(this.clips, clip) ?? this.clips[0]);
        a.play();
        if (main) this.mainAction = a;
      };
      place(gltf.scene, 0, 0, 0.5, this.state.anim, true);
      this.outlineTargets.push(gltf.scene);
      place(SkeletonUtils.clone(gltf.scene), 3.2, -4.6, -0.3, 'Sword_Idle');
      place(SkeletonUtils.clone(gltf.scene), 2.5, -24, 0, 'Idle_Loop');
    }));
    const gl = new GLTFLoader().setPath('/postfx/models/');
    const prop = (file: string, height: number, spots: [number, number, number][]) =>
      gl.loadAsync(file).then((g) => {
        const box = new THREE.Box3().setFromObject(g.scene);
        const k = height / (box.max.y - box.min.y);
        g.scene.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) m.castShadow = m.receiveShadow = true; });
        spots.forEach(([x, z, ry], i) => {
          const o = i ? g.scene.clone() : g.scene;
          o.scale.setScalar(k * (1 + i * 0.25));
          o.position.set(x, 0.1 - box.min.y * k, z);
          o.rotation.y = ry;
          this.scene.add(o);
        });
      });
    jobs.push(prop('gothic_statue/gothic_statue.gltf', 3.4, [[-2.6, -6.2, 0.6]]));
    jobs.push(prop('boulder_01/boulder_01.gltf', 2.2, [[10.5, -9.5, 0.4], [-12.5, -3.5, 2.2]]));
    await Promise.all(jobs);
    this.apply();
  }

  setAnim(name: string) {
    const mixer = this.mixers[0];
    const clip = THREE.AnimationClip.findByName(this.clips, name);
    if (!mixer || !clip) return;
    const next = mixer.clipAction(clip);
    if (this.mainAction && this.mainAction !== next) this.mainAction.fadeOut(0.2);
    next.reset().fadeIn(0.2).play();
    this.mainAction = next;
  }

  private materials() {
    const set = new Set<THREE.Material>();
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (Array.isArray(m)) m.forEach((x) => set.add(x)); else if (m) set.add(m);
    });
    return set;
  }

  /** Apply the whole lighting state (cheap enough to redo on every GUI change). */
  apply() {
    const st = this.state, cfg = ENVS[st.env], s = this.scene;
    const hdr = cfg.file ? this.hdr.get(cfg.file) : undefined;
    s.environment = hdr?.tex ?? null;
    s.environmentIntensity = cfg.envI * st.envIntensity;
    s.background = hdr && st.background ? hdr.tex : new THREE.Color(st.env === 'none' ? 0x9fc4ee : cfg.fog);
    s.backgroundIntensity = cfg.bgI;
    // Turn the HDRI so its sun sits back-left of the plaza: shadows fall towards the default camera and the
    // character is rim-lit, as in the daytime combat references.
    let rot = 0;
    if (hdr) rot = Math.atan2(hdr.dir.z, hdr.dir.x) - Math.atan2(SUN_AZIMUTH.y, SUN_AZIMUTH.x);
    s.backgroundRotation.set(0, rot, 0);
    s.environmentRotation.set(0, rot, 0);
    this.fogColor.set(cfg.fog);
    this.fogSunColor.set(cfg.fogSun);

    // Sun follows the brightest texel of the HDRI so shadows agree with the sky.
    const d = new THREE.Vector3(SUN_AZIMUTH.x, 0, SUN_AZIMUTH.y).normalize();
    const elev = hdr ? Math.asin(hdr.dir.y) : 0.85;
    d.multiplyScalar(Math.cos(elev)).setY(Math.sin(elev));
    const minY = Math.sin((cfg.minElev * Math.PI) / 180);
    if (d.y < minY) { d.y = minY; }
    this.sunDir.copy(d.normalize());
    this.sun.position.copy(this.sunDir).multiplyScalar(60);
    this.sun.target.position.set(0, 0, 0);
    this.sun.color.set(cfg.sun);
    this.sunMesh.position.copy(this.sunDir).multiplyScalar(260);
    (this.sunMesh.material as THREE.MeshBasicMaterial).color.set(cfg.sun);

    this.hemi.visible = st.hemisphere || st.env === 'none';
    this.hemi.intensity = st.env === 'none' ? 1.6 : 0.6;
    for (const m of this.magic) m.light.visible = st.magicLights;
    s.fog = st.sceneFog ? new THREE.FogExp2(cfg.fog, 0.012) : null;

    // Shadows.
    const r = this.renderer;
    const useCsm = st.shadows === 'csm' && st.sun;
    const type = st.shadows === 'basic' ? THREE.BasicShadowMap : st.shadows === 'vsm' ? THREE.VSMShadowMap : THREE.PCFSoftShadowMap;
    if (r.shadowMap.type !== type) {
      r.shadowMap.type = type;
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
      this.materials().forEach((m) => (m.needsUpdate = true));
    }
    r.shadowMap.enabled = st.shadows !== 'off';
    this.sun.shadow.radius = st.shadows === 'vsm' ? 6 : 2;
    this.sun.shadow.blurSamples = 12;
    if (this.csm && !useCsm) {
      this.csm.remove();
      this.csm.dispose();
      this.csm = undefined;
    }
    if (!this.csm && useCsm) {
      this.csm = new CSM({ maxFar: 180, cascades: 4, mode: 'practical', parent: s, shadowMapSize: 2048, lightDirection: this.sunDir.clone().negate(), camera: this.camera, lightIntensity: 1, lightMargin: 120 });
      this.csm.fade = true;
      this.materials().forEach((m) => { if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) this.csm!.setupMaterial(m); });
    }
    if (this.csm) {
      this.csm.lightDirection.copy(this.sunDir).negate();
      for (const l of this.csm.lights) { l.color.set(cfg.sun); l.intensity = cfg.sunI * st.sunIntensity; l.shadow.bias = -0.0003; l.shadow.normalBias = 0.04; }
      this.csm.updateFrustums();
    }
    this.sun.visible = st.sun && !this.csm;
    this.sun.intensity = cfg.sunI * st.sunIntensity;
    this.sun.castShadow = st.shadows !== 'off';
  }

  get usingCsm() { return !!this.csm; }

  update(dt: number) {
    this.t += dt;
    for (const m of this.mixers) m.update(dt * this.state.animSpeed);
    for (const m of this.magic) {
      m.mesh.position.y = m.base.y + Math.sin(this.t * 1.3 + m.phase) * 0.25;
      m.mesh.position.x = m.base.x + Math.cos(this.t * 0.7 + m.phase) * 0.35;
    }
    this.sigil.rotation.z = this.t * 0.35;
    this.csm?.update();
  }
}

/** Direction of the brightest texel of an equirectangular HDR texture (i.e. its sun). */
function brightestDirection(tex: THREE.DataTexture): THREE.Vector3 {
  const { width, height } = tex.image;
  const data = tex.image.data as unknown as ArrayLike<number>;
  const half = tex.type === THREE.HalfFloatType;
  let best = -1, bi = 0;
  for (let i = 0; i < width * height; i += 3) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const l = half ? THREE.DataUtils.fromHalfFloat(r) + THREE.DataUtils.fromHalfFloat(g) + THREE.DataUtils.fromHalfFloat(b) : r + g + b;
    if (l > best) { best = l; bi = i; }
  }
  const u = ((bi % width) + 0.5) / width;
  const row = (Math.floor(bi / width) + 0.5) / height;
  const v = tex.flipY ? 1 - row : row;
  const lat = (v - 0.5) * Math.PI, lon = (u - 0.5) * Math.PI * 2;
  return new THREE.Vector3(Math.cos(lon) * Math.cos(lat), Math.sin(lat), Math.sin(lon) * Math.cos(lat));
}
