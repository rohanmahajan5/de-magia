import * as THREE from 'three';
import { U, NOISE_GLSL } from './shared';

/**
 * In-house stylised sky: three-stop gradient, sun disc + glow, sun-side horizon tint, moon with phase,
 * hashed stars, fbm nebula band, rainbow, and a 2D fbm cloud layer (soft or toon-stepped).
 */
export function createSkyDome() {
  const uniforms = {
    ...U,
    uZenith: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
    uGround: { value: new THREE.Color() }, uHorizonWidth: { value: 0.25 },
    uSunTint: { value: new THREE.Color() }, uSunTintAmt: { value: 0 },
    uSunColor: { value: new THREE.Color() }, uSunSize: { value: 0.02 }, uSunIntensity: { value: 20 }, uSunGlow: { value: 0.5 },
    uMoonColor: { value: new THREE.Color() }, uMoonSize: { value: 0.03 }, uMoonPhase: { value: 0.8 }, uMoonGlow: { value: 0.3 },
    uStars: { value: 0 }, uTwinkle: { value: 0.5 }, uNebula: { value: 0 },
    uNebulaA: { value: new THREE.Color() }, uNebulaB: { value: new THREE.Color() },
    uRainbow: { value: 0 },
    uCloudOn: { value: 1 }, uCloudLit: { value: new THREE.Color() }, uCloudShade: { value: new THREE.Color() },
    uCloudToon: { value: 0 }, uCirrus: { value: 0.3 }, uCamXZ: { value: new THREE.Vector2() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main(){ vDir = position; vec4 p = modelViewMatrix * vec4(position, 0.0); gl_Position = projectionMatrix * vec4(p.xyz, 1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform float uTime, uHorizonWidth, uSunTintAmt, uSunSize, uSunIntensity, uSunGlow, uMoonSize, uMoonPhase, uMoonGlow;
      uniform float uStars, uTwinkle, uNebula, uRainbow, uCloudOn, uCloudToon, uCirrus, uFlash;
      uniform vec3 uZenith, uMid, uHorizon, uGround, uSunTint, uSunColor, uMoonColor, uNebulaA, uNebulaB, uCloudLit, uCloudShade;
      uniform vec3 uSunDir, uMoonDir, uLightDir, uLightColor;
      uniform vec2 uCloudOffset, uCamXZ; uniform vec4 uCloudField;
      ${NOISE_GLSL}
      vec3 starLayer(vec3 d, float scale, float thresh){
        vec3 p = d * scale; vec3 i = floor(p); vec3 f = fract(p) - .5;
        float h = hash13(i);
        vec3 o = (vec3(hash13(i + 1.3), hash13(i + 7.1), hash13(i + 3.7)) - .5) * .6;
        float dist = length(f - o);
        float big = pow(hash13(i + 5.5), 6.);
        float s = smoothstep(mix(.035, .1, big), 0., dist) * step(thresh, h);
        float tw = 1. - uTwinkle * .6 * (.5 + .5 * sin(uTime * (1.5 + 4. * h) + h * 90.));
        vec3 c = mix(vec3(.75, .85, 1.), vec3(1., .85, .7), hash13(i + 2.2));
        return c * s * tw * (.5 + 3. * big);
      }
      void main(){
        vec3 d = normalize(vDir);
        float y = max(d.y, 0.);
        // --- gradient
        vec3 col = mix(uHorizon, uMid, smoothstep(0., uHorizonWidth, y));
        col = mix(col, uZenith, pow(smoothstep(uHorizonWidth * .6, 1., y), .75));
        float sd = dot(d, uSunDir);
        float sunSide = max(dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz + 1e-5)), 0.);
        float tintW = (pow(sunSide, 2.) * pow(1. - y, 5.) + .35 * pow(max(sd, 0.), 6.)) * uSunTintAmt;
        col = mix(col, uSunTint, clamp(tintW, 0., 1.));
        float night = uStars + uNebula;
        // --- stars + nebula (behind everything)
        if (night > 0.001 && d.y > -.05) {
          vec3 st = starLayer(d, 90., .55) + starLayer(d, 37., .8) * 1.6;
          vec3 bandN = normalize(vec3(.55, .35, .75));
          float band = exp(-pow(dot(d, bandN) * 2.6, 2.));
          float n1 = fbm3(d * 3.2 + 4.), n2 = fbm3(d * 6.5 + vec3(9., 2., 5.));
          vec3 neb = mix(uNebulaA, uNebulaB, smoothstep(.35, .75, n2)) * smoothstep(.38, .85, n1 * (.45 + band));
          neb += uNebulaA * band * .12;
          st *= 1. + band * 1.5;
          col += (st * uStars + neb * uNebula) * smoothstep(-.02, .12, d.y);
        }
        // --- moon
        float md = dot(d, uMoonDir);
        float mAng = acos(clamp(md, -1., 1.));
        if (mAng < uMoonSize) {
          vec3 mr = normalize(cross(vec3(0., 1., 0.), uMoonDir)); vec3 mu = cross(uMoonDir, mr);
          vec2 q = vec2(dot(d, mr), dot(d, mu)) / sin(uMoonSize);
          vec3 n = vec3(q, sqrt(max(1. - dot(q, q), 0.)));
          float ph = (1. - uMoonPhase) * 3.14159;
          float lit = smoothstep(-.08, .12, dot(n, normalize(vec3(sin(ph), .25 * sin(ph), cos(ph)))));
          float mare = fbm3(n * 2.4 + 3.); float crater = smoothstep(.55, .62, vnoise3(n * 7.));
          vec3 mc = uMoonColor * (.72 + .5 * mare - .18 * crater) * (.35 + .65 * n.z);
          float edge = smoothstep(uMoonSize, uMoonSize * .97, mAng);
          col = mix(col, mc * (lit * 2.2 + .04), edge * mix(.1, 1., lit) * smoothstep(-.03, .02, d.y));
        }
        col += uMoonColor * uMoonGlow * (exp(-mAng * 22.) * .9 + exp(-mAng * 4.5) * .22) * smoothstep(-.1, .05, uMoonDir.y);
        // --- sun
        float sAng = acos(clamp(sd, -1., 1.));
        float sunVis = smoothstep(-.12, .02, uSunDir.y);
        col += uSunColor * uSunGlow * (exp(-sAng * 16.) + exp(-sAng * 3.2) * .3) * sunVis;
        col += uSunColor * uSunIntensity * (1. - smoothstep(uSunSize * .88, uSunSize, sAng)) * smoothstep(-.01, .01, d.y);
        // --- rainbow (primary 42 deg around the antisolar point, faint secondary at 51)
        if (uRainbow > 0.) {
          float ra = degrees(acos(clamp(dot(d, -uSunDir), -1., 1.)));
          float t1 = (ra - 39.8) / 2.6, t2 = (53.5 - ra) / 3.2;
          vec3 c1 = clamp(abs(mod((1. - t1) * 4.6 + vec3(0., 4., 2.), 6.) - 3.) - 1., 0., 1.);
          vec3 c2 = clamp(abs(mod((1. - t2) * 4.6 + vec3(0., 4., 2.), 6.) - 3.) - 1., 0., 1.);
          float w1 = smoothstep(0., .25, t1) * smoothstep(1., .75, t1), w2 = smoothstep(0., .25, t2) * smoothstep(1., .75, t2);
          col += (c1 * w1 + c2 * w2 * .25) * uRainbow * .35 * smoothstep(0., .25, d.y) * (length(uMid) + .2);
        }
        // --- 2D cloud layer on a plane at uCloudField.w above the camera, anchored in world space
        if (uCloudOn > .5 && d.y > 0.) {
          vec2 uv = (uCamXZ / uCloudField.w + d.xz / (d.y + .12)) * uCloudField.y + uCloudOffset;
          float n = fbm(uv);
          float lo = 1. - uCloudField.x, soft = mix(uCloudField.z, .03, uCloudToon);
          float dens = smoothstep(lo, lo + soft + .001, n);
          vec2 l2 = normalize(uLightDir.xz + 1e-5) * (.25 + .5 * (1. - uLightDir.y));
          float n2 = fbm(uv + l2 * .22);
          float light = clamp((n - n2) * 4.5 + .55 - (n - lo) * 1.4, 0., 1.);
          light = mix(light, floor(light * 3. + .5) / 3., uCloudToon);
          vec3 cc = mix(uCloudShade, uCloudLit, light);
          cc += uSunColor * pow(max(sd, 0.), 10.) * (1. - dens * .6) * 1.2 * sunVis;   // silver lining
          cc += vec3(.7, .6, 1.) * uFlash * 2.;
          float fade = smoothstep(.0, .22, d.y);
          col = mix(col, mix(uHorizon, cc, fade), dens * smoothstep(0., .06, d.y));
          // thin high cirrus streaks
          float ci = fbm(uv * vec2(.35, 1.6) * .6 + 31. - uCloudOffset * .5);
          col = mix(col, uCloudLit, smoothstep(.55, .95, ci) * uCirrus * fade * (1. - dens));
        }
        col += vec3(.5, .45, .9) * uFlash * .35;
        // --- below the horizon
        col = mix(uGround, col, smoothstep(-.1, 0., d.y));
        gl_FragColor = vec4(col, 1.);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  return { mesh, uniforms };
}
