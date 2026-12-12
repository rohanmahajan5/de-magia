import * as THREE from 'three';
import { U } from './shared';

/** Tileable 3D noise, generated in-house at load: R = value-noise fbm blended with inverted Worley, G = Worley detail. */
function makeNoiseTexture(size = 64): THREE.Data3DTexture {
  let seed = 1337;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const lattice = (p: number) => { const a = new Float32Array(p * p * p); for (let i = 0; i < a.length; i++) a[i] = rand(); return a; };
  const points = (p: number) => { const a = new Float32Array(p * p * p * 3); for (let i = 0; i < a.length; i++) a[i] = rand(); return a; };
  const valueOct = [4, 8, 16, 32].map((p) => ({ p, l: lattice(p) }));
  const worleyOct = [4, 8, 16].map((p) => ({ p, pts: points(p) }));
  const sm = (t: number) => t * t * (3 - 2 * t);
  const value = (o: { p: number; l: Float32Array }, x: number, y: number, z: number) => {
    const p = o.p; x *= p; y *= p; z *= p;
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const fx = sm(x - ix), fy = sm(y - iy), fz = sm(z - iz);
    const at = (a: number, b: number, c: number) => o.l[((a % p) * p + (b % p)) * p + (c % p)];
    const l = (a: number, b: number, t: number) => a + (b - a) * t;
    return l(l(l(at(ix, iy, iz), at(ix + 1, iy, iz), fx), l(at(ix, iy + 1, iz), at(ix + 1, iy + 1, iz), fx), fy),
      l(l(at(ix, iy, iz + 1), at(ix + 1, iy, iz + 1), fx), l(at(ix, iy + 1, iz + 1), at(ix + 1, iy + 1, iz + 1), fx), fy), fz);
  };
  const worley = (o: { p: number; pts: Float32Array }, x: number, y: number, z: number) => {
    const p = o.p; x *= p; y *= p; z *= p;
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    let best = 9;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const cx = ix + a, cy = iy + b, cz = iz + c;
      const k = ((((cx % p) + p) % p) * p + (((cy % p) + p) % p)) * p + (((cz % p) + p) % p);
      const dx = cx + o.pts[k * 3] - x, dy = cy + o.pts[k * 3 + 1] - y, dz = cz + o.pts[k * 3 + 2] - z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) best = d;
    }
    return 1 - Math.min(1, Math.sqrt(best));
  };
  const data = new Uint8Array(size * size * size * 4);
  let i = 0;
  for (let z = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, w = z / size;
    const f = value(valueOct[0], u, v, w) * 0.5 + value(valueOct[1], u, v, w) * 0.27 + value(valueOct[2], u, v, w) * 0.15 + value(valueOct[3], u, v, w) * 0.08;
    const w0 = worley(worleyOct[0], u, v, w), w1 = worley(worleyOct[1], u, v, w), w2 = worley(worleyOct[2], u, v, w);
    const base = Math.min(1, Math.max(0, (f - 0.5) * 2.2 + 0.5)) * 0.62 + w0 * 0.38;
    data[i++] = base * 255; data[i++] = (w1 * 0.62 + w2 * 0.38) * 255; data[i++] = w0 * 255; data[i++] = 255;
  }
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RGBAFormat; tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping; tex.needsUpdate = true;
  return tex;
}

/** Raymarched cloud slab drawn on a camera-centred dome (depth-tested against the scene). */
export function createVolumetricClouds() {
  const uniforms = {
    ...U,
    uNoise: { value: makeNoiseTexture() },
    uBase: { value: 260 }, uTop: { value: 620 }, uCover: { value: 0.5 }, uDensity: { value: 1 }, uSteps: { value: 40 },
    uScale: { value: 1 / 1900 }, uWind: { value: new THREE.Vector3() }, uToon: { value: 0 },
    uLit: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() },
    uSunColor: { value: new THREE.Color() }, uAerial: { value: 0.00018 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = modelViewMatrix*vec4(position,0.); gl_Position = projectionMatrix*vec4(p.xyz,1.); gl_Position.z = gl_Position.w*.99999; }`,
    fragmentShader: /* glsl */ `
      precision highp sampler3D;
      varying vec3 vDir;
      uniform sampler3D uNoise;
      uniform float uBase, uTop, uCover, uDensity, uSteps, uScale, uToon, uAerial, uTime, uFlash;
      uniform vec3 uWind, uLit, uShade, uHaze, uSunColor, uLightDir, uSunDir;
      float dens(vec3 p, bool detail){
        float h = (p.y - uBase) / (uTop - uBase);
        if (h < 0. || h > 1.) return 0.;
        vec3 q = p * uScale + uWind;
        float cov = texture(uNoise, q * .23 + .37).r;
        float base = texture(uNoise, q).r * .7 + cov * .5 - .1;
        float prof = smoothstep(0., .07, h) * smoothstep(1., .2 + .55 * cov, h);
        float d = base * prof - (1. - uCover) * .92;
        if (d <= 0.) return 0.;
        if (detail) d -= texture(uNoise, q * 4.7 + uWind * 1.5).g * .22 * (1. - smoothstep(0., .25, d));
        return clamp(d * 3.5, 0., 1.) * uDensity;
      }
      void main(){
        vec3 rd = normalize(vDir); vec3 ro = cameraPosition;
        float t0, t1;
        if (abs(rd.y) < 1e-4) discard;
        float ta = (uBase - ro.y) / rd.y, tb = (uTop - ro.y) / rd.y;
        t0 = max(min(ta, tb), 0.); t1 = min(max(ta, tb), 9000.);
        if (t1 <= t0) discard;
        float n = uSteps; float dt = (t1 - t0) / n;
        float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        float t = t0 + dt * jitter;
        float T = 1.; vec3 col = vec3(0.);
        float sd = max(dot(rd, uSunDir), 0.);
        for (int i = 0; i < 96; i++) {
          if (float(i) >= n || T < .02) break;
          vec3 p = ro + rd * t;
          float d = dens(p, true);
          if (d > 0.) {
            float ld = 0.; float ls = 22.;
            for (int j = 0; j < 5; j++) { ld += dens(p + uLightDir * ls * (float(j) + .5) * 1.6, false) * ls * 1.6; }
            float e = exp(-ld * .03);
            float h = (p.y - uBase) / (uTop - uBase);
            e = e * .85 + .15 * h;
            e = mix(e, floor(e * 3. + .6) / 3., uToon);
            vec3 c = mix(uShade, uLit, clamp(e, 0., 1.));
            c += uSunColor * pow(sd, 12.) * e * .9;
            c += vec3(.7, .6, 1.) * uFlash * 2.5;
            c = mix(c, uHaze, 1. - exp(-t * uAerial));
            float a = 1. - exp(-d * dt * .02);
            col += T * a * c; T *= 1. - a;
          }
          t += dt;
        }
        float alpha = (1. - T) * smoothstep(0., .035, abs(rd.y));
        gl_FragColor = vec4(col * smoothstep(0., .035, abs(rd.y)), alpha);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -50;
  return { mesh, uniforms };
}
