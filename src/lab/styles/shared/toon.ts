import * as THREE from 'three';
import { COLOR, SHADOW_FRAG, SURFACE_FRAG } from './glsl';
import { surfaceVertex, type SurfaceInfo } from './surface';

const FRAG = /* glsl */ `
${SHADOW_FRAG}
${SURFACE_FRAG}
${COLOR}
uniform vec3 uSunDir; uniform vec3 uKeyColor; uniform vec3 uShadeLight; uniform vec3 uShadeColor; uniform vec3 uTerminator;
uniform float uRampEdge; uniform float uRampSoft; uniform float uShadowStrength; uniform vec3 uHeadPos; uniform vec3 uHeadFwd;
uniform vec3 uSpecColor; uniform vec3 uRimColor; uniform float uRimPower; uniform float uSaturation; uniform vec3 uSkyLight;
uniform vec3 uGlowPos; uniform vec3 uGlowColor;
void main(){
  vec4 base = baseColor();
  vec3 N = surfaceNormal();
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = uSunDir;
  float shadow = getShadowMask();
  #ifdef ROLE_FACE
    // Anime faces are lit as one smooth form: bend normals towards a head-centred sphere and
    // ignore the light's elevation so the nose and brow never cast harsh shapes.
    vec3 sn = normalize(vWorldPos - uHeadPos);
    N = normalize(mix(N, sn, 0.8)); N.y *= 0.25; N = normalize(N);
    L = normalize(vec3(L.x, 0.05, L.z));
    shadow = 1.0;
  #endif
  float ndl = dot(N, L) * 0.5 + 0.5;
  float lit = smoothstep(uRampEdge - uRampSoft, uRampEdge + uRampSoft, ndl);
  lit *= mix(1.0, shadow, uShadowStrength);
  vec3 albedo = saturateColor(base.rgb, uSaturation);
  vec3 col = mix(albedo * uShadeColor * uShadeLight, albedo * uKeyColor, lit);
  // Saturated band on the terminator: the warm subsurface edge Genshin's ramps paint in.
  col += albedo * uTerminator * lit * (1.0 - lit) * 4.0;
  col += albedo * uSkyLight * (N.y * 0.5 + 0.5);
  #ifdef ROLE_HAIR
    // Angel-ring: a band highlight that follows the view-space height of the head.
    vec3 H = normalize(L + V);
    float band = pow(max(1.0 - abs(dot(normalize(vec3(N.x * 0.35, N.y, N.z * 0.35)), H)), 0.0), 9.0);
    float strand = 0.65 + 0.35 * sin(vUv.x * 190.0) * sin(vUv.x * 73.0 + 1.3);
    col += uSpecColor * smoothstep(0.42, 0.5, band * strand) * (0.35 + 0.65 * lit);
  #endif
  float ndv = max(dot(N, V), 0.0);
  col += uRimColor * pow(1.0 - ndv, uRimPower) * smoothstep(-0.2, 0.6, dot(N, normalize(L + vec3(0.0, 0.6, 0.0))));
  // Magic light spilling from the caster's hand.
  vec3 gd = uGlowPos - vWorldPos; float gl = length(gd);
  col += albedo * uGlowColor * smoothstep(0.0, 1.0, dot(N, gd / gl) * 0.5 + 0.5) / (1.0 + gl * gl * 2.5);
  gl_FragColor = vec4(col, base.a);
}`;

export interface ToonLook {
  /** Half-lambert value where light turns to shade, and the softness of that edge. */
  rampEdge: number;
  rampSoft: number;
  /** How strongly cast shadows cut into the lit band. */
  shadowStrength: number;
  /** Tint of the terminator band per unit albedo. */
  terminator: THREE.ColorRepresentation;
  /** Multiplies the authored shade colour. */
  shade: number;
  spec: THREE.ColorRepresentation;
  rim: THREE.ColorRepresentation;
  rimPower: number;
  saturation: number;
  /** Mip bias on the albedo of non-character surfaces: >0 melts photo detail into painted masses. */
  mapBias?: number;
  /** Normal-map strength on non-character surfaces. */
  normalScale?: number;
}

/** Uniforms every toon material of one style shares (same objects, so one write updates all). */
export interface ToonShared {
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uKeyColor: THREE.IUniform<THREE.Color>;
  uShadeLight: THREE.IUniform<THREE.Color>;
  uSkyLight: THREE.IUniform<THREE.Color>;
  uHeadPos: THREE.IUniform<THREE.Vector3>;
  uHeadFwd: THREE.IUniform<THREE.Vector3>;
  uGlowPos: THREE.IUniform<THREE.Vector3>;
  uGlowColor: THREE.IUniform<THREE.Color>;
}

export function toonShared(): ToonShared {
  return {
    uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.5).normalize() },
    uKeyColor: { value: new THREE.Color(1, 1, 1) },
    uShadeLight: { value: new THREE.Color(1, 1, 1) },
    uSkyLight: { value: new THREE.Color(0, 0, 0) },
    uHeadPos: { value: new THREE.Vector3(0, 1.4, 0) },
    uHeadFwd: { value: new THREE.Vector3(0, 0, 1) },
    uGlowPos: { value: new THREE.Vector3(0, -100, 0) },
    uGlowColor: { value: new THREE.Color(0, 0, 0) },
  };
}

/**
 * Cel material: two-tone ramp with a tinted terminator, authored shade colours, flattened face
 * normals, hair band highlight, fresnel rim and shadow-map support.
 */
export function makeToonMaterial(info: SurfaceInfo, shared: ToonShared, look: ToonLook): THREE.ShaderMaterial {
  const authoredShade = info.source.userData?.shadeColor as number[] | undefined;
  const shade = authoredShade ? new THREE.Color().setRGB(authoredShade[0], authoredShade[1], authoredShade[2]) : new THREE.Color(0.72, 0.7, 0.86);
  shade.multiplyScalar(look.shade);
  const defines: Record<string, number> = {};
  if (info.role === 'face' || info.role === 'eye') defines.ROLE_FACE = 1;
  if (info.role === 'hair') defines.ROLE_HAIR = 1;
  return new THREE.ShaderMaterial({
    vertexShader: surfaceVertex({ shadows: true }),
    fragmentShader: FRAG,
    defines,
    lights: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
      ...shared,
      uMap: { value: info.map }, uHasMap: { value: !!info.map }, uColor: { value: info.color }, uAlphaTest: { value: info.alphaTest }, uMapBias: { value: info.isCharacter ? 0 : look.mapBias ?? 0 },
      uNormalMap: { value: info.normalMap }, uHasNormal: { value: !!info.normalMap && info.role !== 'face' }, uNormalScale: { value: info.isCharacter ? 0.5 : look.normalScale ?? 0.8 },
      uShadeColor: { value: shade },
      uTerminator: { value: new THREE.Color(look.terminator) },
      uRampEdge: { value: look.rampEdge }, uRampSoft: { value: look.rampSoft }, uShadowStrength: { value: info.role === 'eye' ? 0 : look.shadowStrength },
      uSpecColor: { value: new THREE.Color(look.spec) }, uRimColor: { value: new THREE.Color(look.rim) }, uRimPower: { value: look.rimPower },
      uSaturation: { value: look.saturation },
    },
    side: info.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    transparent: info.blended,
    depthWrite: !info.blended,
  });
}
