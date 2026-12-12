import * as THREE from 'three';
import { RETRIGGER } from '../presets';
import { ANCHOR, BURST_AT, Ctx, EffectId, Instance, Technique, loadTexture } from '../types';

/**
 * Flipbook (sprite-sheet) effects: the motion is pre-rendered into an atlas of
 * frames and played back on a few camera-facing cards, cross-fading between
 * neighbouring frames. A handful of quads instead of hundreds of particles.
 */
interface Sheet {
  url: string;
  cols: number;
  rows: number;
  fps: number;
  loop: boolean;
  /** take alpha from brightness (sheet has a black background) */
  lumaAlpha: boolean;
  /** recolour brightness through the palette instead of using the painted colours */
  remap: boolean;
  additive: number;
  /** cards per copy: [x, y, z, width, height, phase 0..1] */
  cards: number[][];
  at: THREE.Vector3;
  /** lock cards upright (fire columns) instead of full billboarding */
  upright: boolean;
  opacity: number;
}

const SHEETS: Partial<Record<EffectId, Sheet>> = {
  fire: {
    url: '/particles/flipbooks/fire_loop_5x5.png', cols: 5, rows: 5, fps: 18, loop: true, lumaAlpha: true,
    remap: true, additive: 0.45, upright: true, opacity: 1, at: ANCHOR,
    cards: [
      [0, 0.85, 0, 1.5, 1.9, 0], [-0.22, 0.6, 0.12, 1.0, 1.3, 0.37], [0.25, 0.65, -0.1, 1.1, 1.4, 0.71],
    ],
  },
  smoke: {
    url: '/particles/flipbooks/smoke_loop_6x5.png', cols: 6, rows: 5, fps: 12, loop: true, lumaAlpha: false,
    remap: false, additive: 0, upright: false, opacity: 0.75, at: ANCHOR,
    cards: [
      [0, 0.7, 0, 1.5, 1.5, 0], [0.15, 1.5, 0.1, 1.9, 1.9, 0.33], [-0.1, 2.3, -0.1, 2.4, 2.4, 0.66],
    ],
  },
  burst: {
    url: '/particles/flipbooks/explosion_8x8.png', cols: 8, rows: 8, fps: 48, loop: false, lumaAlpha: false,
    remap: true, additive: 0.45, upright: false, opacity: 1, at: BURST_AT,
    cards: [[0, 0.15, 0, 2.7, 2.7, 0]],
  },
};

const VERT = /* glsl */ `
attribute vec3 aOffset;
attribute vec3 aCard; // width, height, phase
uniform float uUpright;
varying vec2 vUv;
varying float vPhase;
void main() {
  vUv = uv;
  vPhase = aCard.z;
  vec4 mv = modelViewMatrix * vec4(aOffset, 1.0);
  vec2 c = position.xy * aCard.xy;
  if (uUpright > 0.5) {
    vec3 upv = (modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
    mv.xyz += vec3(c.x, 0.0, 0.0) + upv * c.y;
  } else {
    mv.xy += c;
  }
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uGrid;
uniform float uFrames;
uniform float uFps;
uniform float uTime;
uniform float uLoop;
uniform float uLumaAlpha;
uniform float uRemap;
uniform float uAdditive;
uniform float uOpacity;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
varying vec2 vUv;
varying float vPhase;
vec4 frame(float f) {
  f = uLoop > 0.5 ? mod(f, uFrames) : min(f, uFrames - 1.0);
  vec2 cell = vec2(mod(f, uGrid.x), uGrid.y - 1.0 - floor(f / uGrid.x));
  return texture2D(uMap, (cell + vUv) / uGrid);
}
void main() {
  float f = uTime * uFps + vPhase * uFrames;
  if (uLoop < 0.5 && f >= uFrames) discard;
  vec4 t = mix(frame(floor(f)), frame(floor(f) + 1.0), fract(f));
  float l = dot(t.rgb, vec3(0.3, 0.45, 0.25));
  float a = (uLumaAlpha > 0.5 ? smoothstep(0.02, 0.3, max(t.r, max(t.g, t.b))) : t.a) * uOpacity;
  vec3 col = t.rgb;
  if (uRemap > 0.5) {
    // brightness -> palette ramp (edge, mid, core, white-hot)
    col = l < 0.6 ? mix(uC2, uC1, l / 0.6) : l < 0.93 ? mix(uC1, uC0, (l - 0.6) / 0.33) : mix(uC0, vec3(1.0), (l - 0.93) / 0.07);
  } else {
    col = mix(col, vec3(1.0), 0.65) * uC1;
  }
  if (a < 0.003) discard;
  // encode first, premultiply after: encoding a premultiplied colour over-brightens faint pixels
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - uAdditive));
}
`;

function create(effect: EffectId, ctx: Ctx): Instance {
  const s = SHEETS[effect]!;
  const copies = ctx.mult;
  const n = s.cards.length * copies;
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const off = new Float32Array(n * 3);
  const card = new Float32Array(n * 3);
  const side = Math.ceil(Math.sqrt(copies));
  for (let c = 0; c < copies; c++) {
    // extra copies are laid out on a grid behind the first so the cost of many instances is visible
    const gx = (c % side) * 2.2;
    const gz = -Math.floor(c / side) * 2.2;
    s.cards.forEach((k, j) => {
      const i = c * s.cards.length + j;
      off.set([s.at.x + k[0] + gx, s.at.y + k[1], s.at.z + k[2] + gz], i * 3);
      card.set([k[3], k[4], k[5] + (s.loop ? c * 0.137 : 0)], i * 3);
    });
  }
  g.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 3));
  g.setAttribute('aCard', new THREE.InstancedBufferAttribute(card, 3));
  g.instanceCount = n;
  const tint = effect === 'smoke' ? ctx.palette.mid.clone().lerp(new THREE.Color('#ffffff'), 0.75) : ctx.palette.mid;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: loadTexture(s.url) },
      uGrid: { value: new THREE.Vector2(s.cols, s.rows) },
      uFrames: { value: s.cols * s.rows },
      uFps: { value: s.fps },
      uTime: { value: 0 },
      uLoop: { value: s.loop ? 1 : 0 },
      uLumaAlpha: { value: s.lumaAlpha ? 1 : 0 },
      uRemap: { value: s.remap ? 1 : 0 },
      uAdditive: { value: s.additive },
      uOpacity: { value: s.opacity },
      uUpright: { value: s.upright ? 1 : 0 },
      uC0: { value: ctx.palette.core },
      uC1: { value: tint },
      uC2: { value: ctx.palette.edge },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  ctx.scene.add(mesh);
  let start = -1e9;
  return {
    update(_dt, time) {
      if (!s.loop && time - start > RETRIGGER) start = time;
      material.uniforms.uTime.value = s.loop ? time : time - start;
    },
    count: () => n,
    trigger() {
      start = -1e9;
    },
    dispose() {
      ctx.scene.remove(mesh);
      g.dispose();
      material.dispose();
    },
    note: `${n} card${n > 1 ? 's' : ''}; "particle count" here multiplies whole copies of the effect.`,
  };
}

export const flipbook: Technique = {
  id: 'flipbook',
  label: 'Flipbook sprite sheets',
  blurb:
    'Pre-rendered CC0 animation sheets from OpenGameArt played on a few billboard cards with frame cross-fade and palette recolouring. Only fire, smoke and hit burst have sheets.',
  effects: ['fire', 'smoke', 'burst'],
  mults: [1, 25, 100, 400],
  backend: 'webgl',
  create,
};
