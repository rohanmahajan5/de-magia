// Simple shared scenery the water demos sit in: sky dome, lights, terrain, rocks, mist.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { NOISE, SKY } from './glsl';

export const uTime = { value: 0 };

export interface Palette {
  zenith: number; horizon: number; ground: number;
  sun: number; sunDir: [number, number, number]; sunIntensity: number;
  cloud: number; stars: number;
  fog: number; fogDensity: number;
  hemiSky: number; hemiGround: number; hemiIntensity: number;
  grass: number; sand: number; rock: number;
}

// Colours picked against the reference screenshots listed in lab/water/NOTES.md.
export const PALETTES: Record<string, Palette> = {
  // Genshin daytime: saturated azure zenith, pale cyan horizon, white puffy clouds, bright greens.
  teyvat: {
    zenith: 0x1f6ff0, horizon: 0xa9e2ff, ground: 0x8fd0f2, sun: 0xfff3d6, sunDir: [0.45, 0.62, -0.64], sunIntensity: 2.6,
    cloud: 1, stars: 0, fog: 0xa9e2ff, fogDensity: 0.0035,
    hemiSky: 0xcfeaff, hemiGround: 0x9ad07a, hemiIntensity: 1.5,
    grass: 0x7fd044, sand: 0xf3e2ae, rock: 0x9aa3bd,
  },
  // Elden Ring Liurnia: luminous violet-blue haze, gold sun low in the mist. Bright, not grim.
  liurnia: {
    zenith: 0x3d4a9a, horizon: 0xc9d4ff, ground: 0x9fb0e8, sun: 0xffe2a0, sunDir: [-0.35, 0.3, -0.89], sunIntensity: 2.2,
    cloud: 0.55, stars: 0, fog: 0xb9c6f7, fogDensity: 0.011,
    hemiSky: 0xc6d0ff, hemiGround: 0x6f7fa8, hemiIntensity: 1.6,
    grass: 0x6f9a58, sand: 0x9aa4b8, rock: 0x7d86a6,
  },
  // Elden Ring Siofra River: false night sky of stars over shallow reflective water.
  siofra: {
    zenith: 0x0d0a3a, horizon: 0x5a45b0, ground: 0x2a2060, sun: 0xb9c8ff, sunDir: [0.2, 0.75, -0.63], sunIntensity: 1.3,
    cloud: 0, stars: 1, fog: 0x3a2f86, fogDensity: 0.006,
    hemiSky: 0x8f88ff, hemiGround: 0x3a3a70, hemiIntensity: 1.5,
    grass: 0x4a6a7a, sand: 0x7f86b0, rock: 0x6a6f9a,
  },
};

export interface Env {
  palette: Palette;
  skyUniforms: Record<string, THREE.IUniform>;
  sunDir: THREE.Vector3;
  sun: THREE.DirectionalLight;
}

export function buildEnv(scene: THREE.Scene, palette: Palette): Env {
  const sunDir = new THREE.Vector3(...palette.sunDir).normalize();
  const skyUniforms: Record<string, THREE.IUniform> = {
    uSkyZenith: { value: new THREE.Color(palette.zenith) },
    uSkyHorizon: { value: new THREE.Color(palette.horizon) },
    uSkyGround: { value: new THREE.Color(palette.ground) },
    uSunDir: { value: sunDir },
    uSunColor: { value: new THREE.Color(palette.sun) },
    uCloud: { value: palette.cloud },
    uStars: { value: palette.stars },
    uTime,
  };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyUniforms,
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.); gl_Position.z = gl_Position.w; }`,
      fragmentShader: `varying vec3 vDir; ${NOISE} ${SKY}
        void main(){ gl_FragColor = vec4(skyColor(normalize(vDir)),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    }),
  );
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  scene.add(dome);

  scene.fog = new THREE.FogExp2(palette.fog, palette.fogDensity);
  scene.add(new THREE.HemisphereLight(palette.hemiSky, palette.hemiGround, palette.hemiIntensity));
  const sun = new THREE.DirectionalLight(palette.sun, palette.sunIntensity);
  sun.position.copy(sunDir).multiplyScalar(120);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 300;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
  scene.add(sun);
  return { palette, skyUniforms, sunDir, sun };
}

// ---- CPU noise for terrain shapes -------------------------------------------------------------
function h2(x: number, y: number) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
export function noise2(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = h2(ix, iy), b = h2(ix + 1, iy), c = h2(ix, iy + 1), d = h2(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
export function fbm2(x: number, y: number, oct = 4) {
  let a = 0.5, s = 0; for (let i = 0; i < oct; i++) { s += a * noise2(x, y); x = x * 2.03 + 17.7; y = y * 2.03 + 9.1; a *= 0.5; } return s;
}
export const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export interface CausticUniforms {
  uCausticStrength: THREE.IUniform<number>; uCausticScale: THREE.IUniform<number>; uWaterY: THREE.IUniform<number>;
  uCausticTex: THREE.IUniform<THREE.Texture | null>; uCausticTexOn: THREE.IUniform<number>; uCausticRect: THREE.IUniform<THREE.Vector4>;
}

/** Adds animated procedural caustics (and a wet darkening band) below the water level to a lit material. */
export function addCaustics(mat: THREE.MeshStandardMaterial, env: Env, waterY: number, strength = 0.5): CausticUniforms {
  const u: CausticUniforms = {
    uCausticStrength: { value: strength }, uCausticScale: { value: 0.55 }, uWaterY: { value: waterY },
    uCausticTex: { value: null }, uCausticTexOn: { value: 0 }, uCausticRect: { value: new THREE.Vector4(0, 0, 1, 1) },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u, { uTime, uSunColorC: env.skyUniforms.uSunColor });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix*vec4(transformed,1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos; uniform float uCausticStrength,uCausticScale,uWaterY,uTime,uCausticTexOn; uniform vec3 uSunColorC; uniform sampler2D uCausticTex; uniform vec4 uCausticRect;\n${NOISE}`)
      .replace('#include <opaque_fragment>', `
        float cDepth = uWaterY - vWPos.y;
        if(cDepth > 0.0){
          float cFade = smoothstep(0.0,0.25,cDepth) * exp(-cDepth*0.16);
          vec2 cp = vWPos.xz*uCausticScale;
          vec3 cc;
          if(uCausticTexOn > 0.5){
            // caustics computed from a simulated heightfield (see ripples.ts), light refracted straight down
            vec2 cuv = (vWPos.xz - uCausticRect.xy)/uCausticRect.zw + .5;
            cc = (cuv.x>0.&&cuv.x<1.&&cuv.y>0.&&cuv.y<1.) ? vec3(clamp((texture2D(uCausticTex, cuv).r-0.5)*3., -0.12, 3.)) : vec3(0.);  // flat water = 0.5 = no change
          } else {
            cc = vec3(caustic(cp, uTime), caustic(cp+0.035, uTime), caustic(cp+0.07, uTime));
          }
          outgoingLight += diffuseColor.rgb * uSunColorC * cc * uCausticStrength * cFade * max(normal.y*0.5+0.5, 0.);
        }
        #include <opaque_fragment>`);
  };
  return u;
}

export interface TerrainOpts { size: number; segs: number; height: (x: number, z: number) => number; waterY: number; env: Env; caustics?: number }

export function makeTerrain(o: TerrainOpts): THREE.Mesh & { userData: { caustics: CausticUniforms } } {
  const g = new THREE.PlaneGeometry(o.size, o.size, o.segs, o.segs);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setY(i, o.height(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  const n = g.attributes.normal as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 3);
  const grass = new THREE.Color(o.env.palette.grass), sand = new THREE.Color(o.env.palette.sand), rock = new THREE.Color(o.env.palette.rock);
  const c = new THREE.Color(), rc = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const above = y - o.waterY;
    const patch = fbm2(x * 0.08, z * 0.08);
    c.copy(sand).lerp(grass, smooth(0.35, 1.1, above + (patch - 0.5) * 0.8));
    c.offsetHSL(0, 0, (patch - 0.5) * 0.12);
    // steep faces turn to rock, with warm/cool strata so cliffs are not one flat tone
    const strata = noise2(y * 1.1 + patch * 2, x * 0.02 + z * 0.02) - 0.5;
    rc.copy(rock).offsetHSL(strata * 0.06, 0, strata * 0.16);
    c.lerp(rc, smooth(0.78, 0.6, n.getY(i)));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  const mesh = new THREE.Mesh(g, mat) as any;
  mesh.receiveShadow = true;
  mesh.userData.caustics = addCaustics(mat, o.env, o.waterY, o.caustics ?? 0.45);
  return mesh;
}

export function makeRock(r: number, seed: number, env: Env, waterY: number, squash = 0.75): THREE.Mesh {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(r, 4);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).divideScalar(r);
    // chunky faceted silhouette: a few big planar cuts + low frequency lumps
    let d = 1;
    for (let k = 0; k < 7; k++) {
      const a = h2(seed + k, 1.3) * 6.283, b = h2(seed + k, 7.7) * 2 - 1;
      const nx = Math.cos(a) * Math.sqrt(1 - b * b), ny = b, nz = Math.sin(a) * Math.sqrt(1 - b * b);
      const cut = 0.62 + 0.3 * h2(seed + k, 3.1);
      const dp = v.x * nx + v.y * ny + v.z * nz;
      if (dp > cut) d = Math.min(d, cut / dp);
    }
    d *= 0.9 + 0.22 * fbm2(v.x * 1.7 + seed, v.z * 1.7 + v.y * 1.3, 3);
    p.setXYZ(i, v.x * d * r, v.y * d * r * squash, v.z * d * r);
  }
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: env.palette.rock, roughness: 0.9 });
  addCaustics(mat, env, waterY, 0.4);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

let softTex: THREE.Texture | null = null;
export function softSprite(): THREE.Texture {
  if (softTex) return softTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  softTex = new THREE.CanvasTexture(c);
  softTex.colorSpace = THREE.SRGBColorSpace;
  return softTex;
}

/** Low drifting mist banks: big soft camera-facing sprites just above the water. */
export function makeMist(count: number, area: number, y: number, color: number, opacity = 0.22) {
  const group = new THREE.Group();
  const mat = new THREE.SpriteMaterial({ map: softSprite(), color, transparent: true, opacity, depthWrite: false, fog: false });
  const sprites: { s: THREE.Sprite; sp: number; ph: number }[] = [];
  for (let i = 0; i < count; i++) {
    const s = new THREE.Sprite(mat);
    const w = 18 + h2(i, 2.2) * 30;
    s.scale.set(w, w * 0.22, 1);
    s.position.set((h2(i, 5.1) - 0.5) * area, y + h2(i, 8.3) * 1.6, (h2(i, 3.7) - 0.5) * area);
    group.add(s); sprites.push({ s, sp: 0.2 + h2(i, 9.9) * 0.5, ph: h2(i, 4.4) * 6.28 });
  }
  return { group, update(t: number) { for (const m of sprites) m.s.position.x += Math.sin(t * 0.1 + m.ph) * 0.004 * m.sp; } };
}

let texLoader: THREE.TextureLoader | null = null;
const texCache = new Map<string, THREE.Texture>();
export function loadTex(name: string, srgb = false): THREE.Texture {
  let t = texCache.get(name);
  if (!t) {
    texLoader ??= new THREE.TextureLoader();
    t = texLoader.load(`/water/${name}`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    texCache.set(name, t);
  }
  return t;
}
