import * as THREE from 'three';
import { GLSL_NOISE } from './sky';
import type { Anchor, EnvironmentManifest, MoteParams } from './types';

export interface Fx {
  object: THREE.Object3D;
  update(dt: number, time: number, camera: THREE.Camera): void;
}

const timeU = () => ({ uTime: { value: 0 } });

/** Flame billboards (one instanced quad per manifest flame) plus a capped set of point lights. */
export function createFlames(manifest: EnvironmentManifest, maxLights = 6): Fx {
  const group = new THREE.Group();
  group.name = 'flames';
  const flames = manifest.flames;
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const off = new Float32Array(flames.length * 4);
  const col = new Float32Array(flames.length * 4);
  flames.forEach((f, i) => {
    off.set([f.p[0], f.p[1], f.p[2], f.size], i * 4);
    col.set([f.color[0], f.color[1], f.color[2], Math.random() * 10], i * 4);
  });
  geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 4));
  geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(col, 4));
  geo.instanceCount = flames.length;
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: timeU(),
    vertexShader: /* glsl */ `
      attribute vec4 aOffset; attribute vec4 aColor; varying vec2 vUv; varying vec4 vColor;
      void main(){
        vUv = vec2(position.x + 0.5, position.y); vColor = aColor;
        vec4 mv = modelViewMatrix * vec4(aOffset.xyz, 1.0);
        mv.xy += vec2(position.x * 1.3, position.y * 3.2 - 0.5) * aOffset.w;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying vec4 vColor; uniform float uTime;
      ${GLSL_NOISE}
      void main(){
        float t = uTime * 2.4 + vColor.a;
        vec2 p = vUv; p.x += (vnoise(vec2(p.y * 3.0 - t, vColor.a)) - 0.5) * 0.3 * p.y;
        float w = mix(0.36, 0.0, pow(p.y, 0.7));
        float body = smoothstep(w, w * 0.25, abs(p.x - 0.5)) * smoothstep(0.0, 0.1, p.y);
        body *= 0.65 + 0.35 * vnoise(vec2(p.x * 5.0, p.y * 4.0 - t * 1.6));
        float glow = exp(-dot((vUv - vec2(0.5, 0.22)) * vec2(2.2, 3.4), (vUv - vec2(0.5, 0.22)) * vec2(2.2, 3.4)) * 2.5);
        vec3 c = mix(vColor.rgb, vec3(1.0, 0.97, 0.85), body * (1.0 - p.y) * 0.8);
        gl_FragColor = vec4(c * (body * 1.5 + glow * 0.4), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  group.add(mesh);

  const lit = flames
    .filter((f) => f.light)
    .sort((a, b) => b.intensity - a.intensity || Math.hypot(a.p[0], a.p[2]) - Math.hypot(b.p[0], b.p[2]))
    .slice(0, maxLights);
  const lights = lit.map((f) => {
    const l = new THREE.PointLight(new THREE.Color(f.color[0], f.color[1], f.color[2]), 14 * f.intensity, 16, 1.8);
    l.position.set(f.p[0], f.p[1] + 0.15, f.p[2]);
    l.userData.base = l.intensity;
    l.userData.seed = Math.random() * 20;
    group.add(l);
    return l;
  });
  return {
    object: group,
    update(_dt, time) {
      mat.uniforms.uTime.value = time;
      for (const l of lights) {
        const s = l.userData.seed as number;
        l.intensity = (l.userData.base as number) * (0.85 + 0.1 * Math.sin(time * 9 + s) + 0.08 * Math.sin(time * 23.3 + s * 2));
      }
    },
  };
}

/** Drifting motes: additive sparks (grace / glintstone / qi) or tumbling petals. */
export function createMotes(p: MoteParams, seed = 1): Fx {
  const n = p.count;
  const pos = new Float32Array(n * 3);
  const rnd = new Float32Array(n * 4);
  let s = seed * 9301 + 49297;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * p.radius;
    pos.set([Math.cos(a) * d, r() * p.height, Math.sin(a) * d], i * 3);
    rnd.set([r(), r(), r(), r()], i * 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4));
  const petal = p.kind === 'petal';
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: petal ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: {
      ...timeU(),
      uColor: { value: new THREE.Color(p.color) },
      uSize: { value: p.size },
      uHeight: { value: p.height },
      uRise: { value: p.rise },
      uScale: { value: 600 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aRnd; uniform float uTime, uSize, uHeight, uRise, uScale; varying vec4 vRnd; varying float vFade;
      void main(){
        vec3 p = position; vRnd = aRnd;
        float t = uTime * (0.5 + aRnd.x);
        p.y = mod(p.y + uRise * t, uHeight);
        p.x += sin(t * 0.7 + aRnd.y * 40.0) * (0.6 + aRnd.z);
        p.z += cos(t * 0.5 + aRnd.w * 40.0) * (0.6 + aRnd.y);
        vFade = smoothstep(0.0, 0.08, p.y / uHeight) * smoothstep(1.0, 0.75, p.y / uHeight);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uSize * (0.5 + aRnd.z) * uScale / max(-mv.z, 0.5);
      }`,
    fragmentShader: petal
      ? /* glsl */ `
      uniform vec3 uColor; uniform float uTime; varying vec4 vRnd; varying float vFade;
      void main(){
        vec2 q = gl_PointCoord - 0.5; float a = uTime * (1.0 + vRnd.x * 2.0) + vRnd.y * 30.0;
        q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q; q.y *= 1.0 + 1.2 * abs(sin(a * 0.7));
        float d = length(q * vec2(1.0, 1.9));
        if (d > 0.42) discard;
        gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.35 * (1.0 - d * 2.0) + vRnd.z * 0.2), vFade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
      : /* glsl */ `
      uniform vec3 uColor; uniform float uTime; varying vec4 vRnd; varying float vFade;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float g = exp(-d * d * 28.0) + 0.35 * exp(-d * d * 6.0);
        float tw = 0.55 + 0.45 * sin(uTime * (1.5 + vRnd.y * 3.0) + vRnd.w * 50.0);
        gl_FragColor = vec4(uColor * g * tw * vFade * 1.6, 1.0);
      }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 6;
  pts.name = 'motes';
  return {
    object: pts,
    update(_dt, time) {
      mat.uniforms.uTime.value = time;
    },
  };
}

/** Volumetric-looking light shafts: soft additive cones from each `shaft` anchor ({p, to, r0, r1}). */
export function createShafts(anchors: Anchor[], color: number): Fx {
  const group = new THREE.Group();
  group.name = 'shafts';
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { ...timeU(), uColor: { value: new THREE.Color(color) } },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform vec3 uColor; uniform float uTime;
      ${GLSL_NOISE}
      void main(){
        float rim = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
        float streak = 0.6 + 0.4 * vnoise(vec2(vUv.x * 30.0, uTime * 0.15));
        float fade = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
        gl_FragColor = vec4(uColor * rim * streak * fade * 0.2, 1.0);
      }`,
  });
  const up = new THREE.Vector3(0, 1, 0);
  for (const a of anchors) {
    const from = new THREE.Vector3(...a.p);
    const to = new THREE.Vector3(...((a.to as [number, number, number]) ?? [a.p[0], 0, a.p[2]]));
    const len = from.distanceTo(to);
    const geo = new THREE.CylinderGeometry((a.r0 as number) ?? 0.4, (a.r1 as number) ?? 1.6, len, 28, 1, true);
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(from).add(to).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(up, from.clone().sub(to).normalize());
    m.renderOrder = 4;
    group.add(m);
  }
  return {
    object: group,
    update(_dt, time) {
      mat.uniforms.uTime.value = time;
    },
  };
}

/** Rotating arcane circles drawn in the shader (concentric rings, ticks, polygram), laid on `sigil` anchors ({p, r, n}). */
export function createSigils(anchors: Anchor[], color: number): Fx {
  const group = new THREE.Group();
  group.name = 'sigils';
  const mats: THREE.ShaderMaterial[] = [];
  for (const a of anchors) {
    const r = (a.r as number) ?? 2;
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { ...timeU(), uColor: { value: new THREE.Color((a.color as number) ?? color) }, uN: { value: (a.n as number) ?? 6 } },
      vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; uniform vec3 uColor; uniform float uTime, uN;
        float ring(float r, float c, float w){ return smoothstep(w, 0.0, abs(r - c)); }
        float poly(vec2 p, float n, float rad, float rot){ float a = atan(p.y, p.x) + rot; float seg = 6.28318 / n; float d = cos(floor(0.5 + a / seg) * seg - a) * length(p); return smoothstep(0.012, 0.0, abs(d - rad)); }
        void main(){
          float r = length(vUv); if (r > 1.0) discard;
          float a = atan(vUv.y, vUv.x);
          float t = uTime * 0.12;
          float g = ring(r, 0.96, 0.012) + ring(r, 0.86, 0.008) + ring(r, 0.52, 0.008) + ring(r, 0.2, 0.01);
          g += step(0.86, r) * step(r, 0.96) * smoothstep(0.75, 0.9, sin((a + t) * 36.0)) * 0.8;
          g += step(0.66, r) * step(r, 0.74) * smoothstep(0.2, 0.6, sin((a - t * 2.0) * uN * 4.0) * sin((a - t * 2.0) * 7.0)) * 0.7;
          g += ring(r, 0.66, 0.006) + ring(r, 0.74, 0.006);
          float cs = cos(0.5235988 / max(uN / 6.0, 1.0));
          g += (poly(vUv, uN / 2.0, 0.86 * 0.5, -t) + poly(vUv, uN / 2.0, 0.86 * 0.5, -t + 3.14159)) * step(r, 0.86);
          g += 0.12 * exp(-r * r * 2.0) + cs * 0.0;
          float pulse = 0.75 + 0.25 * sin(uTime * 1.3);
          gl_FragColor = vec4(uColor * g * pulse * 1.5, 1.0);
        }`,
    });
    mats.push(mat);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), mat);
    m.position.set(...a.p);
    if (a.vertical) m.rotation.y = (a.yaw as number) ?? 0;
    else m.rotation.x = -Math.PI / 2;
    m.renderOrder = 3;
    group.add(m);
  }
  return {
    object: group,
    update(_dt, time) {
      for (const m of mats) m.uniforms.uTime.value = time;
    },
  };
}

/** Sea of clouds: two scrolling noise sheets below the arena. */
export function createCloudSea(y: number, color: number, shade: number): Fx {
  const group = new THREE.Group();
  group.name = 'cloud-sea';
  const mats: THREE.ShaderMaterial[] = [];
  for (let i = 0; i < 3; i++) {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: { ...timeU(), uColor: { value: new THREE.Color(color) }, uShade: { value: new THREE.Color(shade) }, uLayer: { value: i } },
      vertexShader: /* glsl */ `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        varying vec3 vW; uniform vec3 uColor, uShade; uniform float uTime, uLayer;
        ${GLSL_NOISE}
        void main(){
          vec2 p = vW.xz * 0.012 + vec2(uTime * 0.004 * (1.0 + uLayer), uLayer * 7.3);
          float n = fbm(p) + 0.3 * fbm(p * 3.7 + 4.0);
          float a = smoothstep(0.42 + uLayer * 0.07, 0.75 + uLayer * 0.05, n);
          float r = length(vW.xz);
          a *= smoothstep(26.0 + uLayer * 6.0, 60.0, r) * 0.96;
          vec3 c = mix(uShade, uColor, smoothstep(0.5, 0.95, n));
          c = mix(c, uColor, smoothstep(300.0, 900.0, r));
          gl_FragColor = vec4(c, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    mats.push(mat);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = y + i * 3.5;
    m.renderOrder = 1 + i * 0.1;
    group.add(m);
  }
  return {
    object: group,
    update(_dt, time) {
      for (const m of mats) m.uniforms.uTime.value = time;
    },
  };
}

/** Stylised water: fresnel blend of two colours, moving ripples and sun glitter. */
export function createWaterMaterial(deep: number, shallow: number, sunDir: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      ...timeU(),
      uDeep: { value: new THREE.Color(deep) },
      uShallow: { value: new THREE.Color(shallow) },
      uSun: { value: sunDir.clone().normalize() },
    },
    vertexShader: /* glsl */ `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vW; uniform vec3 uDeep, uShallow, uSun; uniform float uTime;
      ${GLSL_NOISE}
      void main(){
        vec2 p = vW.xz;
        float e = 0.08;
        float h0 = fbm(p * 0.9 + uTime * 0.12) + fbm(p * 2.3 - uTime * 0.17) * 0.5;
        float hx = fbm((p + vec2(e, 0.0)) * 0.9 + uTime * 0.12) + fbm((p + vec2(e, 0.0)) * 2.3 - uTime * 0.17) * 0.5;
        float hz = fbm((p + vec2(0.0, e)) * 0.9 + uTime * 0.12) + fbm((p + vec2(0.0, e)) * 2.3 - uTime * 0.17) * 0.5;
        vec3 n = normalize(vec3((h0 - hx) * 2.2, 1.0, (h0 - hz) * 2.2));
        vec3 v = normalize(cameraPosition - vW);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        vec3 col = mix(uDeep, uShallow, 0.35 + 0.65 * fres);
        float spec = pow(max(dot(reflect(-uSun, n), v), 0.0), 180.0);
        col += vec3(1.0, 0.96, 0.85) * spec * 2.5;
        col += smoothstep(0.78, 0.82, vnoise(p * 3.0 + n.xz * 4.0 + uTime * 0.1)) * 0.12;
        gl_FragColor = vec4(col, 0.82 + 0.18 * fres);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Glowing veil / portal surface: flowing vertical light with soft edges. */
export function createVeilMaterial(color: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { ...timeU(), uColor: { value: color.clone() } },
    vertexShader: /* glsl */ `varying vec3 vP; void main(){ vP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP; uniform vec3 uColor; uniform float uTime;
      ${GLSL_NOISE}
      void main(){
        float q = vP.x + vP.z;
        float f = fbm(vec2(q * 1.6, vP.y * 0.5 - uTime * 0.35));
        float strands = 0.5 + 0.5 * sin(q * 14.0 + f * 6.0);
        float g = 0.55 + 0.9 * f + 0.35 * strands;
        gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.35 * f) * g * 1.3, 1.0);
      }`,
  });
}
