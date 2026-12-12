import * as THREE from 'three';
import { fxMaterial } from '../core/glsl';
import { Particles, rand, randDir } from '../core/particles';
import { Ribbon } from '../core/trail';
import { disposeTree, type Effect, type EffectDef, type FxContext, type FxParams } from '../core/types';
import { applyParams, clamp01, driveLight, ease, fxUniforms, makeOrb, sparkShape, V } from './util';

const VERT = /* glsl */ `
varying vec3 vN; varying vec3 vV; varying vec3 vO;
void main(){
  vO = position; vN = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */ `
uniform vec3 uColor, uColor2; uniform float uIntensity, uStyle, uOpacity;
varying vec3 vN; varying vec3 vV; varying vec3 vO;
void main(){
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float n = nz(vec2(vO.x * 1.5 + 0.2, vO.y * 0.6 - uTime * 0.5)).b;
  vec3 c; float a; float body = uBody;
  if (uStyle < 0.5) {
    float rim = smoothstep(0.45, 0.55, f);
    c = mix(uColor, uColor2, bands(sat(vO.y * 0.7 + 0.3), 3.0)) * uIntensity * 1.3; c = mix(c, vec3(2.2), rim);
    a = 0.92;
  } else if (uStyle < 1.5) {
    a = 0.3 + pow(f, 1.5) * 0.7 + n * n * 0.6;
    c = uColor * uIntensity * (0.8 + n * 1.6) + vec3(2.2) * pow(f, 3.0) + uColor2 * pow(n, 6.0) * 5.0; body *= 0.5;
  } else { a = 0.95 * smoothstep(0.2, 0.4, n + 0.35 + (1.0 - f) * 0.3); c = uColor * 0.11; body = 1.0; }
  gl_FragColor = fx(c, a * uOpacity, body);
}`;

/** Sword built from a lofted diamond cross-section: blade, crossguard, grip. Points along +Y, 1.6 units long. */
function bladeGeometry(): THREE.BufferGeometry {
  const prof: [number, number, number][] = [ // y, half-width, half-thickness
    [1.0, 0.0, 0.0], [0.82, 0.075, 0.016], [0.1, 0.1, 0.022], [0.06, 0.26, 0.03], [0.0, 0.26, 0.03], [-0.02, 0.04, 0.03], [-0.42, 0.035, 0.03], [-0.5, 0.07, 0.05], [-0.6, 0.0, 0.0],
  ];
  const pos: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < prof.length - 1; i++) {
    const [y0, w0, t0] = prof[i], [y1, w1, t1] = prof[i + 1];
    const ring = (y: number, w: number, t: number) => [[w, y, 0], [0, y, t], [-w, y, 0], [0, y, -t]];
    const A = ring(y0, w0, t0), B = ring(y1, w1, t1);
    for (let k = 0; k < 4; k++) quad(A[k], A[(k + 1) % 4], B[(k + 1) % 4], B[k]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Spectral blade phalanx: conjured one by one above the caster, hover, then launch in sequence with ribbon trails. */
export function createPhalanx(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const N = 5, geo = bladeGeometry();
  const mat = fxMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: fxUniforms() });
  const blades: THREE.Mesh[] = [], trails: Ribbon[] = [], pops: ReturnType<typeof makeOrb>[] = [];
  const home: THREE.Vector3[] = [];
  for (let i = 0; i < N; i++) {
    const b = new THREE.Mesh(geo, mat); b.renderOrder = 4;
    const a = ((i - (N - 1) / 2) / (N - 1)) * 2.2;
    home.push(V(Math.sin(a) * 1.9, 2.5 + Math.cos(a) * 0.9, -0.5));
    const tr = new Ribbon(24), pop = makeOrb(1);
    blades.push(b); trails.push(tr); pops.push(pop);
    root.add(tr.mesh, b, pop);
  }
  const sparks = new Particles({ capacity: 400, drag: 2.5, gravity: V(0, -4, 0), spin: 5, size1: 0.2 });
  root.add(sparks.mesh);
  let p: FxParams; let t = 0; const target = V(0.5, 0.9, 9), pos = V(), q = new THREE.Quaternion(), dir = V(), up = V(0, 1, 0);
  const landed: boolean[] = new Array(N).fill(false);
  return {
    object: root,
    trigger() { t = 0; landed.fill(false); trails.forEach((tr, i) => tr.reset(home[i])); },
    set(np) {
      p = np; applyParams(mat, p);
      for (const m of [...trails.map((x) => x.material), ...pops.map((x) => x.material)]) applyParams(m, p);
      trails.forEach((tr) => { tr.u.uWidth.value = 0.3 * p.scale; });
      sparks.setShape(sparkShape(p.style));
      sparks.setColors(p.style === 'ink' ? '#111' : '#ffffff', p.style === 'ink' ? '#111' : p.color, 2 * p.intensity);
      sparks.u.uPBody.value = p.style === 'ink' ? 1 : -1;
    },
    update(dt) {
      for (let i = 0; i < N; i++) {
        const b = blades[i], born = i * 0.14, fire = 1.7 + i * 0.16;
        const appear = ease.out3(clamp01((t - born) / 0.3));
        const fly = clamp01((t - fire) / 0.32);
        const h = home[i];
        pos.copy(h); pos.y += Math.sin(t * 2.2 + i) * 0.08;
        if (fly > 0) { pos.lerp(target, fly * fly); pos.x += (i - 2) * 0.5 * fly; }
        dir.copy(target).setX(target.x + (i - 2) * 0.5).sub(h).normalize();
        // point down while idle, swing to the target just before launch
        const aim = ease.inOut(clamp01((t - fire + 0.35) / 0.3));
        dir.lerp(V(0, -1, 0), 1 - aim).normalize();
        q.setFromUnitVectors(up, dir);
        b.position.copy(pos); b.quaternion.copy(q);
        b.scale.setScalar(p.scale * appear * 1.5);
        b.visible = appear > 0 && fly < 1;
        pops[i].position.copy(h);
        pops[i].material.uniforms.uScale.value = p.scale * 2.2 * Math.sin(appear * Math.PI);
        pops[i].material.uniforms.uOpacity.value = appear > 0 && appear < 1 ? 1 : 0;
        trails[i].u.uOpacity.value = fly > 0 ? 1 : 0;
        if (dt > 0) trails[i].push(fly >= 1 ? target : pos);
        if (fly >= 1 && !landed[i]) {
          landed[i] = true;
          const at = pos.clone();
          sparks.burst(45, (e) => { e.pos.copy(at); randDir(e.vel).multiplyScalar(rand(2, 8)); e.vel.y = Math.abs(e.vel.y); e.life = rand(0.3, 0.8); e.size = rand(0.07, 0.18) * p.scale; });
          driveLight(ctx, at, p.color, 40 * p.intensity);
        }
      }
      driveLight(ctx, V(0, 2.6, 0.5), p.color, 8 * p.intensity * clamp01(1.9 - t * 0.6));
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

export const phalanx: EffectDef = {
  id: 'phalanx', name: 'Spectral blades', category: 'Mesh',
  blurb: 'Lofted sword meshes with a fresnel-glass shader, conjured in a fan above the caster and launched in sequence with ribbon trails.',
  ref: 'ER Glintblade Phalanx / Carian Phalanx (arc of blue glass swords overhead, firing one by one); Genshin Xiao / Keqing conjured blades (solid colour, white rim).',
  period: 3.4, dummy: true,
  camera: { pos: [4.5, 2.6, 8.5], target: [0, 1.8, 2] },
  defaults: { style: 'glintstone', color: '#4d9dff', color2: '#d6ecff', scale: 1, intensity: 1 },
  palettes: { radiant: ['#ffb52e', '#fff3c0'], glintstone: ['#4d9dff', '#d6ecff'], ink: ['#15151c', '#d8402a'] },
  create: createPhalanx,
};
