import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { G } from './glsl';
import type { PostPipeline } from './post';

export type StageName = 'day' | 'dusk' | 'moonlit' | 'studio';
interface Preset { top: string; horizon: string; ground: string; sun: string; sunI: number; hemi: number; body: number; bloom: number; stars: number }
const PRESETS: Record<StageName, Preset> = {
  // bright by default: both reference games stage most of their magic in daylight or under a luminous sky
  day:     { top: '#3f8fe8', horizon: '#cfe9ff', ground: '#cfd6c4', sun: '#fff1d6', sunI: 2.4, hemi: 1.5, body: 0.85, bloom: 0.36, stars: 0 },
  dusk:    { top: '#5a4fb8', horizon: '#ffc39a', ground: '#c9b3a8', sun: '#ffb27a', sunI: 2.0, hemi: 1.1, body: 0.7, bloom: 0.5, stars: 0.15 },
  moonlit: { top: '#16306e', horizon: '#6f8fd6', ground: '#8794b8', sun: '#bcd2ff', sunI: 1.3, hemi: 0.8, body: 0.45, bloom: 0.7, stars: 1 },
  studio:  { top: '#20222b', horizon: '#3a3d4a', ground: '#6a6d78', sun: '#ffffff', sunI: 1.2, hemi: 0.6, body: 0.3, bloom: 0.9, stars: 0 },
};

function pavingTexture(): THREE.Texture {
  const S = 1024, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#8f9488'; g.fillRect(0, 0, S, S);
  const rnd = (i: number) => { const x = Math.sin(i * 127.1) * 43758.5453; return x - Math.floor(x); };
  // concentric rings of stone slabs
  let k = 0;
  for (let ring = 12; ring >= 0; ring--) {
    const r0 = (ring / 13) * S * 0.5, r1 = ((ring + 1) / 13) * S * 0.5;
    const n = ring === 0 ? 1 : 6 + ring * 5;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2 + ring * 0.37, a1 = ((i + 1) / n) * Math.PI * 2 + ring * 0.37;
      const v = 205 + Math.floor(rnd(k++) * 40);
      g.fillStyle = `rgb(${v},${v},${v - 6})`;
      g.beginPath(); g.arc(S / 2, S / 2, r1, a0, a1); g.arc(S / 2, S / 2, r0, a1, a0, true); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(120,126,112,0.8)'; g.lineWidth = 2; g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** Neutral presentation stage: gradient sky, paved court on grass, a few standing stones, sun + hemisphere light, mannequin. */
export class Stage {
  readonly group = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  readonly sunDisc: THREE.Mesh;
  readonly fxLight: THREE.PointLight;
  dummy: THREE.Object3D | null = null;
  private hemi: THREE.HemisphereLight;
  private sky: THREE.ShaderMaterial;
  private court: THREE.MeshStandardMaterial;
  private grass: THREE.MeshStandardMaterial;
  private stones: THREE.MeshStandardMaterial;
  private mixer: THREE.AnimationMixer | null = null;
  current: StageName = 'day';

  constructor(private post: PostPipeline) {
    this.sky = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uStars: { value: 0 }, uNoise: G.uNoise, uTime: G.uTime },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform vec3 uTop, uHorizon; uniform float uStars, uTime; uniform sampler2D uNoise; varying vec3 vD;
        void main(){
          vec3 d = normalize(vD);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 c = mix(uHorizon, uTop, pow(h, 0.55));
          // soft painted cloud bands near the horizon
          vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 * 3.0 + uTime * 0.002, d.y * 2.2);
          float cl = texture2D(uNoise, uv).r * texture2D(uNoise, uv * 2.3 + 0.3).r;
          cl = smoothstep(0.22, 0.5, cl) * smoothstep(0.0, 0.12, d.y) * smoothstep(0.75, 0.2, d.y);
          c = mix(c, mix(uHorizon, vec3(1.0), 0.6), cl * 0.7);
          vec2 sp = d.xz / (abs(d.y) + 0.35) * 40.0;
          vec2 id = floor(sp); vec2 f = fract(sp) - 0.5;
          float r = fract(sin(dot(id, vec2(127.1, 311.7))) * 43758.5453);
          c += vec3(0.8, 0.9, 1.0) * step(0.93, r) * smoothstep(0.12, 0.0, length(f)) * uStars * step(0.0, d.y) * 1.6;
          c = mix(c, uHorizon * 0.9, smoothstep(0.0, -0.3, d.y));
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 16), this.sky);
    dome.renderOrder = -10;
    this.group.add(dome);

    this.court = new THREE.MeshStandardMaterial({ map: pavingTexture(), roughness: 0.85, metalness: 0 });
    const court = new THREE.Mesh(new THREE.CircleGeometry(11, 96), this.court);
    court.rotation.x = -Math.PI / 2; court.receiveShadow = true;
    this.group.add(court);
    this.grass = new THREE.MeshStandardMaterial({ color: '#7fb86a', roughness: 1 });
    const grass = new THREE.Mesh(new THREE.CircleGeometry(170, 64), this.grass);
    grass.rotation.x = -Math.PI / 2; grass.position.y = -0.02;
    this.group.add(grass);

    this.stones = new THREE.MeshStandardMaterial({ color: '#d9d4c6', roughness: 0.9 });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.5, h = 3 + (i % 3) * 1.4;
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, h, 7), this.stones);
      s.position.set(Math.cos(a) * 13, h / 2, Math.sin(a) * 13 - 2);
      s.castShadow = true;
      this.group.add(s);
    }

    this.hemi = new THREE.HemisphereLight('#ffffff', '#8aa27a', 1);
    this.sun = new THREE.DirectionalLight('#ffffff', 2);
    this.sun.position.set(-14, 18, -22);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera; sc.left = sc.bottom = -14; sc.right = sc.top = 14; sc.far = 80;
    this.sun.shadow.bias = -0.002;
    this.fxLight = new THREE.PointLight('#ffffff', 0, 14, 1.6);
    this.fxLight.position.set(0, 1.5, 0);
    // HDR sun disc: the only > 1.0 thing in the sky, so it is what the light-shaft pass picks up
    this.sunDisc = new THREE.Mesh(new THREE.CircleGeometry(7, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 5.4, 4.2), depthWrite: false, fog: false }));
    this.sunDisc.position.copy(this.sun.position).multiplyScalar(6);
    this.sunDisc.lookAt(0, 0, 0); this.sunDisc.name = 'fx-sun-disc';
    this.sunDisc.visible = false;
    this.group.add(this.hemi, this.sun, this.fxLight, this.sunDisc);
    this.set('day');
  }

  set(name: StageName): void {
    const p = PRESETS[name];
    this.current = name;
    (this.sky.uniforms.uTop.value as THREE.Color).set(p.top);
    (this.sky.uniforms.uHorizon.value as THREE.Color).set(p.horizon);
    this.sky.uniforms.uStars.value = p.stars;
    this.court.color.set(p.ground);
    this.grass.color.set(name === 'day' ? '#86c26e' : name === 'dusk' ? '#8a9a6a' : name === 'moonlit' ? '#3f6a78' : '#3c3f48');
    this.stones.color.set(p.ground).lerp(new THREE.Color('#ffffff'), 0.3);
    this.sun.color.set(p.sun); this.sun.intensity = p.sunI;
    this.hemi.color.set(p.horizon); this.hemi.groundColor.set(p.ground); this.hemi.intensity = p.hemi;
    G.uBody.value = p.body;
    this.post.bloomStrength = p.bloom;
  }

  /** Loads the repo's CC0 mannequin and plays its idle clip. */
  async loadDummy(url: string): Promise<THREE.Object3D | null> {
    try {
      const gltf = await new GLTFLoader().loadAsync(url);
      const root = gltf.scene;
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = true; m.frustumCulled = false;
          m.material = new THREE.MeshStandardMaterial({ color: '#e9e4da', roughness: 0.7 });
        }
      });
      // normalise to 1.8 units tall, feet on the origin
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root);
      const k = 1.8 / Math.max(box.max.y - box.min.y, 1e-3);
      root.scale.multiplyScalar(k);
      root.position.set(-(box.min.x + box.max.x) * 0.5 * k, -box.min.y * k, -(box.min.z + box.max.z) * 0.5 * k);
      const clip = gltf.animations.find((c) => /^idle(_loop)?$/i.test(c.name)) ?? gltf.animations.find((c) => /idle/i.test(c.name)) ?? gltf.animations[0];
      if (clip) { this.mixer = new THREE.AnimationMixer(root); this.mixer.clipAction(clip).play(); }
      this.dummy = root;
      this.group.add(root);
      return root;
    } catch (e) {
      console.warn('mannequin failed to load', e);
      return null;
    }
  }

  update(dt: number): void {
    this.mixer?.update(dt);
    // effects set the light each frame they want it; otherwise it decays
    this.fxLight.intensity *= Math.exp(-dt * 6);
  }
}
