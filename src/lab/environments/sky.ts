import * as THREE from 'three';
import type { SkyParams, Vec3 } from './types';

const NOISE = /* glsl */ `
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for(int i=0;i<5;i++){ s += a*vnoise(p); p = p*2.03 + 17.1; a *= 0.5; } return s; }
`;
export const GLSL_NOISE = NOISE;

/** Painted sky dome: three-stop gradient, sun disc + halo, billowing cumulus, optional stars, aurora and light beacon. */
export function createSky(p: SkyParams, sunDir: Vec3): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: true,
    uniforms: {
      uZenith: { value: new THREE.Color(p.zenith) },
      uHorizon: { value: new THREE.Color(p.horizon) },
      uGround: { value: new THREE.Color(p.ground) },
      uSunColor: { value: new THREE.Color(p.sunColor) },
      uCloudColor: { value: new THREE.Color(p.cloudColor) },
      uCloudShade: { value: new THREE.Color(p.cloudShade) },
      uSun: { value: new THREE.Vector3(...sunDir).normalize() },
      uClouds: { value: p.clouds },
      uStars: { value: p.stars ?? 0 },
      uBeaconDir: { value: new THREE.Vector2(...(p.beacon?.dir ?? [0, 1])).normalize() },
      uBeaconColor: { value: new THREE.Color(p.beacon?.color ?? 0xffffff) },
      uBeacon: { value: p.beacon?.strength ?? 0 },
      uAuroraColor: { value: new THREE.Color(p.aurora?.color ?? 0xffffff) },
      uAurora: { value: p.aurora?.strength ?? 0 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main(){ vDir = normalize(position); vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_Position.z = gl_Position.w; }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 uZenith, uHorizon, uGround, uSunColor, uCloudColor, uCloudShade, uSun, uBeaconColor, uAuroraColor;
      uniform vec2 uBeaconDir;
      uniform float uClouds, uStars, uBeacon, uAurora, uTime;
      ${NOISE}
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.55));
        col = mix(col, uGround, smoothstep(0.0, -0.25, h));
        float sd = max(dot(d, uSun), 0.0);
        // warm scatter around the sun, hugging the horizon
        col += uSunColor * (pow(sd, 6.0) * 0.35 + pow(sd, 48.0) * 0.6) * (1.0 - 0.5 * clamp(h, 0.0, 1.0));
        // stars
        if (uStars > 0.0 && h > 0.0) {
          vec2 sp = d.xz / (0.35 + h) * 90.0;
          float st = step(0.9965, hash(floor(sp))) * (0.5 + 0.5 * sin(uTime * 2.0 + hash(floor(sp) + 3.1) * 40.0));
          col += vec3(0.9, 0.95, 1.0) * st * uStars * smoothstep(0.1, 0.7, h) * 1.5;
        }
        // aurora ribbons
        if (uAurora > 0.0 && h > 0.02) {
          vec2 ap = d.xz / (0.25 + h);
          float rb = fbm(vec2(ap.x * 1.3 + uTime * 0.02, ap.y * 0.35));
          float band = smoothstep(0.52, 0.62, rb) * smoothstep(0.78, 0.62, rb);
          float streak = 0.55 + 0.45 * vnoise(vec2(ap.x * 22.0, uTime * 0.3));
          col += uAuroraColor * band * streak * uAurora * smoothstep(0.02, 0.3, h) * smoothstep(1.0, 0.5, h);
        }
        // beacon: column of light with fanning rays
        if (uBeacon > 0.0) {
          vec2 dh = normalize(d.xz + 1e-5);
          float az = acos(clamp(dot(dh, uBeaconDir), -1.0, 1.0));
          float core = exp(-az * az * 900.0) * smoothstep(-0.05, 0.02, h) * exp(-h * 1.2);
          float halo = exp(-az * az * 14.0) * exp(-max(h, 0.0) * 3.2);
          vec2 q = vec2(az * sign(dh.x * uBeaconDir.y - dh.y * uBeaconDir.x), h - 0.62);
          float ang = atan(q.x, -q.y);
          float rays = pow(0.5 + 0.5 * sin(ang * 46.0 + vnoise(vec2(ang * 9.0, 1.0)) * 6.0), 3.0);
          float crown = exp(-dot(q, q) * 7.0) * (0.35 + 0.65 * rays) * step(0.0, h);
          col += uBeaconColor * uBeacon * (core * 2.2 + halo * 0.45 + crown * 0.45);
        }
        // cumulus
        if (uClouds > 0.0 && h > -0.02) {
          vec2 cp = d.xz / (h + 0.18) * 1.15 + vec2(uTime * 0.006, uTime * 0.002);
          float n = fbm(cp * 1.4);
          float n2 = fbm(cp * 4.5 + 9.0);
          float c = n + n2 * 0.22;
          float cover = 1.05 - uClouds * 0.75;
          float a = smoothstep(cover, cover + 0.07, c);
          float core = smoothstep(cover + 0.03, cover + 0.32, c);
          float lightSide = fbm((cp + uSun.xz * 0.12) * 1.4) + n2 * 0.22;
          float lit = clamp((c - lightSide) * 5.0 + 0.62, 0.0, 1.0);
          vec3 cc = mix(uCloudShade, uCloudColor, lit * (1.0 - core * 0.35));
          cc += uSunColor * pow(sd, 5.0) * 0.5 * (1.0 - core);
          a *= smoothstep(-0.02, 0.1, h);
          col = mix(col, cc, a * 0.95);
        }
        // sun disc on top of thin cloud edges
        col += uSunColor * smoothstep(0.9993, 0.9997, dot(d, uSun)) * 4.0;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  mesh.name = 'sky';
  mesh.scale.setScalar(1500);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/** Bake the sky dome into a PMREM cube so PBR materials are lit by the same sky the player sees. */
export function bakeSkyEnvironment(renderer: THREE.WebGLRenderer, sky: THREE.Mesh): THREE.Texture {
  const scene = new THREE.Scene();
  const clone = new THREE.Mesh(sky.geometry, sky.material);
  clone.scale.setScalar(50);
  scene.add(clone);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0, 0.1, 100);
  pmrem.dispose();
  return rt.texture;
}
