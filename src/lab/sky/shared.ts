import * as THREE from 'three';

/** Uniform objects shared by every shader in the lab (sky, clouds, fog patch, weather). */
export const U = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
  uLightDir: { value: new THREE.Vector3(0, 1, 0) },
  uLightColor: { value: new THREE.Color(1, 1, 1) },
  // fog
  uFogMode: { value: 2 }, // 0 none, 1 plain exp2 (three.js FogExp2 equivalent), 2 height fog + sun in-scatter
  uFogColor: { value: new THREE.Color() },
  uFogSunColor: { value: new THREE.Color() },
  uFogParams: { value: new THREE.Vector4(0.0004, 0.01, 0.02, 0) }, // dist density, height density, falloff, base
  uFogParams2: { value: new THREE.Vector2(0.95, 8) }, // max opacity, sun lobe power
  // 2D cloud field (shared by the sky layer and the ground cloud shadows)
  uCloudOffset: { value: new THREE.Vector2() },
  uCloudField: { value: new THREE.Vector4(0.5, 1.0, 0.2, 400) }, // cover, scale, softness, height
  uCloudShadow: { value: 0 },
  uFlash: { value: 0 },
};

export const NOISE_GLSL = /* glsl */ `
float hash12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float hash13(vec3 p3){ p3=fract(p3*.1031); p3+=dot(p3,p3.zyx+31.32); return fract((p3.x+p3.y)*p3.z); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x), mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x), f.y); }
float vnoise3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  float a=mix(mix(hash13(i),hash13(i+vec3(1,0,0)),f.x), mix(hash13(i+vec3(0,1,0)),hash13(i+vec3(1,1,0)),f.x), f.y);
  float b=mix(mix(hash13(i+vec3(0,0,1)),hash13(i+vec3(1,0,1)),f.x), mix(hash13(i+vec3(0,1,1)),hash13(i+vec3(1,1,1)),f.x), f.y);
  return mix(a,b,f.z); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=mat2(1.6,1.2,-1.2,1.6)*p+17.3; a*=.5; } return s/.97; }
float fbm3(vec3 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vnoise3(p); p=p*2.03+11.7; a*=.5; } return s/.94; }
`;

/** Height fog + aerial perspective + moving cloud shadows. `labFog(col, camPos, worldPos)`. */
export const FOG_GLSL = /* glsl */ `
uniform int uFogMode; uniform vec3 uFogColor; uniform vec3 uFogSunColor; uniform vec3 uSunDir; uniform vec3 uLightDir;
uniform vec4 uFogParams; uniform vec2 uFogParams2;
uniform vec2 uCloudOffset; uniform vec4 uCloudField; uniform float uCloudShadow;
float labFogAmount(vec3 camPos, vec3 worldPos, out vec3 rd){
  vec3 v = worldPos - camPos; float t = length(v); rd = v / max(t, 1e-4);
  if (uFogMode == 0) return 0.;
  if (uFogMode == 1) { float x = t * uFogParams.x * 2.5; return 1. - exp(-x*x); }
  float b = uFogParams.z; float ry = rd.y; if (abs(ry) < 1e-4) ry = 1e-4;
  float hod = uFogParams.y * exp(min(-(camPos.y - uFogParams.w) * b, 6.)) * (1. - exp(-t * ry * b)) / (ry * b);
  return min(1. - exp(-(t * uFogParams.x + max(hod, 0.))), uFogParams2.x);
}
vec3 labFog(vec3 col, vec3 camPos, vec3 worldPos){
  vec3 rd; float f = labFogAmount(camPos, worldPos, rd);
  vec3 fc = uFogColor;
  if (uFogMode == 2) fc = mix(fc, uFogSunColor, pow(max(dot(rd, uSunDir), 0.), uFogParams2.y));
  return mix(col, fc, f);
}
float labCloudShadow(vec3 wp){
  if (uCloudShadow <= 0.) return 1.;
  vec2 xz = wp.xz + uLightDir.xz / max(uLightDir.y, .2) * (uCloudField.w - wp.y);
  float n = fbm(xz / uCloudField.w * uCloudField.y + uCloudOffset);
  return 1. - uCloudShadow * smoothstep(1. - uCloudField.x, 1. - uCloudField.x + uCloudField.z + .15, n);
}
`;

const fogUniformNames = ['uFogMode', 'uFogColor', 'uFogSunColor', 'uSunDir', 'uLightDir', 'uFogParams', 'uFogParams2',
  'uCloudOffset', 'uCloudField', 'uCloudShadow'] as const;

export function fogUniforms(): Record<string, THREE.IUniform> {
  const o: Record<string, THREE.IUniform> = {};
  for (const n of fogUniformNames) o[n] = U[n];
  return o;
}

/** Patch a built-in three.js material so it uses the lab fog and cloud shadows instead of scene.fog. */
export function fogify<T extends THREE.Material>(mat: T): T {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, fogUniforms());
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLabWorld;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 labWp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            labWp = instanceMatrix * labWp;
          #endif
          vLabWorld = (modelMatrix * labWp).xyz; }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLabWorld;\n${NOISE_GLSL}\n${FOG_GLSL}`)
      .replace('#include <fog_fragment>', `
        gl_FragColor.rgb *= mix(vec3(.45,.5,.68), vec3(1.), labCloudShadow(vLabWorld));
        gl_FragColor.rgb = labFog(gl_FragColor.rgb, cameraPosition, vLabWorld);`);
  };
  mat.customProgramCacheKey = () => 'labfog';
  return mat;
}

export function dirFromAngles(elevDeg: number, azimDeg: number, out = new THREE.Vector3()): THREE.Vector3 {
  const e = THREE.MathUtils.degToRad(elevDeg), a = THREE.MathUtils.degToRad(azimDeg);
  return out.set(Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a));
}
