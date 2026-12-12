import * as THREE from 'three';

/** One texture layer: index into the texture arrays, metres per repeat, tint for the painted look. */
export interface LayerDef {
  tex: number;
  tile: number;
  tint: THREE.ColorRepresentation;
}

export interface TerrainMaterialOptions {
  /** 'splat': weights from a painted/generated splat map. 'auto': weights from slope + height (any mesh). */
  mode: 'splat' | 'auto';
  /** 4 ground layers. Splat map RGB = layers 1..3, layer 0 = remainder. */
  layers: [LayerDef, LayerDef, LayerDef, LayerDef];
  /** Layer used on steep faces, projected triplanar. */
  cliff: LayerDef;
  /** (1 - normal.y) range over which the cliff layer fades in. */
  cliffRange?: [number, number];
  splat?: THREE.Texture;
  size?: number;
  /** auto mode: world height below which layer 2 (sand) takes over. */
  sandY?: number;
}

/** Uniforms shared by every terrain material so the UI toggles act on the whole scene. */
export const terrainGlobals = {
  uDiff: { value: null as THREE.Texture | null },
  uNor: { value: null as THREE.Texture | null },
  uPaint: { value: 1 },
  uTriplanar: { value: 1 },
  uAntiTile: { value: 1 },
  uHeightBlend: { value: 1 },
  uDebug: { value: 0 },
  uMist: { value: new THREE.Vector4(0, 1, 0, 0.01) }, // top y, falloff m, strength, distance rate
  uMistColor: { value: new THREE.Color('#ffffff') },
};

const FRAG_HEAD = /* glsl */ `
uniform sampler2DArray uDiff;
uniform sampler2DArray uNor;
uniform sampler2D uSplat;
uniform float uTex[5];
uniform float uTile[5];
uniform vec3 uTint[5];
uniform float uMode, uSize, uPaint, uTriplanar, uAntiTile, uHeightBlend, uSandY, uDebug;
uniform vec2 uCliff;
uniform vec4 uMist;
uniform vec3 uMistColor;
varying vec3 vWPos;
varying vec3 vWNrm;

float tHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float tNoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(tHash(i), tHash(i + vec2(1, 0)), f.x), mix(tHash(i + vec2(0, 1)), tHash(i + vec2(1, 1)), f.x), f.y);
}
float tLum(vec3 c){ return dot(c, vec3(.299, .587, .114)); }

// One projection of one layer. Anti-tiling: cross-fade to a second, much larger-scale read of the
// same texture, driven by distance and low-frequency noise, so the repeat grid never lines up.
void tSample(vec2 uv, vec2 dx, vec2 dy, float layer, float far, out vec3 col, out vec3 nrm){
  col = textureGrad(uDiff, vec3(uv, layer), dx, dy).rgb;
  nrm = textureGrad(uNor, vec3(uv, layer), dx, dy).xyz * 2. - 1.;
  if (uAntiTile > .5) {
    const float K = .137;
    vec2 uv2 = vec2(uv.y, -uv.x) * K + .37;
    vec3 c2 = textureGrad(uDiff, vec3(uv2, layer), vec2(dx.y, -dx.x) * K, vec2(dy.y, -dy.x) * K).rgb;
    vec3 n2 = textureGrad(uNor, vec3(uv2, layer), vec2(dx.y, -dx.x) * K, vec2(dy.y, -dy.x) * K).xyz * 2. - 1.;
    n2 = vec3(-n2.y, n2.x, n2.z);
    float k = clamp(far + (tNoise(uv * .21) - .5) * .7, 0., 1.);
    col = mix(col, c2, k);
    nrm = normalize(mix(nrm, n2, k));
  }
}
`;

const FRAG_MAP = /* glsl */ `
vec3 tN = normalize(vWNrm);
vec3 tP = vWPos;
float tDist = length(cameraPosition - tP);
float tFar = smoothstep(20., 150., tDist) * .85;
vec3 tDx = dFdx(tP), tDy = dFdy(tP);
vec4 tW;
if (uMode < .5) {
  vec3 s = texture2D(uSplat, tP.xz / uSize + .5).rgb;
  tW = vec4(max(1. - s.r - s.g - s.b, 0.), s);
} else {
  float macro = tNoise(tP.xz * .035);
  float l1 = smoothstep(.45, .7, macro);
  float grav = smoothstep(.95, .82, tN.y);
  tW = vec4(1. - l1, l1, 0., 0.) * (1. - grav);
  tW.w = grav;
  tW = mix(tW, vec4(0., 0., 1., 0.), smoothstep(uSandY + 1.5, uSandY, tP.y));
}
float tCw = smoothstep(uCliff.x, uCliff.y, 1. - tN.y);
float tMacro = .88 + .24 * tNoise(tP.xz * .018 + 7.);

vec3 tCols[4]; vec3 tNrms[4]; float tH[4];
float tMaxH = 0.;
for (int i = 0; i < 4; i++) {
  tH[i] = 0.; tCols[i] = vec3(0.); tNrms[i] = tN;
  if (tW[i] > .004 && tCw < .999) {
    float sc = 1. / uTile[i];
    vec3 c; vec3 n;
    tSample(tP.xz * sc, tDx.xz * sc, tDy.xz * sc, uTex[i], tFar, c, n);
    float lum = tLum(c);
    vec3 painted = uTint[i] * mix(1., clamp(lum / .22, .5, 1.6), .5) * tMacro;
    tCols[i] = mix(c, painted, uPaint);
    n.xy *= mix(1., .35, uPaint);
    vec3 ty = vec3(n.xy + tN.xz, abs(n.z) * tN.y);
    tNrms[i] = normalize(ty.xzy);
    tH[i] = uHeightBlend > .5 ? tW[i] * (1. + 1.6 * lum) + lum * .35 * step(.02, tW[i]) : tW[i];
    tMaxH = max(tMaxH, tH[i]);
  }
}
vec3 tCol = vec3(0.); vec3 tNo = vec3(0.); float tSum = 0.;
for (int i = 0; i < 4; i++) {
  float b = uHeightBlend > .5 ? max(tH[i] - (tMaxH - .22), 0.) : tH[i];
  tCol += tCols[i] * b; tNo += tNrms[i] * b; tSum += b;
}
tCol /= max(tSum, 1e-4);
tNo = tSum > 1e-4 ? normalize(tNo) : tN;

if (tCw > .001) {
  float sc = 1. / uTile[4];
  vec3 cc; vec3 cn;
  if (uTriplanar > .5) {
    vec3 bw = pow(abs(tN), vec3(6.)); bw /= (bw.x + bw.y + bw.z);
    vec3 cx, cy, cz, nx, ny, nz;
    tSample(tP.zy * sc, tDx.zy * sc, tDy.zy * sc, uTex[4], tFar, cx, nx);
    tSample(tP.xz * sc, tDx.xz * sc, tDy.xz * sc, uTex[4], tFar, cy, ny);
    tSample(tP.xy * sc, tDx.xy * sc, tDy.xy * sc, uTex[4], tFar, cz, nz);
    float ns = mix(1., .5, uPaint);
    nx.xy *= ns; ny.xy *= ns; nz.xy *= ns;
    cc = cx * bw.x + cy * bw.y + cz * bw.z;
    nx = vec3(nx.xy + tN.zy, abs(nx.z) * tN.x);
    ny = vec3(ny.xy + tN.xz, abs(ny.z) * tN.y);
    nz = vec3(nz.xy + tN.xy, abs(nz.z) * tN.z);
    cn = normalize(nx.zyx * bw.x + ny.xzy * bw.y + nz.xyz * bw.z);
  } else {
    vec3 n;
    tSample(tP.xz * sc, tDx.xz * sc, tDy.xz * sc, uTex[4], tFar, cc, n);
    vec3 ty = vec3(n.xy + tN.xz, abs(n.z) * tN.y);
    cn = normalize(ty.xzy);
  }
  float lum = tLum(cc);
  vec3 painted = uTint[4] * mix(1., clamp(lum / .2, .5, 1.6), .45) * mix(.9, 1.08, tMacro);
  cc = mix(cc, painted, uPaint);
  tCol = mix(tCol, cc, tCw);
  tNo = normalize(mix(tNo, cn, tCw));
}
if (uDebug > .5 && uDebug < 1.5) tCol = tW.x * vec3(.15, .5, .12) + tW.y * vec3(.9, .8, .1) + tW.z * vec3(.9, .5, .25) + tW.w * vec3(.35, .35, .4), tCol = mix(tCol, vec3(.1, .2, .9), tCw);
if (uDebug > 1.5 && uDebug < 2.5) tCol = mix(vec3(.1, .6, .1), vec3(.9, .1, .1), smoothstep(0., .6, 1. - tN.y));
if (uDebug > 2.5) tCol = tNo * .5 + .5;
diffuseColor.rgb = tCol;
`;

export function makeTerrainMaterial(opts: TerrainMaterialOptions): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
  const all = [...opts.layers, opts.cliff];
  const uniforms: Record<string, THREE.IUniform> = {
    ...terrainGlobals,
    uSplat: { value: opts.splat ?? null },
    uTex: { value: all.map((l) => l.tex) },
    uTile: { value: all.map((l) => l.tile) },
    uTint: { value: all.map((l) => new THREE.Color(l.tint)) },
    uMode: { value: opts.mode === 'splat' ? 0 : 1 },
    uSize: { value: opts.size ?? 1 },
    uSandY: { value: opts.sandY ?? -1e4 },
    uCliff: { value: new THREE.Vector2(...(opts.cliffRange ?? [0.22, 0.34])) },
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNrm = normalize(mat3(transpose(inverse(modelMatrix))) * objectNormal);',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
      .replace('#include <map_fragment>', FRAG_MAP)
      .replace(
        '#include <normal_fragment_maps>',
        'normal = normalize((viewMatrix * vec4(tNo, 0.0)).xyz);',
      )
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        float mH = clamp((uMist.x - vWPos.y) / uMist.y, 0., 1.);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uMistColor, mH * mH * uMist.z * (1. - exp(-tDist * uMist.w)));`,
      );
  };
  mat.customProgramCacheKey = () => 'terrain-lab';
  return mat;
}

function imageData(img: HTMLImageElement, size: number): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size).data;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('failed to load ' + url));
    img.src = url;
  });
}

/** Packs N same-sized images into one sampler2DArray so the layer count is not bound by texture units. */
export async function loadTextureArray(urls: string[], size: number, srgb: boolean, anisotropy: number) {
  const imgs = await Promise.all(urls.map(loadImage));
  const data = new Uint8Array(size * size * 4 * imgs.length);
  imgs.forEach((img, i) => data.set(imageData(img, size), i * size * size * 4));
  // rows are uploaded top-first (v flipped), so GL normal maps need their green channel inverted to match
  if (!srgb) for (let i = 1; i < data.length; i += 4) data[i] = 255 - data[i];
  const tex = new THREE.DataArrayTexture(data, size, size, imgs.length);
  tex.format = THREE.RGBAFormat;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}
