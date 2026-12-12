import * as THREE from 'three';
import { U } from './shared';
import { heightAt } from './landscape';

function instancedQuad(n: number, yOrigin: number) {
  const quad = new THREE.PlaneGeometry(1, 1).translate(0, yOrigin, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index; geo.setAttribute('position', quad.attributes.position); geo.setAttribute('uv', quad.attributes.uv);
  const seed = new Float32Array(n * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  geo.instanceCount = n;
  return geo;
}

const WRAP = /* glsl */ `
  vec3 wrapPos(vec3 seed, vec3 vel, float box, float t){
    return cameraPosition + mod(seed * box + vel * t - cameraPosition, box) - box * .5;
  }`;

/** Rain: instanced streaks in a box that wraps around the camera, slanted by the wind. */
export function createRain(max = 14000) {
  const uniforms = { ...U, uWind: { value: new THREE.Vector3() }, uAmount: { value: 0 }, uColor: { value: new THREE.Color('#cfe0ff') } };
  const mesh = new THREE.Mesh(instancedQuad(max, 0.5), new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed; uniform float uTime, uAmount; uniform vec3 uWind; varying vec2 vUv; varying float vA;
      ${WRAP}
      void main(){
        vec3 vel = vec3(uWind.x, -(38. + aSeed.w * 14.), uWind.z);
        vec3 base = wrapPos(aSeed.xyz, vel, 70., uTime);
        vec3 dir = normalize(vel);
        vec3 side = normalize(cross(dir, cameraPosition - base));
        float len = 1.6 + aSeed.w * 1.6;
        vec3 wp = base + dir * len * position.y + side * position.x * .035;
        vUv = uv; vA = step(aSeed.w * .999, uAmount) * smoothstep(35., 28., length(base - cameraPosition)) * smoothstep(2., 7., length(base - cameraPosition));
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.);
      }`,
    fragmentShader: `uniform vec3 uColor; uniform float uFlash; varying vec2 vUv; varying float vA;
      void main(){ float a = (1. - abs(vUv.x * 2. - 1.)) * sin(vUv.y * 3.14159) * vA * .38; if (a < .003) discard; gl_FragColor = vec4(uColor * (1. + uFlash * 3.), a); }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 10;
  return { mesh, uniforms };
}

/**
 * Wind-blown flakes: one instanced system, four looks picked by uType.
 * 0 sakura petals, 1 golden leaves, 2 snow, 3 glowing motes (additive).
 */
export function createFlakes(max = 9000) {
  const uniforms = {
    ...U, uWind: { value: new THREE.Vector3() }, uAmount: { value: 0 }, uType: { value: 0 }, uGust: { value: 0.5 },
    uColA: { value: new THREE.Color() }, uColB: { value: new THREE.Color() }, uLight: { value: new THREE.Color(1, 1, 1) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed; uniform float uTime, uAmount, uGust; uniform int uType; uniform vec3 uWind, uLightDir;
      varying vec2 vUv; varying float vA; varying float vL; varying float vSeed;
      ${WRAP}
      mat3 rot(vec3 a, float ang){ float s = sin(ang), c = cos(ang), o = 1. - c;
        return mat3(o*a.x*a.x+c, o*a.x*a.y+a.z*s, o*a.z*a.x-a.y*s, o*a.x*a.y-a.z*s, o*a.y*a.y+c, o*a.y*a.z+a.x*s, o*a.z*a.x+a.y*s, o*a.y*a.z-a.x*s, o*a.z*a.z+c); }
      void main(){
        float fall = uType == 0 ? 1.3 : uType == 1 ? 1.8 : uType == 2 ? 1.6 : -.25;
        float drag = uType == 3 ? .15 : uType == 2 ? .7 : 1.;
        vec3 vel = vec3(uWind.x * drag, -fall * (.6 + aSeed.w * .8), uWind.z * drag);
        vec3 base = wrapPos(aSeed.xyz, vel, 56., uTime);
        float ph = aSeed.w * 40.;
        // gust swirl: slow lateral wander, stronger with the gust slider
        base += vec3(sin(uTime * .7 + ph + base.y * .3), sin(uTime * .9 + ph * 1.7) * .5, cos(uTime * .6 + ph * 1.3 + base.y * .25)) * (.4 + uGust * 1.6);
        float size = uType == 0 ? .11 : uType == 1 ? .2 : uType == 2 ? .06 : .09;
        size *= .6 + aSeed.z * .8;
        vec3 wp; vL = 1.;
        if (uType >= 2) {
          vec3 r = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), u = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          wp = base + (r * position.x + u * position.y) * size * (uType == 3 ? 2.5 : 1.);
        } else {
          vec3 ax = normalize(aSeed.xyz - .5);
          mat3 R = rot(ax, uTime * (1.5 + aSeed.w * 3.) + ph) * rot(vec3(1., 0., 0.), sin(uTime * 2.3 + ph) * 1.2);
          vec3 lp = vec3(position.x, position.y, -position.y * position.y * .6 + position.x * position.x * .5);   // cupped
          wp = base + R * lp * size;
          vL = .45 + .55 * abs(dot(R * vec3(0., 0., 1.), uLightDir));
        }
        vUv = uv; vSeed = aSeed.w;
        vA = step(aSeed.x * .999, uAmount) * smoothstep(28., 22., length(base - cameraPosition));
        if (uType == 3) vA *= .5 + .5 * sin(uTime * (1. + aSeed.z * 2.) + ph);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform int uType; uniform vec3 uColA, uColB, uLight; varying vec2 vUv; varying float vA; varying float vL; varying float vSeed;
      void main(){
        vec2 p = vUv * 2. - 1.; float a = 0.; vec3 c = uColA;
        if (uType == 0) {            // sakura petal: teardrop with a notch at the tip
          float w = .78 * sqrt(max(1. - p.y * p.y, 0.)) * (.55 + .45 * (p.y * .5 + .5));
          a = step(abs(p.x), w);
          a *= 1. - step(.62, p.y) * step(abs(p.x), (p.y - .62) * .55);
          c = mix(uColB, uColA, smoothstep(-1., .6, p.y));
        } else if (uType == 1) {     // leaf: pointed ellipse with a midrib
          float w = .52 * sin(clamp(p.y * .5 + .5, 0., 1.) * 3.14159);
          a = step(abs(p.x), w);
          c = mix(uColA, uColB, smoothstep(0., w + .001, abs(p.x)) * .7 + vSeed * .3) * (1. - .35 * smoothstep(.06, 0., abs(p.x)));
        } else if (uType == 2) {     // snow
          a = smoothstep(1., .2, length(p));
        } else {                     // mote
          float r = length(p); a = exp(-r * r * 7.) + exp(-r * 2.5) * .15; a *= smoothstep(1., .7, r);
          c = mix(uColA, uColB, vSeed) * 3.;
        }
        a *= vA; if (a < .01) discard;
        if (uType < 3) c *= uLight * vL;
        gl_FragColor = vec4(c, a);
      }`,
  });
  const mesh = new THREE.Mesh(instancedQuad(max, 0), mat);
  mesh.frustumCulled = false; mesh.renderOrder = 11;
  return { mesh, uniforms, mat };
}

/** Lightning: jagged branching bolt built from crossed ribbons, plus a flash envelope fed to sky/clouds/exposure. */
export function createLightning() {
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.6, 6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
  mesh.frustumCulled = false; mesh.visible = false;
  let next = 1.5, age = 99;
  function build(origin: THREE.Vector3) {
    const verts: number[] = [];
    const seg = (a: THREE.Vector3, b: THREE.Vector3, w: number) => {
      const d = b.clone().sub(a).normalize();
      for (const s of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)]) {
        const side = s.clone().cross(d).normalize().multiplyScalar(w);
        const p = [a.clone().add(side), a.clone().sub(side), b.clone().add(side), b.clone().sub(side)];
        for (const i of [0, 1, 2, 2, 1, 3]) verts.push(p[i].x, p[i].y, p[i].z);
      }
    };
    const walk = (start: THREE.Vector3, endY: number, w: number, depth: number) => {
      let p = start.clone();
      while (p.y > endY) {
        const q = p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 60, -(25 + Math.random() * 45), (Math.random() - 0.5) * 60));
        seg(p, q, w);
        if (depth < 2 && Math.random() < 0.28) walk(q, q.y - 120 - Math.random() * 200, w * 0.5, depth + 1);
        p = q;
      }
    };
    walk(origin, heightAt(origin.x, origin.z), 2.6, 0);
    mesh.geometry.dispose();
    mesh.geometry = new THREE.BufferGeometry();
    mesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  }
  function strike(camera: THREE.Camera) {
    const f = new THREE.Vector3(); camera.getWorldDirection(f); f.y = 0; f.normalize();
    const ang = (Math.random() - 0.5) * 1.3, r = 500 + Math.random() * 900;
    const dir = f.applyAxisAngle(new THREE.Vector3(0, 1, 0), ang);
    build(new THREE.Vector3(camera.position.x + dir.x * r, 640, camera.position.z + dir.z * r));
    age = 0;
  }
  function update(dt: number, rate: number, camera: THREE.Camera) {
    age += dt;
    if (rate > 0) { next -= dt * rate; if (next <= 0) { strike(camera); next = 2 + Math.random() * 6; } }
    // double-pulse flash
    const f = age < 0.6 ? Math.max(Math.exp(-age * 14), 0.75 * Math.exp(-Math.abs(age - 0.16) * 22)) : 0;
    U.uFlash.value = f;
    mesh.visible = age < 0.3;
    mat.opacity = Math.min(1, f * 1.6);
  }
  return { mesh, update, strike };
}
