import * as THREE from 'three';
import { fxMaterial } from '../core/glsl';
import { Particles, rand } from '../core/particles';
import { disposeTree, type Effect, type EffectDef, type FxContext, type FxParams } from '../core/types';
import { applyParams, fxUniforms, V } from './util';

/** Low rolling ground mist from the looping wisp flipbook. */
export function createFog(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const mist = new Particles({ capacity: 160, shape: 'flipbook', map: ctx.assets.wisp, grid: 8, loopFrames: true, drag: 0.05, size0: 0.8, size1: 1.3, fade: 0.55, spin: 0.08 });
  const motes = new Particles({ capacity: 300, shape: 'star', drag: 0.2, turbulence: 0.4, turbFreq: 0.6, size0: 1, size1: 0.6, fade: 0.6 });
  mist.mesh.renderOrder = 1;
  root.add(mist.mesh, motes.mesh);
  let p: FxParams; let primed = false;
  const spawn = (e: { pos: THREE.Vector3; vel: THREE.Vector3; life: number; size: number }) => {
    const a = rand(Math.PI * 2), r = Math.sqrt(rand(1)) * 13 * p.scale;
    e.pos.set(Math.cos(a) * r, rand(0.3, 1.0) * p.scale, Math.sin(a) * r - 2);
    e.vel.set(rand(0.25, 0.7), rand(-0.01, 0.04), rand(-0.15, 0.15));
    e.life = rand(7, 11); e.size = rand(4.5, 8) * p.scale;
  };
  return {
    object: root,
    trigger() { mist.burst(40, spawn); },
    set(np) {
      p = np;
      const ink = p.style === 'ink', glint = p.style === 'glintstone';
      const tint = new THREE.Color(p.color);
      mist.setColors(ink ? '#3a3a42' : tint.clone().lerp(new THREE.Color('#ffffff'), glint ? 0.2 : 0.6), ink ? '#6a6a72' : tint.clone().lerp(new THREE.Color('#ffffff'), glint ? 0.4 : 0.8), ink ? 1 : glint ? 0.9 : 1.0);
      mist.u.uPBody.value = glint ? 0.35 : 1;
      mist.u.uOpacity.value = (ink ? 0.4 : glint ? 0.22 : 0.28) * p.intensity;
      motes.setColors(p.color2, p.color, 2 * p.intensity);
      motes.mesh.visible = !ink;
      if (!primed) { primed = true; mist.burst(60, spawn); }
    },
    update(dt) {
      mist.stream(Number(p.density ?? 1) * 7, dt, spawn);
      motes.stream(18, dt, (e) => { spawn(e); e.pos.y = rand(0.2, 2.2); e.vel.y = rand(0.05, 0.3); e.life = rand(3, 6); e.size = rand(0.08, 0.2); });
    },
    dispose() { disposeTree(root); },
  };
}

export const fog: EffectDef = {
  id: 'fog', name: 'Ground mist', category: 'Atmosphere',
  blurb: 'Large soft billboards playing the looping 64-frame wisp flipbook with frame blending, drifting across the court; slow glint motes inside.',
  ref: 'ER Liurnia lake mist / Siofra (pale blue luminous haze, not black fog); Genshin Chasm & Dragonspine low mist (bright, pastel).',
  period: 0,
  camera: { pos: [7, 2.4, 11], target: [0, 1.2, 0] },
  defaults: { style: 'radiant', color: '#bfe4ff', color2: '#ffffff', scale: 1, intensity: 1, density: 1 },
  palettes: { radiant: ['#bfe4ff', '#ffffff'], glintstone: ['#5aa0ff', '#d8ecff'], ink: ['#3a3a42', '#d8402a'] },
  extra: [{ key: 'density', label: 'Density', type: 'range', min: 0.2, max: 2.5, step: 0.05 }],
  create: createFog,
};

type Kind = 'petals' | 'embers' | 'fireflies' | 'glintdust';
const KINDS: Record<Kind, { shape: 'petal' | 'dot' | 'star' | 'shard'; grav: number; rise: [number, number]; turb: number; size: [number, number]; rate: number; life: [number, number]; spin: number }> = {
  petals:    { shape: 'petal', grav: -0.25, rise: [-0.6, -0.1], turb: 0.9, size: [0.14, 0.28], rate: 45, life: [5, 8], spin: 3 },
  embers:    { shape: 'dot', grav: 0.35, rise: [0.5, 1.6], turb: 0.6, size: [0.05, 0.13], rate: 70, life: [2.5, 5], spin: 0 },
  fireflies: { shape: 'star', grav: 0, rise: [-0.1, 0.1], turb: 1.4, size: [0.12, 0.26], rate: 22, life: [4, 7], spin: 0.5 },
  glintdust: { shape: 'shard', grav: -0.05, rise: [-0.2, 0.3], turb: 0.5, size: [0.06, 0.16], rate: 80, life: [3, 6], spin: 2 },
};

/** Ambient drifting particles: petals, embers, fireflies or glintstone dust. */
export function createAmbient(_ctx: FxContext): Effect {
  const root = new THREE.Group();
  const ps = new Particles({ capacity: 900, drag: 0.3, turbFreq: 0.5, size0: 1, size1: 0.8, fade: 0.7 });
  root.add(ps.mesh);
  let p: FxParams; let k = KINDS.petals; let last = '';
  const spawn = (e: { pos: THREE.Vector3; vel: THREE.Vector3; life: number; size: number }) => {
    e.pos.set(rand(-11, 11), k.grav > 0 ? rand(0, 2) : rand(0.5, 7), rand(-11, 6));
    e.vel.set(rand(0.2, 0.9), rand(k.rise[0], k.rise[1]), rand(-0.3, 0.3));
    e.life = rand(k.life[0], k.life[1]); e.size = rand(k.size[0], k.size[1]) * p.scale;
  };
  return {
    object: root,
    trigger() { ps.burst(150, spawn); },
    set(np) {
      p = np; k = KINDS[(np.kind as Kind) ?? 'petals'];
      ps.setShape(k.shape);
      ps.u.uGravity.value = V(0, k.grav, 0); ps.u.uTurb.value = k.turb; ps.u.uSpin.value = k.spin;
      const ink = p.style === 'ink';
      ps.setColors(ink ? '#161616' : p.color, ink ? '#161616' : p.color2, ink ? 1 : (k.shape === 'petal' ? 1.1 : 2.2) * p.intensity);
      ps.u.uPBody.value = ink || k.shape === 'petal' ? 1 : -1;
      if (last !== np.kind) { last = String(np.kind); ps.clear(); ps.burst(250, spawn); }
    },
    update(dt) { ps.stream(k.rate * Number(p.density ?? 1), dt, spawn); },
    dispose() { disposeTree(root); },
  };
}

export const ambient: EffectDef = {
  id: 'ambient', name: 'Embers / petals / motes', category: 'Atmosphere',
  blurb: 'One GPU particle system, four ambient presets (falling petals, rising embers, wandering fireflies, glintstone dust) with shader turbulence.',
  ref: 'Genshin Inazuma sakura petals and Sumeru fireflies; ER Erdtree leaf-fall and grace motes (gold flecks drifting in daylight).',
  period: 0,
  camera: { pos: [6, 2.2, 10], target: [0, 2.2, 0] },
  defaults: { style: 'radiant', color: '#ff9ec4', color2: '#ffe0ee', scale: 1, intensity: 1, kind: 'petals', density: 1 },
  palettes: { radiant: ['#ff9ec4', '#ffe0ee'], glintstone: ['#ffc94a', '#fff4cc'], ink: ['#161616', '#161616'] },
  extra: [
    { key: 'kind', label: 'Kind', type: 'select', options: ['petals', 'embers', 'fireflies', 'glintdust'] },
    { key: 'density', label: 'Density', type: 'range', min: 0.2, max: 3, step: 0.05 },
  ],
  create: createAmbient,
};

const SHAFT = /* glsl */ `
uniform vec3 uColor; uniform float uIntensity, uOpacity, uSeed;
varying vec2 vUv;
void main(){
  float x = abs(vUv.x * 2.0 - 1.0);
  float n = nz(vec2(vUv.x * 0.6 + uSeed, vUv.y * 0.3 - uTime * 0.01)).r;
  float a = smoothstep(1.0, 0.1, x) * smoothstep(0.0, 0.15, vUv.y) * smoothstep(1.0, 0.5, vUv.y) * (0.35 + 0.9 * n);
  gl_FragColor = fx(uColor * uIntensity * 1.1, a * uOpacity * 0.22, 0.15);
}`;

/** God rays: screen-space shafts from the sun disc (post pass) plus a few volumetric cards and dust in the light. */
export function createGodRays(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const sunDisc = ctx.scene.getObjectByName('fx-sun-disc') as THREE.Mesh | undefined;
  const sunPos = sunDisc ? sunDisc.position.clone() : V(-80, 100, -130);
  const dir = sunPos.clone().normalize();
  const cards: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  for (let i = 0; i < 7; i++) {
    const g = new THREE.PlaneGeometry(1, 1); g.translate(0, 0.5, 0);
    const m = new THREE.Mesh(g, fxMaterial({
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: SHAFT, uniforms: fxUniforms({ uSeed: { value: i * 0.37 } }),
    }));
    // each card starts on the ground and runs up towards the sun
    m.position.set(-6 + i * 2.1 + rand(-0.6, 0.6), 0, -3 + rand(-3, 3));
    m.userData.w = rand(1.2, 2.8);
    cards.push(m); root.add(m);
  }
  const dust = new Particles({ capacity: 500, shape: 'dot', drag: 0.2, turbulence: 0.5, turbFreq: 0.5, size0: 1, size1: 1, fade: 0.7 });
  root.add(dust.mesh);
  let p: FxParams; const scr = new THREE.Vector3(), up = V(0, 1, 0), x = V(), z = V(); const m4 = new THREE.Matrix4();
  return {
    object: root,
    trigger() { /* continuous */ },
    set(np) {
      p = np;
      for (const c of cards) applyParams(c.material, p);
      dust.setColors(p.color2, p.color, 1.6 * p.intensity);
      if (sunDisc) sunDisc.visible = true;
    },
    update(dt) {
      scr.copy(sunPos).project(ctx.camera);
      const behind = scr.z > 1;
      ctx.post.setRays(behind ? 0 : 1.3 * p.intensity, new THREE.Vector2(scr.x * 0.5 + 0.5, scr.y * 0.5 + 0.5), new THREE.Color(p.color));
      for (const c of cards) {
        // billboard around the sun axis
        z.copy(ctx.camera.position).sub(c.position); x.crossVectors(dir, z).normalize(); z.crossVectors(x, dir);
        m4.makeBasis(x, dir, z); c.quaternion.setFromRotationMatrix(m4);
        c.scale.set(c.userData.w * p.scale, 22, 1);
        c.material.uniforms.uOpacity.value = Number(p.shafts ?? 1);
      }
      dust.stream(50, dt, (e) => { e.pos.set(rand(-8, 8), rand(0.3, 6), rand(-8, 4)); e.vel.set(rand(-0.1, 0.1), rand(-0.05, 0.1), rand(-0.1, 0.1)); e.life = rand(4, 8); e.size = rand(0.03, 0.08); });
      void up;
    },
    dispose() { ctx.post.setRays(0); if (sunDisc) sunDisc.visible = false; disposeTree(root); },
  };
}

export const godrays: EffectDef = {
  id: 'godrays', name: 'God rays', category: 'Atmosphere',
  blurb: 'Post pass marches each pixel towards the sun and accumulates only HDR-bright samples (the sun disc), so the standing stones cut shafts; plus soft volumetric cards and lit dust.',
  ref: 'ER Erdtree light over Limgrave / Leyndell (warm gold shafts through haze); Genshin dawn light in Mondstadt and Sumeru forest shafts.',
  period: 0,
  camera: { pos: [7, 1.4, 9], target: [-3, 5, -6] },
  defaults: { style: 'radiant', color: '#ffe2a8', color2: '#fff6dc', scale: 1, intensity: 1, shafts: 1 },
  extra: [{ key: 'shafts', label: 'Shaft cards', type: 'range', min: 0, max: 2, step: 0.05 }],
  create: createGodRays,
};
