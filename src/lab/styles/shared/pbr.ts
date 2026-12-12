import * as THREE from 'three';
import { COLOR, EQUIRECT, SHADOW_FRAG, SURFACE_FRAG } from './glsl';
import { surfaceVertex, type SurfaceInfo } from './surface';

const FRAG = /* glsl */ `
${SHADOW_FRAG}
${SURFACE_FRAG}
${COLOR}
${EQUIRECT}
uniform sampler2D uOrm; uniform bool uHasOrm; uniform float uRoughness; uniform float uMetalness;
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uEnvIntensity; uniform vec3 uAmbient;
uniform vec3 uGlowPos; uniform vec3 uGlowColor; uniform vec3 uSss; uniform float uWrap; uniform vec3 uRimColor; uniform float uRimPower;
uniform float uSaturation; uniform vec3 uEmissiveMoss; uniform float uTime;
float D_GGX(float a, float ndh){ float a2 = a * a; float d = ndh * ndh * (a2 - 1.0) + 1.0; return a2 / (PI * d * d + 1e-6); }
float V_Smith(float a, float ndv, float ndl){ float k = a * 0.5; return 0.25 / ((ndv * (1.0 - k) + k) * (ndl * (1.0 - k) + k) + 1e-5); }
vec3 F_Schlick_(vec3 f0, float vdh){ return f0 + (1.0 - f0) * pow(1.0 - vdh, 5.0); }
vec3 envBRDF(vec3 f0, float rough, float ndv){
  vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022), c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 r = rough * c0 + c1; float a004 = min(r.x * r.x, exp2(-9.28 * ndv)) * r.x + r.y;
  vec2 ab = vec2(-1.04, 1.04) * a004 + r.zw; return f0 * ab.x + ab.y;
}
vec3 direct(vec3 N, vec3 V, vec3 L, vec3 radiance, vec3 diffuse, vec3 f0, float rough){
  float ndl = dot(N, L);
  float wrapped = clamp((ndl + uWrap) / (1.0 + uWrap), 0.0, 1.0);
  ndl = max(ndl, 0.0);
  vec3 H = normalize(L + V); float a = rough * rough;
  vec3 spec = D_GGX(a, max(dot(N, H), 0.0)) * V_Smith(a, max(dot(N, V), 1e-3), ndl) * F_Schlick_(f0, max(dot(V, H), 0.0)) * ndl;
  // Wrapped diffuse with a coloured falloff stands in for subsurface scattering on skin and cloth.
  vec3 diff = diffuse * (wrapped + uSss * wrapped * (1.0 - wrapped) * 2.0) / PI;
  return (diff + spec) * radiance;
}
void main(){
  vec4 base = baseColor();
  vec3 albedo = saturateColor(base.rgb, uSaturation);
  vec3 N = surfaceNormal();
  vec3 V = normalize(cameraPosition - vWorldPos);
  float rough = uRoughness, metal = uMetalness;
  if (uHasOrm) { vec3 orm = texture2D(uOrm, vUv).rgb; rough *= orm.g; metal *= orm.b; }
  rough = clamp(rough, 0.06, 1.0);
  vec3 f0 = mix(vec3(0.04), albedo, metal);
  vec3 diffuse = albedo * (1.0 - metal);
  float ndv = max(dot(N, V), 1e-3);

  vec3 col = direct(N, V, uSunDir, uSunColor * getShadowMask() * PI, diffuse, f0, rough);
  // Image-based light from the HDR sky, blurred by roughness through the mip chain.
  vec3 R = reflect(-V, N);
  vec3 irr = envSample(N, uEnvMaxLod - 1.6) * uEnvIntensity + uAmbient;
  vec3 pre = envSample(R, sqrt(rough) * (uEnvMaxLod - 1.0)) * uEnvIntensity + uAmbient * 0.5;
  float horizon = clamp(1.0 + dot(R, normalize(vWorldNormal)), 0.0, 1.0);
  col += diffuse * irr + pre * envBRDF(f0, rough, ndv) * horizon * horizon;
  // Local magic light.
  vec3 gd = uGlowPos - vWorldPos; float gl = length(gd);
  col += direct(N, V, gd / gl, uGlowColor / (1.0 + gl * gl * 1.6) * PI, diffuse, f0, rough);
  col += uRimColor * pow(1.0 - ndv, uRimPower) * smoothstep(-0.1, 0.5, dot(N, uSunDir) + 0.3);
  gl_FragColor = vec4(col, base.a);
}`;

/** Uniforms shared by every PBR material of one style. */
export interface PbrShared {
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uSunColor: THREE.IUniform<THREE.Color>;
  uEnv: THREE.IUniform<THREE.Texture | null>;
  uEnvMaxLod: THREE.IUniform<number>;
  uEnvRot: THREE.IUniform<number>;
  uEnvTint: THREE.IUniform<THREE.Color>;
  uEnvIntensity: THREE.IUniform<number>;
  uAmbient: THREE.IUniform<THREE.Color>;
  uGlowPos: THREE.IUniform<THREE.Vector3>;
  uGlowColor: THREE.IUniform<THREE.Color>;
  uTime: THREE.IUniform<number>;
}

export function pbrShared(): PbrShared {
  return {
    uSunDir: { value: new THREE.Vector3(0.4, 0.6, 0.5).normalize() },
    uSunColor: { value: new THREE.Color(1, 1, 1) },
    uEnv: { value: null },
    uEnvMaxLod: { value: 9 },
    uEnvRot: { value: 0 },
    uEnvTint: { value: new THREE.Color(1, 1, 1) },
    uEnvIntensity: { value: 1 },
    uAmbient: { value: new THREE.Color(0, 0, 0) },
    uGlowPos: { value: new THREE.Vector3(0, -100, 0) },
    uGlowColor: { value: new THREE.Color(0, 0, 0) },
    uTime: { value: 0 },
  };
}

export interface PbrLook {
  saturation: number;
  /** Fresnel rim tint for characters (HDR). */
  rim: THREE.ColorRepresentation;
  rimPower: number;
  /** Subsurface tint for skin. */
  skinSss: THREE.ColorRepresentation;
}

/**
 * Physically based material written for the gallery: GGX specular, wrapped/subsurface diffuse,
 * equirect HDR image-based lighting, a shadow-mapped sun and one local magic light.
 */
export function makePbrMaterial(info: SurfaceInfo, shared: PbrShared, look: PbrLook): THREE.ShaderMaterial {
  const skin = info.role === 'skin' || info.role === 'face';
  const roughness = info.isCharacter ? (skin ? 0.5 : info.role === 'hair' ? 0.38 : info.role === 'eye' ? 0.25 : 0.72) : info.roughness;
  return new THREE.ShaderMaterial({
    vertexShader: surfaceVertex({ shadows: true }),
    fragmentShader: FRAG,
    lights: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
      ...shared,
      uMap: { value: info.map }, uHasMap: { value: !!info.map }, uColor: { value: info.color }, uAlphaTest: { value: info.alphaTest }, uMapBias: { value: 0 },
      uNormalMap: { value: info.normalMap }, uHasNormal: { value: !!info.normalMap }, uNormalScale: { value: info.isCharacter ? 0.7 : 1.0 },
      uOrm: { value: info.ormMap }, uHasOrm: { value: !!info.ormMap && !info.isCharacter },
      uRoughness: { value: roughness }, uMetalness: { value: info.isCharacter ? 0 : info.metalness },
      uSss: { value: new THREE.Color(skin ? look.skinSss : 0x000000) }, uWrap: { value: skin ? 0.45 : info.isCharacter ? 0.25 : 0.0 },
      uRimColor: { value: new THREE.Color(info.isCharacter ? look.rim : 0x000000) }, uRimPower: { value: look.rimPower },
      uSaturation: { value: look.saturation }, uEmissiveMoss: { value: new THREE.Color(0, 0, 0) },
    },
    side: info.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    transparent: info.blended,
    depthWrite: !info.blended,
  });
}
