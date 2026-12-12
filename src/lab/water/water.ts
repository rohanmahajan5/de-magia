// In-house stylised water material. One shader, many looks: depth-based colour, refraction of the scene
// behind it, analytic-sky or planar reflections, shoreline foam with lapping lines, toon banding,
// Gerstner waves, flow-mapped rivers, interactive ripple heightfields and foam emitters (waterfall bases).
import * as THREE from 'three';
import { NOISE, SKY } from './glsl';
import { Env, loadTex, uTime } from './env';
import { WaterRig } from './rig';

export interface WaterOpts {
  shallow?: number; deep?: number; foam?: number;
  depthFalloff?: number;   // how fast colour goes shallow -> deep (per metre)
  clarity?: number;        // how fast the bed disappears (per metre), lower = clearer
  refract?: number; foamWidth?: number; foamLines?: number; edgeFade?: number;
  normalMap?: string; normalScale?: number; normalStrength?: number; wind?: [number, number];
  reflectivity?: number; fresnelPow?: number; spec?: number; glint?: number;
  toon?: number; planar?: boolean;
  gerstner?: [number, number, number, number][]; // dirX, dirZ, steepness, wavelength
  flow?: boolean; flowSpeed?: number;
}

const vertex = /* glsl */ `
uniform float uTime, uRippleOn, uRippleDisp;
uniform vec4 uRippleRect;
uniform sampler2D tRipple;
#ifdef GERSTNER
uniform vec4 uWaves[4];
#endif
#ifdef FLOW
attribute vec3 aFlow;
varying vec3 vFlow;
#endif
varying vec3 vWorld; varying vec3 vBase; varying float vViewZ; varying vec3 vWaveN; varying float vCrest;
void main(){
  vec4 wp = modelMatrix*vec4(position,1.);
  vBase = wp.xyz; vWaveN = vec3(0.,1.,0.); vCrest = 0.;
  #ifdef GERSTNER
    vec3 tg = vec3(1.,0.,0.), bn = vec3(0.,0.,1.); vec3 p = wp.xyz; float cr = 0.;
    for(int i=0;i<4;i++){
      vec4 w = uWaves[i]; float k = 6.2831853/w.w; float c = sqrt(9.8/k); vec2 d = normalize(w.xy);
      float f = k*(dot(d,wp.xz) - c*uTime); float a = w.z/k;
      tg += vec3(-d.x*d.x*w.z*sin(f), d.x*w.z*cos(f), -d.x*d.y*w.z*sin(f));
      bn += vec3(-d.x*d.y*w.z*sin(f), d.y*w.z*cos(f), -d.y*d.y*w.z*sin(f));
      p += vec3(d.x*a*cos(f), a*sin(f), d.y*a*cos(f));
      cr += w.z*sin(f);
    }
    wp.xyz = p; vWaveN = normalize(cross(bn,tg)); vCrest = cr;
  #endif
  #ifdef FLOW
    vFlow = aFlow;
  #endif
  if(uRippleOn > 0.5){
    vec2 ruv = (wp.xz - uRippleRect.xy)/uRippleRect.zw + .5;
    if(ruv.x>0. && ruv.x<1. && ruv.y>0. && ruv.y<1.) wp.y += texture2D(tRipple, ruv).r*uRippleDisp;
  }
  vWorld = wp.xyz;
  vec4 mv = viewMatrix*wp;
  vViewZ = -mv.z;
  gl_Position = projectionMatrix*mv;
}`;

const fragment = /* glsl */ `
uniform sampler2D tScene, tDepth, tNormal, tNoise, tReflect, tRipple;
uniform mat4 uReflectMatrix;
uniform vec2 uRes, uWind;
uniform float uNear, uFar;
uniform vec3 uShallow, uDeep, uFoamColor, uFogColor;
uniform float uDepthFalloff, uClarity, uRefract, uFoamWidth, uFoamLines, uEdgeFade, uNormalScale, uNormalStrength;
uniform float uFresnelPow, uReflectivity, uSpec, uGlint, uToon, uPlanar, uRippleOn, uFogDensity, uFlowSpeed, uCrestFoam;
uniform vec4 uRippleRect;
uniform vec4 uEmit[4];
#ifdef FLOW
varying vec3 vFlow;
#endif
varying vec3 vWorld; varying vec3 vBase; varying float vViewZ; varying vec3 vWaveN; varying float vCrest;
${NOISE}
${SKY}
float linZ(float d){ float z=d*2.-1.; return 2.*uNear*uFar/(uFar+uNear - z*(uFar-uNear)); }
float bedDepth(vec2 uv){
  float sz = linZ(texture2D(tDepth, uv).r);
  vec3 fp = cameraPosition + (vWorld-cameraPosition)*(sz/vViewZ);
  return vWorld.y - fp.y;
}
void main(){
  vec2 suv = gl_FragCoord.xy/uRes;
  vec3 V = normalize(cameraPosition - vWorld);

  // ---- surface normal -------------------------------------------------------------------------
  vec2 uv0 = vWorld.xz*uNormalScale;
  vec2 nxz;
  #ifdef FLOW
    // two-phase flow mapping: the normal map is advected along the river direction and cross-faded
    float ph0 = fract(uTime*0.35), ph1 = fract(uTime*0.35+0.5);
    vec2 fl = vFlow.xz*(0.35+vFlow.y)*uFlowSpeed*2.5*uNormalScale;
    vec3 a = texture2D(tNormal, uv0 - fl*ph0).xyz*2.-1.;
    vec3 b = texture2D(tNormal, uv0 - fl*ph1 + .5).xyz*2.-1.;
    vec3 c2 = texture2D(tNormal, uv0*2.3 - fl*ph0*2.).xyz*2.-1.;
    vec3 d2 = texture2D(tNormal, uv0*2.3 - fl*ph1*2. + .5).xyz*2.-1.;
    float fw = abs(ph0*2.-1.);
    nxz = (mix(a.xy,b.xy,fw) + mix(c2.xy,d2.xy,fw)*.6)*uNormalStrength;
  #else
    vec3 n1 = texture2D(tNormal, uv0 + uWind*uTime).xyz*2.-1.;
    vec3 n2 = texture2D(tNormal, uv0*1.73 - uWind.yx*uTime*1.4 + .37).xyz*2.-1.;
    vec3 n3 = texture2D(tNormal, uv0*0.23 + uWind*uTime*0.4 + .11).xyz*2.-1.; // broad swell, hides tiling
    nxz = (n1.xy*.7+n2.xy*.5+n3.xy*.9)*uNormalStrength;
  #endif
  float foamExtra = 0.;
  // foam emitters (waterfall plunge points): expanding rings + churned foam
  for(int i=0;i<4;i++){
    if(uEmit[i].w > 0.){
      vec2 dv = vWorld.xz-uEmit[i].xz; float d = length(dv)/uEmit[i].w;
      float fall = 1.-smoothstep(0.,1.,d);
      nxz += normalize(dv+1e-4)*sin(d*26.-uTime*5.)*fall*0.35;
      foamExtra += fall*fall*1.6 + smoothstep(0.75,1.,sin(d*18.-uTime*3.5))*fall*0.5;
    }
  }
  if(uRippleOn > 0.5){
    vec2 ruv = (vWorld.xz - uRippleRect.xy)/uRippleRect.zw + .5;
    if(ruv.x>0. && ruv.x<1. && ruv.y>0. && ruv.y<1.){
      float e = 1./256.;
      float hx = texture2D(tRipple, ruv+vec2(e,0.)).r - texture2D(tRipple, ruv-vec2(e,0.)).r;
      float hz = texture2D(tRipple, ruv+vec2(0.,e)).r - texture2D(tRipple, ruv-vec2(0.,e)).r;
      nxz -= vec2(hx,hz)*14.;
    }
  }
  // fade detail normals with distance to avoid shimmering at the horizon
  nxz *= 1./(1.+vViewZ*0.03);
  vec3 N = normalize(vec3(nxz.x, 1., nxz.y) + (vWaveN-vec3(0.,1.,0.)));

  // ---- what is under the surface ---------------------------------------------------------------
  float d0 = bedDepth(suv);
  vec2 ruv2 = suv + N.xz*uRefract*clamp(d0*0.6,0.,1.)/(1.+vViewZ*0.05);
  float d1 = bedDepth(ruv2);
  if(d1 < 0.){ ruv2 = suv; d1 = d0; }      // do not pull in things that are in front of the water
  float depth = max(d1, 0.);
  vec3 bed = texture2D(tScene, ruv2).rgb;
  float kd = 1.-exp(-depth*uDepthFalloff);
  if(uToon > 0.5) kd = floor(kd*3.+.5)/3.;
  vec3 body = mix(uShallow, uDeep, kd);
  float see = exp(-depth*uClarity);
  vec3 col = mix(body, bed*mix(vec3(1.), uShallow*1.6, 0.35*(1.-see)), see);

  // ---- reflection ------------------------------------------------------------------------------
  vec3 R = reflect(-V, N); R.y = abs(R.y);
  vec3 refl = skyColor(R);
  if(uPlanar > 0.5){
    vec4 rc = uReflectMatrix*vec4(vBase,1.);
    vec2 puv = rc.xy/rc.w + N.xz*0.045;
    refl = texture2D(tReflect, clamp(puv,0.002,0.998)).rgb;
  }
  float fres = uReflectivity*(0.02 + 0.98*pow(1.-max(dot(V,N),0.), uFresnelPow));
  if(uToon > 0.5) fres = floor(fres*4.+.5)/4.;
  col = mix(col, refl, clamp(fres,0.,1.));

  // ---- sun: a soft highlight plus hard stylised glints -------------------------------------------
  vec3 H = normalize(V+uSunDir);
  float sp = pow(max(dot(N,H),0.), 220.);
  col += uSunColor*sp*uSpec;
  float gl = pow(max(dot(normalize(vec3(nxz.x*2.5,1.,nxz.y*2.5)),H),0.), 600.);
  col += uSunColor*smoothstep(0.35,0.6,gl)*uGlint;

  // ---- foam --------------------------------------------------------------------------------------
  vec2 fuv = vWorld.xz*0.11;
  #ifdef FLOW
    vec3 fa = texture2D(tNoise, fuv - vFlow.xz*uFlowSpeed*0.3*ph0).rgb;
    vec3 fb = texture2D(tNoise, fuv - vFlow.xz*uFlowSpeed*0.3*ph1 + .5).rgb;
    vec3 fnz = mix(fa,fb,fw);
  #else
    vec3 fnz = texture2D(tNoise, fuv + uWind*uTime*1.5).rgb;
  #endif
  float cells = fnz.r*0.75 + fnz.g*0.25;
  float fwid = max(uFoamWidth, 1e-3);
  float shore = 1.-smoothstep(0., fwid, d0);
  // lapping lines that travel towards the shore, as on Genshin beaches
  float lap = sin(d0/fwid*6.2831*uFoamLines + uTime*1.3 + fnz.g*2.5)*.5+.5;
  float foam = smoothstep(cells-0.06, cells+0.06, shore*shore*1.25);
  foam = max(foam, smoothstep(0.80,0.92,lap)*shore*step(0.5,uFoamLines)*smoothstep(0.25,0.6,cells+shore*0.5));
  foam = max(foam, smoothstep(cells-0.08, cells+0.08, foamExtra*0.6));
  foam = max(foam, smoothstep(0.55,1.0, vCrest*uCrestFoam + (cells-0.6)*0.8));
  #ifdef FLOW
    foam = max(foam, smoothstep(0.56,0.70, fnz.b*(0.45+0.55*fnz.r)*(0.6+vFlow.y*0.5))*0.8);   // streaks where the river runs fast
  #endif
  if(uToon > 0.5){
    // cartoon cell foam drifting on open water
    vec2 vv = voronoi(vWorld.xz*0.35 + uWind*uTime*6. + nxz*1.5, uTime*0.4);
    foam = max(foam, smoothstep(0.07,0.03, vv.y-vv.x)*0.75*smoothstep(0.2,1.2,d0)*smoothstep(90.,25.,vViewZ));
    foam = step(0.5, foam);
  }
  vec3 foamCol = uFoamColor*(0.72 + 0.28*max(dot(N,uSunDir),0.));
  col = mix(col, foamCol, clamp(foam,0.,1.)*0.92);

  // soft edge where the water meets the shore, then fog
  col = mix(texture2D(tScene, suv).rgb, col, smoothstep(0., uEdgeFade, d0));
  float fog = 1.-exp(-uFogDensity*uFogDensity*vViewZ*vViewZ);
  col = mix(col, uFogColor, fog);
  gl_FragColor = vec4(col,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export interface WaterHandle {
  mesh: THREE.Mesh;
  uniforms: Record<string, THREE.IUniform>;
  setEmitter(i: number, x: number, y: number, z: number, radius: number): void;
}

export function makeWaterMaterial(env: Env, rig: WaterRig, o: WaterOpts = {}) {
  const fog = new THREE.Color(env.palette.fog);
  const waves = (o.gerstner ?? []).slice(0, 4);
  while (waves.length < 4) waves.push([1, 0, 0, 10]);
  const uniforms: Record<string, THREE.IUniform> = {
    ...env.skyUniforms,
    ...rig.uniforms,
    tNormal: { value: loadTex(o.normalMap ?? 'inhouse_normal_soft.png') },
    tNoise: { value: loadTex('inhouse_foam_noise.png') },
    tRipple: { value: null },
    uRippleOn: { value: 0 }, uRippleDisp: { value: 0.6 }, uRippleRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    uShallow: { value: new THREE.Color(o.shallow ?? 0x35e6c8) },
    uDeep: { value: new THREE.Color(o.deep ?? 0x0a52c4) },
    uFoamColor: { value: new THREE.Color(o.foam ?? 0xffffff) },
    uFogColor: { value: fog }, uFogDensity: { value: env.palette.fogDensity },
    uDepthFalloff: { value: o.depthFalloff ?? 0.45 },
    uClarity: { value: o.clarity ?? 0.5 },
    uRefract: { value: o.refract ?? 0.05 },
    uFoamWidth: { value: o.foamWidth ?? 0.55 },
    uFoamLines: { value: o.foamLines ?? 2 },
    uEdgeFade: { value: o.edgeFade ?? 0.06 },
    uNormalScale: { value: o.normalScale ?? 0.06 },
    uNormalStrength: { value: o.normalStrength ?? 0.22 },
    uWind: { value: new THREE.Vector2(...(o.wind ?? [0.012, 0.007])) },
    uFresnelPow: { value: o.fresnelPow ?? 4 },
    uReflectivity: { value: o.reflectivity ?? 0.85 },
    uSpec: { value: o.spec ?? 0.6 },
    uGlint: { value: o.glint ?? 0.9 },
    uToon: { value: o.toon ?? 0 },
    uPlanar: { value: o.planar ? 1 : 0 },
    uFlowSpeed: { value: o.flowSpeed ?? 1 },
    uCrestFoam: { value: o.gerstner ? 1 : 0 },
    uWaves: { value: waves.map((w) => new THREE.Vector4(...w)) },
    uEmit: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0)) },
  };
  uniforms.uTime = uTime;
  const defines: Record<string, string> = {};
  if (o.gerstner) defines.GERSTNER = '';
  if (o.flow) defines.FLOW = '';
  return new THREE.ShaderMaterial({ uniforms, defines, vertexShader: vertex, fragmentShader: fragment });
}

export function makeWater(env: Env, rig: WaterRig, geometry: THREE.BufferGeometry, o: WaterOpts = {}): WaterHandle {
  const mat = makeWaterMaterial(env, rig, o);
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.frustumCulled = false;
  rig.hidden.push(mesh);
  if (o.planar) rig.planar = true;
  return {
    mesh, uniforms: mat.uniforms,
    setEmitter(i, x, y, z, radius) { (mat.uniforms.uEmit.value[i] as THREE.Vector4).set(x, y, z, radius); },
  };
}

export function waterPlane(size: number, segs = 1, y = 0): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(size, size, segs, segs);
  g.rotateX(-Math.PI / 2); g.translate(0, y, 0);
  return g;
}
