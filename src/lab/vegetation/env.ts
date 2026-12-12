// Shared environment for the vegetation lab: palettes, wind/sun/fog uniforms, sky, ground, projected shadow mask.
// Sky and terrain here are deliberately minimal stand-ins (those are other work areas).
import * as THREE from 'three';

const U = <T>(value: T) => ({ value });
const C = (hex: number) => new THREE.Color(hex);

export interface LeafKind {
  shadow: { value: THREE.Color };
  mid: { value: THREE.Color };
  light: { value: THREE.Color };
  emissive: { value: THREE.Color };
}
const kind = (): LeafKind => ({ shadow: U(C(0)), mid: U(C(0)), light: U(C(0)), emissive: U(C(0)) });

export const leafKinds: Record<string, LeafKind> = {
  leaf: kind(), accent: kind(), conifer: kind(), blossom: kind(), erd: kind(),
};

export const shared = {
  uTime: U(0),
  uWindDir: U(new THREE.Vector2(0.86, 0.5)),
  uWindStrength: U(1.0),
  uSunDir: U(new THREE.Vector3(0.4, 0.8, 0.3).normalize()),
  uSunColor: U(C(0xffffff)),
  uFogColor: U(C(0xffffff)),
  uFogDensity: U(0.008),
  uShadowMap: U<THREE.Texture | null>(null),
  uShadowMatrix: U(new THREE.Matrix4()),
  uShadowStrength: U(0.55),
  uShadowTint: U(C(0x35507a)),
  uShadowPass: U(0),
  uGroundA: U(C(0)), uGroundB: U(C(0)),
  uGrassTipA: U(C(0)), uGrassTipB: U(C(0)), uGustTint: U(C(0)),
  uBark: U(C(0)),
  uSkyTop: U(C(0)), uSkyHorizon: U(C(0)),
};

type KindCols = [number, number, number, number?]; // shadow, mid, light, emissive
export interface Palette {
  label: string; ref: string;
  skyTop: number; skyHorizon: number; fog: number; fogDensity: number;
  sun: number; sunDir: [number, number, number]; shadowTint: number; shadowStrength: number;
  groundA: number; groundB: number; grassTipA: number; grassTipB: number; gust: number; bark: number;
  kinds: Record<string, KindCols>;
  hemiSky: number; hemiGround: number;
}

// Colours are sampled by eye from the reference frames listed in lab/vegetation/NOTES.md.
export const palettes: Record<string, Palette> = {
  meadow: {
    label: 'Meadow noon (Genshin, Mondstadt fields)', ref: 'G1,G2,G3',
    skyTop: 0x3f8fe6, skyHorizon: 0xcdeeff, fog: 0xbfe6ff, fogDensity: 0.006,
    sun: 0xfff6dc, sunDir: [0.45, 0.78, 0.42], shadowTint: 0x2f7a5e, shadowStrength: 0.6,
    groundA: 0x6cb436, groundB: 0x8fc93c, grassTipA: 0xb5e04a, grassTipB: 0xe0ee62, gust: 0xf6ffb0, bark: 0x8a6248,
    kinds: {
      leaf: [0x1c7a52, 0x44ac3c, 0xa6dc52],
      accent: [0xc8641c, 0xf2a22c, 0xffdc58],
      conifer: [0x14584c, 0x2c8a50, 0x7cc04c],
      blossom: [0x8a5cc8, 0xc49cf0, 0xf6dcff],
      erd: [0xb06a12, 0xf2c038, 0xfff3a0, 0x3a2a00],
    },
    hemiSky: 0xd8f0ff, hemiGround: 0x6fae4a,
  },
  altus: {
    label: 'Altus gold (Elden Ring, Altus Plateau)', ref: 'E3,E4,E5',
    skyTop: 0xc9a23a, skyHorizon: 0xfff0b0, fog: 0xf3dc98, fogDensity: 0.011,
    sun: 0xffe9a8, sunDir: [-0.5, 0.5, 0.55], shadowTint: 0x6a4a1c, shadowStrength: 0.55,
    groundA: 0x8a6a1e, groundB: 0xb08a24, grassTipA: 0xe8b838, grassTipB: 0xf8d85c, gust: 0xfff2a8, bark: 0x4a3a2c,
    kinds: {
      leaf: [0x9a3c0c, 0xe07a18, 0xffc03c],
      accent: [0xa8700e, 0xf0b828, 0xfff08a],
      conifer: [0x1e3a30, 0x33584a, 0x6a8a5c],
      blossom: [0xb04a2a, 0xf09a4a, 0xffe0a0],
      erd: [0xc88a14, 0xffd84a, 0xfffbc8, 0x6a4a00],
    },
    hemiSky: 0xfff0c0, hemiGround: 0x8a6a2a,
  },
  limgrave: {
    label: 'Limgrave green (Elden Ring, Limgrave)', ref: 'E1,E2',
    skyTop: 0x5c8aa6, skyHorizon: 0xe8e4b8, fog: 0xc8d8b8, fogDensity: 0.012,
    sun: 0xfff0c0, sunDir: [0.55, 0.6, -0.4], shadowTint: 0x23463c, shadowStrength: 0.62,
    groundA: 0x4a7a30, groundB: 0x6a9434, grassTipA: 0x9cc048, grassTipB: 0xd0d060, gust: 0xf0f0a0, bark: 0x54463a,
    kinds: {
      leaf: [0x1e5a34, 0x3e8a36, 0x9cc24a],
      accent: [0xa85a10, 0xe89a20, 0xffd860],
      conifer: [0x16403a, 0x2a6a48, 0x6a9e50],
      blossom: [0x7a4ab0, 0xb48ae0, 0xf0d8ff],
      erd: [0xc08a14, 0xffd44a, 0xfffac0, 0x5a4000],
    },
    hemiSky: 0xe0ecd8, hemiGround: 0x4a7a3a,
  },
  dusk: {
    label: 'Erdtree dusk (glow test)', ref: 'E3,E6',
    skyTop: 0x1c2a5c, skyHorizon: 0x9a6a9a, fog: 0x6a6490, fogDensity: 0.010,
    sun: 0xffc890, sunDir: [-0.7, 0.28, 0.3], shadowTint: 0x28305c, shadowStrength: 0.5,
    groundA: 0x3a5a48, groundB: 0x4a6e4a, grassTipA: 0x7aa860, grassTipB: 0xc8b870, gust: 0xffe8b0, bark: 0x3a3040,
    kinds: {
      leaf: [0x1c3e58, 0x347a5c, 0x9cc070],
      accent: [0x8a3a30, 0xe07a40, 0xffc070],
      conifer: [0x142c44, 0x24504c, 0x5a8a60],
      blossom: [0x5a3aa0, 0xa07ae8, 0xf0d0ff, 0x241848],
      erd: [0xd89a1c, 0xffe060, 0xffffd8, 0xa07810],
    },
    hemiSky: 0x8a90c8, hemiGround: 0x3a5a4a,
  },
};

export const GLSL_COMMON = /* glsl */ `
uniform float uTime; uniform vec2 uWindDir; uniform float uWindStrength;
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uFogColor; uniform float uFogDensity;
uniform sampler2D uShadowMap; uniform mat4 uShadowMatrix; uniform float uShadowStrength; uniform vec3 uShadowTint; uniform float uShadowPass;
uniform vec3 uGroundA; uniform vec3 uGroundB;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), f.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), f.x), f.y); }
// Travelling gust field, 0..1. Everything that sways samples this so trees, grass and flowers move together.
float gust(vec2 xz){ vec2 p = xz*0.05 - uWindDir*uTime*0.45; return vnoise(p)*0.65 + vnoise(p*2.9+7.3)*0.35; }
vec3 applyFog(vec3 c, float d){ float f = 1.0 - exp(-uFogDensity*uFogDensity*d*d); return mix(c, uFogColor, f); }
vec3 groundColor(vec2 xz){ float n = vnoise(xz*0.07)*0.6 + vnoise(xz*0.31+11.)*0.4; return mix(uGroundA, uGroundB, smoothstep(0.25,0.75,n)); }
// Projected silhouette mask (not a depth shadow map): 1 = lit, 0 = under a canopy.
float shadowAt(vec3 wp){
  vec4 s = uShadowMatrix * vec4(wp, 1.0); vec2 uv = s.xy*0.5+0.5;
  if(uv.x<0.||uv.x>1.||uv.y<0.||uv.y>1.) return 1.0;
  float e = 1.5/2048.; float m = texture2D(uShadowMap, uv).r*0.4;
  m += texture2D(uShadowMap, uv+vec2(e,e)).r*0.15 + texture2D(uShadowMap, uv+vec2(-e,e)).r*0.15;
  m += texture2D(uShadowMap, uv+vec2(e,-e)).r*0.15 + texture2D(uShadowMap, uv+vec2(-e,-e)).r*0.15;
  return mix(1.0, m, uShadowStrength);
}
vec3 shade(vec3 c, float lit){ return mix(c * mix(vec3(1.0), uShadowTint*2.2, 0.75), c, lit); }
`;

export function commonUniforms() {
  return {
    uTime: shared.uTime, uWindDir: shared.uWindDir, uWindStrength: shared.uWindStrength,
    uSunDir: shared.uSunDir, uSunColor: shared.uSunColor, uFogColor: shared.uFogColor, uFogDensity: shared.uFogDensity,
    uShadowMap: shared.uShadowMap, uShadowMatrix: shared.uShadowMatrix, uShadowStrength: shared.uShadowStrength,
    uShadowTint: shared.uShadowTint, uShadowPass: shared.uShadowPass, uGroundA: shared.uGroundA, uGroundB: shared.uGroundB,
  };
}

/** Gentle stand-in terrain: flat clearing in the middle, rolling further out. */
export function groundHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const k = THREE.MathUtils.smoothstep(r, 10, 45);
  return k * (2.2 * Math.sin(x * 0.045 + 0.5) * Math.cos(z * 0.04) + 0.9 * Math.sin(x * 0.11 + 1) * Math.sin(z * 0.09));
}

export class Environment {
  sky: THREE.Mesh; ground: THREE.Mesh; hemi: THREE.HemisphereLight; sun: THREE.DirectionalLight;
  shadowRT: THREE.WebGLRenderTarget; shadowCam: THREE.OrthographicCamera;
  private black = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide });
  palette!: Palette;

  constructor(public scene: THREE.Scene) {
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uSkyTop: shared.uSkyTop, uSkyHorizon: shared.uSkyHorizon, uSunDir: shared.uSunDir, uSunColor: shared.uSunColor },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0); }`,
      fragmentShader: `uniform vec3 uSkyTop, uSkyHorizon, uSunDir, uSunColor; varying vec3 vDir;
        void main(){ vec3 d = normalize(vDir); float h = pow(1.0 - clamp(d.y, 0.0, 1.0), 2.4);
          vec3 c = mix(uSkyTop, uSkyHorizon, h); float s = max(dot(d, uSunDir), 0.0);
          c += uSunColor * (pow(s, 6.0)*0.22 + pow(s, 400.0)*1.2); gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.sky.userData.noShadow = true; this.sky.renderOrder = -10; this.sky.frustumCulled = false;
    scene.add(this.sky);

    const g = new THREE.PlaneGeometry(400, 400, 200, 200); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, groundHeight(p.getX(i), p.getZ(i)));
    g.computeVertexNormals();
    this.ground = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: commonUniforms(),
      vertexShader: `varying vec3 vW; varying vec3 vN; void main(){ vW = (modelMatrix*vec4(position,1.)).xyz; vN = normal; gl_Position = projectionMatrix*viewMatrix*vec4(vW,1.); }`,
      fragmentShader: `${GLSL_COMMON} varying vec3 vW; varying vec3 vN;
        void main(){ vec3 c = groundColor(vW.xz) * 0.86; c *= 0.85 + 0.15*max(dot(normalize(vN), uSunDir), 0.0);
          c = shade(c, shadowAt(vW)); c = applyFog(c, distance(cameraPosition, vW)); gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.ground.userData.noShadow = true;
    scene.add(this.ground);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1.6);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.2);
    scene.add(this.hemi, this.sun);
    scene.fog = new THREE.FogExp2(0xffffff, 0.008);

    this.shadowRT = new THREE.WebGLRenderTarget(2048, 2048, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
    this.shadowCam = new THREE.OrthographicCamera(-48, 48, 48, -48, 1, 400);
    shared.uShadowMap.value = this.shadowRT.texture;
  }

  setPalette(id: string) {
    const p = this.palette = palettes[id];
    shared.uSkyTop.value.setHex(p.skyTop); shared.uSkyHorizon.value.setHex(p.skyHorizon);
    shared.uFogColor.value.setHex(p.fog); shared.uFogDensity.value = p.fogDensity;
    shared.uSunColor.value.setHex(p.sun); shared.uSunDir.value.set(...p.sunDir).normalize();
    shared.uShadowTint.value.setHex(p.shadowTint); shared.uShadowStrength.value = p.shadowStrength;
    shared.uGroundA.value.setHex(p.groundA); shared.uGroundB.value.setHex(p.groundB);
    shared.uGrassTipA.value.setHex(p.grassTipA); shared.uGrassTipB.value.setHex(p.grassTipB); shared.uGustTint.value.setHex(p.gust);
    shared.uBark.value.setHex(p.bark);
    for (const k of Object.keys(leafKinds)) {
      const c = p.kinds[k]; const lk = leafKinds[k];
      lk.shadow.value.setHex(c[0]); lk.mid.value.setHex(c[1]); lk.light.value.setHex(c[2]); lk.emissive.value.setHex(c[3] ?? 0);
    }
    this.hemi.color.setHex(p.hemiSky); this.hemi.groundColor.setHex(p.hemiGround);
    this.sun.color.setHex(p.sun); this.sun.position.copy(shared.uSunDir.value).multiplyScalar(100);
    const fog = this.scene.fog as THREE.FogExp2; fog.color.setHex(p.fog); fog.density = p.fogDensity;
  }

  /** Render every caster as a black silhouette from the sun into the mask the ground and grass sample. */
  bakeShadow(renderer: THREE.WebGLRenderer) {
    const d = shared.uSunDir.value;
    this.shadowCam.position.copy(d).multiplyScalar(150); this.shadowCam.up.set(0, 1, 0);
    this.shadowCam.lookAt(0, 0, 0); this.shadowCam.updateMatrixWorld(); this.shadowCam.updateProjectionMatrix();
    shared.uShadowMatrix.value.multiplyMatrices(this.shadowCam.projectionMatrix, this.shadowCam.matrixWorldInverse);
    const hidden: THREE.Object3D[] = []; const swapped: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [];
    this.scene.traverse((o) => {
      if (o.userData.noShadow && o.visible) { o.visible = false; hidden.push(o); return; }
      const m = o as THREE.Mesh;
      if (m.isMesh && !(m.material as THREE.ShaderMaterial).uniforms?.uShadowPass) {
        swapped.push([m, m.material]);
        const src = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
        const b = this.black.clone(); if (src.map && src.alphaTest > 0) { b.map = src.map; b.alphaTest = src.alphaTest; }
        m.material = b;
      }
    });
    const bg = this.scene.background; this.scene.background = null;
    const fog = this.scene.fog; this.scene.fog = null;
    shared.uShadowPass.value = 1;
    const prevClear = renderer.getClearColor(new THREE.Color()); const prevA = renderer.getClearAlpha();
    renderer.setRenderTarget(this.shadowRT); renderer.setClearColor(0xffffff, 1); renderer.clear();
    renderer.render(this.scene, this.shadowCam);
    renderer.setRenderTarget(null); renderer.setClearColor(prevClear, prevA);
    shared.uShadowPass.value = 0; this.scene.background = bg; this.scene.fog = fog;
    hidden.forEach((o) => (o.visible = true));
    swapped.forEach(([m, mat]) => { (m.material as THREE.Material).dispose(); m.material = mat; });
  }
}
