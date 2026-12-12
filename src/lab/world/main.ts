import * as THREE from 'three';
import type { GuardDir } from './enemy';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadHeightfield } from '../terrain/heightfield';
import { loadTextureArray, makeTerrainMaterial, terrainGlobals, type LayerDef } from '../terrain/terrainMaterial';
import { inhouse } from '../vegetation/assets';
import { makeGrass } from '../vegetation/grass';
import { leafKinds, palettes, shared as vegShared } from '../vegetation/env';
import { createSkyDome } from '../sky/skyDome';
import { createCloudCards } from '../sky/assetClouds';
import { createFlakes } from '../sky/weather';
import { U as skyU } from '../sky/shared';
import { renameUal2Clip } from '../animsets/retarget';
import { Retargeter } from '../styles/retarget';
import { FxRunner, type FxHandle } from './fx';
import { createSanctuary } from './environment';
import { WorldPhysics, flatDir } from './physics';
import { WorldPost, type PostQuality } from './post';
import type { PostPipeline } from '../vfx/core/post';
import { SKINS, loadSkin, sourcePose, handFit, retarget, type Skin, type SkinId } from './skins';
import { WeaponsRig, type CharId, type Weapon, type WeaponPoseInput } from './weapons';
import { createDuelist } from './enemy';
import { DuelEngagement } from './duelMode';
import { applyParams, makeOrb } from '../vfx/effects/util';
import { Ribbon } from '../vfx/core/trail';
import { disposeTree, type FxParams, type FxStyle } from '../vfx/core/types';

// Movement & combat tuning
const SPEED = { crouch: 1.5, walk: 2.0, jog: 4.4, sprint: 7.2 };
const ACCEL = 16;
const BRAKE = 11;
const REVERSE_ACCEL = 9;
const AIR_CONTROL = 0.25;
const TURN_RATE = 10;
const GRAVITY = 22;
const JUMP_SPEED = 7.4;
const DASH_SPEED = 12.5;
const DASH_TIME = 0.62;
const TAP_MS = 180;
const MELEE_REACH = 2.4;

type SpellId = 'bolt' | 'burst' | 'beam' | 'lightning' | 'phalanx' | 'sigil' | 'ward';
type TreeId = 'kabbalah' | 'vedic' | 'daoist';
const HOLD_MS = 190;
const CHARGE_MS = 1300;
const WEAPON_LABEL: Record<Weapon, string> = { fists: 'Fists', sword: 'Sword', staff: 'Staff' };
const SPELL_LABEL: Record<SpellId, string> = {
  bolt: 'Bolt',
  burst: 'Burst',
  beam: 'Beam',
  lightning: 'Lightning',
  phalanx: 'Spectral Blades',
  sigil: 'Sigil Trap',
  ward: 'Ward',
};
const SPELL_NOTE: Record<SpellId, string> = {
  bolt: 'Basic projectile',
  burst: 'Close-range shockwave around you',
  beam: 'Sustained ray that tracks your aim',
  lightning: 'Strike at the reticle',
  phalanx: 'Five blades that fall on the target',
  sigil: 'Ground seal that detonates after 3 s',
  ward: 'Glyph shield around you',
};
const WHEEL: { label: string; weapon: Weapon }[] = [
  { label: 'Sword', weapon: 'sword' },
  { label: 'Staff', weapon: 'staff' },
  { label: 'Fists', weapon: 'fists' },
];
/** Each tree lists its abilities from basic to advanced; `cycle` is what E steps through by default. */
const TREES: { id: TreeId; label: string; color: number; abilities: SpellId[]; cycle: SpellId[] }[] = [
  { id: 'kabbalah', label: 'Kabbalah', color: 0x9fd0ff, abilities: ['bolt', 'beam', 'ward', 'sigil'], cycle: ['bolt', 'beam'] },
  { id: 'vedic', label: 'Vedic', color: 0xffb04a, abilities: ['bolt', 'burst', 'sigil'], cycle: ['bolt', 'burst'] },
  { id: 'daoist', label: 'Daoist', color: 0x7fe6b8, abilities: ['bolt', 'lightning', 'phalanx', 'sigil'], cycle: ['bolt', 'lightning'] },
];
const TUTORIAL: { on: string; text: string }[] = [
  { on: 'move', text: 'Move with <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> and look with the mouse. Hold <kbd>Shift</kbd> to sprint.' },
  { on: 'roll', text: 'Tap <kbd>Shift</kbd> to roll. Rolling through an attack avoids it.' },
  { on: 'weapon-sword', text: 'Press <kbd>2</kbd> to draw the Sword. (<kbd>1</kbd> Fists, <kbd>3</kbd> Staff; the bar at the bottom shows what you hold.)' },
  { on: 'melee-quick', text: 'Press <kbd>Left click</kbd>, drag slightly left, up or right, and release to slash into that lane. Releasing without a drag cancels.' },
  { on: 'melee-charged', text: 'Hold <kbd>Left click</kbd> longer before releasing for a heavy attack. You can charge before or after the drag.' },
  { on: 'guard', text: 'Hold <kbd>Right click</kbd> to guard. Flick the mouse left, up or right to match the red arrow on the enemy. The enemy only blocks your attack if its blue arrow is on the lane you dragged to.' },
  { on: 'melee-stance', text: 'While guarding, <kbd>Left click</kbd> for a different attack.' },
  { on: 'weapon-staff', text: 'Press <kbd>3</kbd> for the Staff. It casts your current spell at the dot.' },
  { on: 'cast-quick', text: 'Tap <kbd>Left click</kbd> to cast at the dot. Exact when you stand or walk, less accurate the faster you run.' },
  { on: 'cast-charged', text: 'Hold <kbd>Left click</kbd>, then release, for a stronger charged cast.' },
  { on: 'ability', text: 'With the Staff out, <kbd>Right click</kbd> switches to the next spell.' },
  { on: 'tree', text: 'Press <kbd>Tab</kbd> to switch tree: Kabbalah, Vedic, Daoist. Each has its own abilities.' },
  { on: 'inventory', text: 'Press <kbd>I</kbd> for the inventory. Click abilities there to choose which spells <kbd>Right click</kbd> cycles through.' },
  { on: 'lock', text: 'Click <kbd>Middle mouse</kbd> to lock on to the enemy. Click again to release.' },
  { on: 'duel-enter', text: 'Near the duelist, press <kbd>E</kbd> (or <kbd>Middle mouse</kbd>) to enter <strong>1:1 Duel</strong> mode. Press <kbd>E</kbd> again or back away to leave.' },
  { on: 'duel-attack', text: 'In 1:1 Duel, hold <kbd>Left click</kbd> to charge at the centre, drag slightly left / up / right to pick a lane, and release to strike (release at the centre to cancel). Two attacks in the same lane clash.' },
  { on: 'duel-block', text: 'Hold <kbd>Right click</kbd> and drag into an incoming lane just before impact for a timed block or parry (release at the centre to cancel). Nothing persists once the action ends.' },
];
type MoodId = 'teyvat' | 'erdtree' | 'glintstone';

const view = document.getElementById('view')!;
const statusEl = document.getElementById('status')!;
const reticle = document.getElementById('reticle')!;
const aimReticle = document.getElementById('aim-reticle')!;
const hpFill = document.getElementById('target-hp-fill')!;
const startEl = document.getElementById('start')!;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
view.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xbbe2f6, 0.004);
const camera = new THREE.PerspectiveCamera(55, 1, 0.15, 6500);

const hemi = new THREE.HemisphereLight(0xd8f0ff, 0x6fae4a, 1.45);
const sun = new THREE.DirectionalLight(0xfff5dc, 2.8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = sun.shadow.camera.bottom = -24;
sun.shadow.camera.right = sun.shadow.camera.top = 24;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 90;
sun.shadow.bias = -0.0004;
scene.add(hemi, sun, sun.target);

// Sky + 6-way Blender cloud cards + ambient flakes (petals / golden leaves / glowing motes)
const sky = createSkyDome();
scene.add(sky.mesh);
const clouds = createCloudCards();
scene.add(clouds.group);
const flakes = createFlakes(2400);
scene.add(flakes.mesh);

// Simple Web Audio combat & spell SFX (unlocked on first click)
let audioCtx: AudioContext | null = null;
function ensureAudio(): AudioContext | null {
  if (!audioCtx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (Ctor) audioCtx = new Ctor();
  }
  if (audioCtx?.state === 'suspended') void audioCtx.resume();
  return audioCtx;
}
function playWhoosh(pitch = 1): void {
  const ctx = ensureAudio();
  if (!ctx) return;
  const dur = 0.16;
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.sin((i / d.length) * Math.PI);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.setValueAtTime(520 * pitch, ctx.currentTime);
  f.frequency.exponentialRampToValueAtTime(160 * pitch, ctx.currentTime + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.18, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start();
}
function playSpellCast(charged = false): void {
  const ctx = ensureAudio();
  if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = charged ? 'triangle' : 'sine';
  osc.frequency.setValueAtTime(charged ? 640 : 520, t);
  osc.frequency.exponentialRampToValueAtTime(charged ? 1280 : 880, t + 0.14);
  g.gain.setValueAtTime(0.14, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
  osc.connect(g).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.25);
}
function playHit(heavy = false): void {
  const ctx = ensureAudio();
  if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(heavy ? 150 : 210, t);
  osc.frequency.exponentialRampToValueAtTime(42, t + 0.14);
  g.gain.setValueAtTime(heavy ? 0.26 : 0.16, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
  osc.connect(g).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.16);
}

// Moods unifying Sky, Clouds, Flakes, Lighting, Vegetation Palette, Terrain Paint, and Spell Accent
interface MoodConfig {
  label: string;
  vegPalette: keyof typeof palettes;
  terrainPaint: number;
  zenith: string;
  mid: string;
  horizon: string;
  ground: string;
  sunTint: string;
  sunTintAmt: number;
  sunElev: number;
  sunAzim: number;
  sunColor: string;
  lightColor: string;
  lightIntensity: number;
  ambSky: string;
  ambGround: string;
  ambIntensity: number;
  fogColor: string;
  fogDensity: number;
  cloudLit: string;
  cloudShade: string;
  cloudToon: number;
  stars: number;
  nebula: number;
  flakeType: number;
  flakeColA: string;
  flakeColB: string;
  spellColor: number;
  spellEmissive: number;
  exposure: number;
}

const MOODS: Record<MoodId, MoodConfig> = {
  teyvat: {
    label: 'Teyvat Day',
    vegPalette: 'meadow',
    terrainPaint: 0.9,
    zenith: '#1f64d6',
    mid: '#4aa0ef',
    horizon: '#b8e8fa',
    ground: '#8ab8d4',
    sunTint: '#fff2cc',
    sunTintAmt: 0.3,
    sunElev: 50,
    sunAzim: 38,
    sunColor: '#fff6e0',
    lightColor: '#fff4dc',
    lightIntensity: 2.8,
    ambSky: '#a8d2ff',
    ambGround: '#6ea64c',
    ambIntensity: 1.4,
    fogColor: '#bfe6f8',
    fogDensity: 0.0038,
    cloudLit: '#ffffff',
    cloudShade: '#9dbef0',
    cloudToon: 0.6,
    stars: 0,
    nebula: 0,
    flakeType: 0, // sakura petals
    flakeColA: '#ffd8ea',
    flakeColB: '#fff6fa',
    spellColor: 0x76d4ff,
    spellEmissive: 0x3ba8ff,
    exposure: 1.05,
  },
  erdtree: {
    label: 'Erdtree Gold',
    vegPalette: 'altus',
    terrainPaint: 0.35,
    zenith: '#3e5e96',
    mid: '#c69e52',
    horizon: '#ffe7a6',
    ground: '#a88a50',
    sunTint: '#ffbe66',
    sunTintAmt: 0.9,
    sunElev: 22,
    sunAzim: -48,
    sunColor: '#ffe099',
    lightColor: '#ffd485',
    lightIntensity: 3.1,
    ambSky: '#ffd996',
    ambGround: '#7a6332',
    ambIntensity: 1.15,
    fogColor: '#ebd08a',
    fogDensity: 0.0052,
    cloudLit: '#ffefc8',
    cloudShade: '#b88f64',
    cloudToon: 0.2,
    stars: 0,
    nebula: 0,
    flakeType: 1, // golden leaves
    flakeColA: '#ffd466',
    flakeColB: '#fff0aa',
    spellColor: 0xffdf78,
    spellEmissive: 0xffaa2b,
    exposure: 1.08,
  },
  glintstone: {
    label: 'Glintstone Night',
    vegPalette: 'dusk',
    terrainPaint: 0.3,
    zenith: '#0a1442',
    mid: '#1b3178',
    horizon: '#4a68b4',
    ground: '#1e2c58',
    sunTint: '#5d7fe0',
    sunTintAmt: 0.2,
    sunElev: -18,
    sunAzim: 140,
    sunColor: '#a8c8ff',
    lightColor: '#9fc4ff',
    lightIntensity: 1.65,
    ambSky: '#4f73d0',
    ambGround: '#243054',
    ambIntensity: 1.05,
    fogColor: '#293e78',
    fogDensity: 0.0058,
    cloudLit: '#8aa4e6',
    cloudShade: '#1c295c',
    cloudToon: 0.25,
    stars: 1.0,
    nebula: 0.55,
    flakeType: 3, // glowing motes
    flakeColA: '#78d2ff',
    flakeColB: '#c8a8ff',
    spellColor: 0x62c4ff,
    spellEmissive: 0x3b7bff,
    exposure: 1.15,
  },
};

let currentMood: MoodId = 'teyvat';
let currentChar: CharId = 'vita';

const sunVec = new THREE.Vector3(0.45, 0.78, 0.42).normalize();

let fxRunner: FxRunner | null = null;
const post = new WorldPost(renderer, scene, camera, {
  initialQuality: 'low',
  hasActiveFx: () => fxRunner?.hasActive() ?? false,
});
function applyPostQuality(q: PostQuality): void {
  post.setQuality(q);
  const actual = post.getQuality();
  document.querySelectorAll<HTMLButtonElement>('#switcher button[data-post]').forEach((b) => {
    b.classList.toggle('active', b.dataset.post === actual);
    if (!post.supported && b.dataset.post !== 'off') b.disabled = true;
  });
}
const MOOD_FX: Record<MoodId, { style: FxStyle; body: number }> = {
  teyvat: { style: 'radiant', body: 0.9 },
  erdtree: { style: 'radiant', body: 0.75 },
  glintstone: { style: 'glintstone', body: 0.3 },
};

function applyMood(id: MoodId): void {
  currentMood = id;
  if (fxRunner) {
    fxRunner.style = MOOD_FX[id].style;
    fxRunner.setBody(MOOD_FX[id].body);
  }
  post.setMood(id);
  const m = MOODS[id];
  const el = THREE.MathUtils.degToRad(m.sunElev);
  const az = THREE.MathUtils.degToRad(m.sunAzim);
  sunVec.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
  const moonVec = new THREE.Vector3(-0.35, 0.58, -0.73).normalize();
  const lightDir = m.sunElev > 2 ? sunVec : moonVec;

  skyU.uSunDir.value.copy(sunVec);
  skyU.uMoonDir.value.copy(moonVec);
  skyU.uLightDir.value.copy(lightDir);
  skyU.uLightColor.value.set(m.lightColor);
  skyU.uFogColor.value.set(m.fogColor);
  skyU.uFogSunColor.value.set(m.sunTint);

  sky.uniforms.uZenith.value.set(m.zenith);
  sky.uniforms.uMid.value.set(m.mid);
  sky.uniforms.uHorizon.value.set(m.horizon);
  sky.uniforms.uGround.value.set(m.ground);
  sky.uniforms.uSunTint.value.set(m.sunTint);
  sky.uniforms.uSunTintAmt.value = m.sunTintAmt;
  sky.uniforms.uSunColor.value.set(m.sunColor);
  sky.uniforms.uSunGlow.value = 0.65;
  sky.uniforms.uMoonColor.value.set('#e2ecff');
  sky.uniforms.uMoonSize.value = 0.045;
  sky.uniforms.uMoonGlow.value = m.stars > 0 ? 0.45 : 0.1;
  sky.uniforms.uStars.value = m.stars;
  sky.uniforms.uNebula.value = m.nebula;
  sky.uniforms.uNebulaA.value.set('#4a3aa0');
  sky.uniforms.uNebulaB.value.set('#4c9ad8');
  sky.uniforms.uCloudLit.value.set(m.cloudLit);
  sky.uniforms.uCloudShade.value.set(m.cloudShade);
  sky.uniforms.uCloudToon.value = m.cloudToon;

  clouds.uniforms.uLit.value.set(m.cloudLit);
  clouds.uniforms.uShade.value.set(m.cloudShade);
  clouds.uniforms.uHaze.value.set(m.fogColor);
  clouds.uniforms.uSunColor.value.set(m.sunColor);
  clouds.uniforms.uCover.value = 0.55;
  clouds.uniforms.uToon.value = m.cloudToon;

  flakes.uniforms.uType.value = m.flakeType;
  flakes.uniforms.uAmount.value = 0.55;
  flakes.uniforms.uWind.value.set(2.8, 0, 1.4);
  flakes.uniforms.uColA.value.set(m.flakeColA);
  flakes.uniforms.uColB.value.set(m.flakeColB);
  flakes.mat.blending = m.flakeType === 3 ? THREE.AdditiveBlending : THREE.NormalBlending;

  sun.color.set(m.lightColor);
  sun.intensity = m.lightIntensity;
  hemi.color.set(m.ambSky);
  hemi.groundColor.set(m.ambGround);
  hemi.intensity = m.ambIntensity;
  const fog = scene.fog as THREE.FogExp2;
  fog.color.set(m.fogColor);
  fog.density = m.fogDensity;
  renderer.toneMappingExposure = m.exposure;

  // Sync vegetation shared palette uniforms
  const p = palettes[m.vegPalette] ?? palettes.meadow;
  vegShared.uSkyTop.value.setHex(p.skyTop);
  vegShared.uSkyHorizon.value.setHex(p.skyHorizon);
  vegShared.uFogColor.value.set(m.fogColor);
  vegShared.uFogDensity.value = m.fogDensity;
  vegShared.uSunColor.value.set(m.lightColor);
  vegShared.uSunDir.value.copy(lightDir);
  vegShared.uShadowTint.value.setHex(p.shadowTint);
  vegShared.uShadowStrength.value = p.shadowStrength * 0.4;
  vegShared.uGroundA.value.setHex(p.groundA);
  vegShared.uGroundB.value.setHex(p.groundB);
  vegShared.uGrassTipA.value.setHex(p.grassTipA);
  vegShared.uGrassTipB.value.setHex(p.grassTipB);
  vegShared.uGustTint.value.setHex(p.gust);
  vegShared.uBark.value.setHex(p.bark);
  for (const k of Object.keys(leafKinds)) {
    const c = p.kinds[k];
    const lk = leafKinds[k];
    lk.shadow.value.setHex(c[0]);
    lk.mid.value.setHex(c[1]);
    lk.light.value.setHex(c[2]);
    lk.emissive.value.setHex(c[3] ?? 0);
  }
  terrainGlobals.uPaint.value = m.terrainPaint;

  document.querySelectorAll<HTMLButtonElement>('#switcher button[data-mood]').forEach((b) => {
    b.classList.toggle('active', b.dataset.mood === id);
  });
}

// Reusable Animator
class Animator {
  mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private loco?: THREE.AnimationAction;
  private oneShot?: THREE.AnimationAction;
  private onDone?: () => void;
  private upper?: THREE.AnimationAction;
  private upperDone?: () => void;
  private upperLoop?: THREE.AnimationAction;
  private upperActions = new Map<string, THREE.AnimationAction>();
  private clips = new Map<string, THREE.AnimationClip>();

  constructor(root: THREE.Object3D, clips: THREE.AnimationClip[]) {
    this.mixer = new THREE.AnimationMixer(root);
    for (const c of clips) {
      this.actions.set(c.name, this.mixer.clipAction(c));
      this.clips.set(c.name, c);
    }
    this.mixer.addEventListener('finished', (e) => {
      if (e.action === this.upper) {
        const done = this.upperDone;
        this.upper = undefined;
        this.upperDone = undefined;
        e.action.fadeOut(0.16);
        done?.();
        return;
      }
      if (e.action !== this.oneShot) return;
      const done = this.onDone;
      this.endOneShot(0.18);
      done?.();
    });
  }

  get busy(): boolean {
    return !!this.oneShot || !!this.upper;
  }

  /** Spine, arms and head only, so the clip can play over whatever the legs are doing. */
  private upperAction(name: string): THREE.AnimationAction | undefined {
    let a = this.upperActions.get(name);
    const src = this.clips.get(name);
    if (!a && src) {
      const tracks = src.tracks.filter((t) => UPPER_TRACK.test(t.name));
      a = this.mixer.clipAction(new THREE.AnimationClip(`${name}__upper`, src.duration, tracks));
      this.upperActions.set(name, a);
    }
    return a;
  }

  /** One-shot on the upper body. Its weight dwarfs locomotion's, so it wins on the bones it owns. */
  playUpper(name: string, timeScale = 1, fade = 0.08, onDone?: () => void): void {
    const next = this.upperAction(name);
    if (!next) {
      onDone?.();
      return;
    }
    if (this.upper && this.upper !== next) this.upper.fadeOut(fade);
    next.reset();
    next.setLoop(THREE.LoopOnce, 1);
    next.clampWhenFinished = true;
    next.timeScale = timeScale;
    next.setEffectiveWeight(UPPER_WEIGHT).fadeIn(fade).play();
    this.upper = next;
    this.upperDone = onDone;
  }

  /** Looping upper-body pose (guard) held over locomotion; null clears it. */
  setUpperLoop(name: string | null, fade = 0.15): void {
    const next = name ? this.upperAction(name) : undefined;
    if (next === this.upperLoop) return;
    this.upperLoop?.fadeOut(fade);
    if (next) next.reset().setEffectiveWeight(UPPER_WEIGHT).fadeIn(fade).play();
    this.upperLoop = next;
  }

  has(name: string): boolean {
    return this.actions.has(name);
  }

  setLoco(name: string, timeScale = 1, fade = 0.2): void {
    const next = this.actions.get(name) ?? this.actions.get('Idle_Loop');
    if (!next) return;
    next.timeScale = timeScale;
    if (next === this.loco) return;
    next.reset().setEffectiveWeight(1).play();
    if (this.oneShot) next.setEffectiveWeight(0);
    else if (this.loco) this.loco.crossFadeTo(next, fade, false);
    const prev = this.loco;
    this.loco = next;
    if (this.oneShot && prev) prev.stop();
  }

  playOnce(name: string, timeScale = 1, fade = 0.08, onDone?: () => void): void {
    const next = this.actions.get(name);
    if (!next) {
      onDone?.();
      return;
    }
    const prev = this.oneShot ?? this.loco;
    next.reset();
    next.setLoop(THREE.LoopOnce, 1);
    next.clampWhenFinished = true;
    next.timeScale = timeScale;
    next.setEffectiveWeight(1).play();
    if (prev && prev !== next) prev.crossFadeTo(next, fade, false);
    this.oneShot = next;
    this.onDone = onDone;
  }

  endOneShot(fade = 0.18): void {
    if (!this.oneShot) return;
    const o = this.oneShot;
    this.oneShot = undefined;
    this.onDone = undefined;
    if (this.loco) {
      this.loco.reset().setEffectiveWeight(1).play();
      o.crossFadeTo(this.loco, fade, false);
    } else o.fadeOut(fade);
  }

  resetForExternal(): void {
    this.oneShot = undefined;
    this.onDone = undefined;
    this.upper = undefined;
    this.upperDone = undefined;
    this.mixer.stopAllAction();
  }
}

/** Ribbon swept by the real blade: each frame adds the blade's base and tip, so the arc is the swing itself. */
class BladeTrail {
  mesh: THREE.Mesh;
  private pos: Float32Array;
  private alpha: Float32Array;
  private ages: number[] = [];
  private pts: THREE.Vector3[] = [];
  private static N = 28;
  private static LIFE = 0.2;

  constructor() {
    const n = BladeTrail.N;
    this.pos = new Float32Array(n * 2 * 3);
    this.alpha = new Float32Array(n * 2);
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    g.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(0xffffff) } },
      vertexShader: 'attribute float aAlpha; varying float vA; varying float vEdge; void main(){ vA = aAlpha; vEdge = mod(float(gl_VertexID), 2.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 uColor; varying float vA; varying float vEdge; void main(){ float e = smoothstep(0.0, 1.0, vEdge); gl_FragColor = vec4(mix(uColor, vec3(1.0), e * e * 0.7) * (0.5 + 1.6 * e * e), vA * (0.15 + 0.85 * e)); }',
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  /** Pass base/tip while swinging; pass nothing to let the ribbon fade out. */
  update(dt: number, color: number, base?: THREE.Vector3, tip?: THREE.Vector3): void {
    for (let i = 0; i < this.ages.length; i++) this.ages[i] += dt;
    while (this.ages.length && this.ages[0] > BladeTrail.LIFE) {
      this.ages.shift();
      this.pts.splice(0, 2);
    }
    if (base && tip) {
      this.ages.push(0);
      this.pts.push(base.clone(), tip.clone());
      if (this.ages.length > BladeTrail.N) {
        this.ages.shift();
        this.pts.splice(0, 2);
      }
    }
    const n = this.ages.length;
    for (let i = 0; i < BladeTrail.N; i++) {
      const j = Math.min(i, n - 1);
      for (let k = 0; k < 2; k++) {
        const p = j >= 0 ? this.pts[j * 2 + k] : undefined;
        this.pos.set(p ? [p.x, p.y, p.z] : [0, 0, 0], (i * 2 + k) * 3);
        this.alpha[i * 2 + k] = j >= 0 && i < n ? 1 - this.ages[j] / BladeTrail.LIFE : 0;
      }
    }
    this.mesh.visible = n > 1;
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    (this.mesh.material as THREE.ShaderMaterial).uniforms.uColor.value.set(color);
  }
}

const UPPER_TRACK = /^DEF-(head|neck|f_|thumb|hand|forearm|upper_arm|shoulder|spine00[1-3])/;
const UPPER_WEIGHT = 30;

const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

function applyWorldDelta(bone: THREE.Bone, worldDelta: THREE.Quaternion): void {
  const parentQuat = new THREE.Quaternion();
  bone.parent!.getWorldQuaternion(parentQuat);
  const boneWorld = new THREE.Quaternion();
  bone.getWorldQuaternion(boneWorld);
  boneWorld.premultiply(worldDelta);
  bone.quaternion.copy(parentQuat.invert().multiply(boneWorld));
  bone.updateMatrixWorld(true);
}

function solveTwoBoneIK(thigh: THREE.Bone, shin: THREE.Bone, foot: THREE.Bone, target: THREE.Vector3): void {
  const a = thigh.getWorldPosition(new THREE.Vector3());
  const b = shin.getWorldPosition(new THREE.Vector3());
  const c = foot.getWorldPosition(new THREE.Vector3());
  const ab = b.clone().sub(a);
  const bc = c.clone().sub(b);
  const l1 = ab.length();
  const l2 = bc.length();
  if (l1 < 1e-4 || l2 < 1e-4) return;
  const at = target.clone().sub(a);
  const d = THREE.MathUtils.clamp(at.length(), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.005);
  const axis = new THREE.Vector3().crossVectors(ab, bc);
  if (axis.lengthSq() < 1e-6) return;
  axis.normalize();
  const curKnee = Math.acos(THREE.MathUtils.clamp(ab.clone().normalize().dot(bc.clone().normalize()), -1, 1));
  const wantKnee = Math.PI - Math.acos(THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
  applyWorldDelta(shin, new THREE.Quaternion().setFromAxisAngle(axis, wantKnee - curKnee));
  const curDir = foot.getWorldPosition(new THREE.Vector3()).sub(a).normalize();
  const wantDir = at.normalize();
  applyWorldDelta(thigh, new THREE.Quaternion().setFromUnitVectors(curDir, wantDir));
}

function measureClipSpeed(root: THREE.Object3D, clip: THREE.AnimationClip, footL: THREE.Bone, footR: THREE.Bone): number {
  const m = new THREE.AnimationMixer(root);
  const act = m.clipAction(clip);
  act.reset().setEffectiveWeight(1).play();
  const N = 32;
  const stepDt = clip.duration / N;
  const pL: THREE.Vector3[] = [];
  const pR: THREE.Vector3[] = [];
  let minY = Infinity;
  for (let i = 0; i < N; i++) {
    m.setTime(i * stepDt);
    root.updateMatrixWorld(true);
    const l = footL.getWorldPosition(new THREE.Vector3());
    const r = footR.getWorldPosition(new THREE.Vector3());
    pL.push(l);
    pR.push(r);
    if (l.y < minY) minY = l.y;
    if (r.y < minY) minY = r.y;
  }
  act.stop();
  m.uncacheRoot(root);
  const speeds: number[] = [];
  for (const pts of [pL, pR]) {
    for (let i = 1; i < N; i++) {
      if (pts[i].y < minY + 0.05 && pts[i - 1].y < minY + 0.05) {
        const dz = pts[i - 1].z - pts[i].z;
        if (dz > 0.002) speeds.push(dz / stepDt);
      }
    }
  }
  if (!speeds.length) return 0;
  speeds.sort((x, y) => x - y);
  return speeds[Math.floor(speeds.length / 2)];
}

// Shader-driven spell VFX helpers (bolts, expanding ground sigils, hit shockwaves)
interface Bolt {
  mesh: THREE.Object3D;
  tail: Ribbon;
  vel: THREE.Vector3;
  life: number;
  dmg: number;
  color: number;
}
interface RingFx {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
}
const bolts: Bolt[] = [];
const rings: RingFx[] = [];

const boltHaloGeo = new THREE.SphereGeometry(0.28, 16, 12);
const ringGeo = new THREE.RingGeometry(0.65, 1.0, 48);
ringGeo.rotateX(-Math.PI / 2);

function spawnSigilRing(pos: THREE.Vector3, color: number, startScale = 0.4, endScale = 2.8, maxAge = 0.55): void {
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(ringGeo, mat);
  mesh.position.copy(pos);
  mesh.position.y += 0.06;
  mesh.scale.setScalar(startScale);
  scene.add(mesh);
  rings.push({ mesh, age: 0, maxAge, startScale, endScale });
}

function spawnImpactBurst(pos: THREE.Vector3, color: number): void {
  spawnSigilRing(pos, color, 0.25, 2.2, 0.35);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(boltHaloGeo, mat);
  mesh.position.copy(pos);
  scene.add(mesh);
  rings.push({ mesh, age: 0, maxAge: 0.28, startScale: 0.5, endScale: 4.2 });
}

async function init(): Promise<void> {
  const loader = new GLTFLoader();
  const TEX = [
    'grass_ground',
    'aerial_grass_rock',
    'rock_face_03',
    'mossy_rock',
    'coast_sand_01',
    'forest_leaves_04',
    'rocky_trail',
    'rock_boulder_dry',
    'cliff_side',
  ] as const;
  const L = (name: (typeof TEX)[number], tile: number, tint: THREE.ColorRepresentation): LayerDef => ({
    tex: TEX.indexOf(name),
    tile,
    tint,
  });

  // Load Terrain, Animations (UAL 1 + UAL 2), Vita VRM, and In-house Blender Props in parallel
  const skinsLoading = Promise.all(SKINS.map((d) => loadSkin(loader, d)));
  const [hf, diffArr, norArr, g1, g2, vitaGltf, gateGltf, swordGltf, staffGltf] = await Promise.all([
    loadHeightfield('/terrain/height/meadow'),
    loadTextureArray(TEX.map((t) => `/terrain/tex/${t}_diff.jpg`), 512, true, 4),
    loadTextureArray(TEX.map((t) => `/terrain/tex/${t}_nor.jpg`), 512, false, 4),
    loader.loadAsync('/models/AnimationLibrary_Godot_Standard.gltf'),
    loader.loadAsync('/animsets/ual2/UAL2_Standard.glb'),
    loader.loadAsync('/styles/character/vita.glb'),
    loader.loadAsync('/inhouse/gate.glb'),
    loader.loadAsync('/inhouse/sword.glb'),
    loader.loadAsync('/inhouse/staff.glb'),
  ]);

  const sanctuary = await createSanctuary({ scene, hf, loader });
  const fx = await FxRunner.create(scene, camera, post as unknown as PostPipeline);
  fxRunner = fx;
  // One permanent light follows the newest bolt, so casting never changes the light count
  // (adding or removing a light makes three.js recompile every lit material).
  const boltLight = new THREE.PointLight(0xffffff, 0, 9);
  scene.add(boltLight);

  terrainGlobals.uDiff.value = diffArr;
  terrainGlobals.uNor.value = norArr;

  const terrainMat = makeTerrainMaterial({
    mode: 'splat',
    splat: hf.splat,
    size: hf.meta.size,
    layers: [
      L('grass_ground', 14, '#7cc64a'),
      L('aerial_grass_rock', 18, '#a6d458'),
      L('rocky_trail', 10, '#d8c59e'),
      L('forest_leaves_04', 12, '#6c9c44'),
    ],
    cliff: L('cliff_side', 14, '#9e9788'),
    cliffRange: [0.18, 0.42],
  });
  const terrainMesh = new THREE.Mesh(hf.geometry, terrainMat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // Pick a clean combat clearing center on the meadow
  const originX = 0;
  const originZ = 0;
  const heightAt = sanctuary.heightAt;

  // Place Blender Moon Gate framing the north edge of the clearing
  const gate = gateGltf.scene;
  gate.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  gate.scale.setScalar(1.35);
  gate.position.set(originX, heightAt(originX, originZ + 17) - 0.15, originZ + 17);
  scene.add(gate);

  // Load & scatter Blender Vegetation (trees, wisteria, bushes, flowers) around the clearing
  const [puffyA, puffyB, erdTree, wisteria, bushA, flowerStar] = await Promise.all([
    inhouse('tree_puffy_a'),
    inhouse('tree_puffy_b'),
    inhouse('tree_erd', { leafKind: 'erd', glowTint: 0xffdf80, glow: 0.7 }),
    inhouse('vine_wisteria', { leafKind: 'blossom' }),
    inhouse('bush_a'),
    inhouse('flower_star'),
  ]);

  const treeSpots: [number, number, THREE.Group, number, number][] = [
    [-16, 12, puffyA, 1.35, 0.4],
    [17, 13, puffyB, 1.4, 2.1],
    [-21, -4, puffyB, 1.5, 1.2],
    [22, -6, puffyA, 1.45, 3.8],
    [0, 29, erdTree, 1.9, 0.6],
    [-12, 23, wisteria, 1.25, 1.5],
    [13, 24, wisteria, 1.2, 4.2],
    [-15, -16, puffyA, 1.3, 5.1],
    [15, -18, puffyB, 1.35, 2.7],
    [-28, 18, erdTree, 1.5, 0.9],
    [28, 16, puffyA, 1.6, 3.3],
    [-8, -24, bushA, 1.5, 0.2],
    [11, -12, bushA, 1.4, 1.9],
    [-11, 8, bushA, 1.3, 4.1],
    [12, 6, bushA, 1.35, 2.4],
    [-9, 14, flowerStar, 1.6, 0.5],
    [9, 14, flowerStar, 1.6, 1.8],
    [-10, -6, flowerStar, 1.5, 3.1],
    [10, -5, flowerStar, 1.5, 4.4],
  ];
  for (const [x, z, proto, s, rot] of treeSpots) {
    const inst = proto.clone(true);
    inst.position.set(x, heightAt(x, z) - 0.1, z);
    inst.scale.setScalar(s);
    inst.rotation.y = rot;
    scene.add(inst);
  }

  // Instanced wind-blown grass snapped to the real terrain heightfield, carving a 9.5m combat clearing
  const grass = makeGrass({
    count: 32000,
    radius: 52,
    height: [0.32, 0.72],
    width: [0.055, 0.095],
    centreBias: 0.72,
    mask: sanctuary.grassMask,
  });
  const gOff = grass.geometry.getAttribute('aOffset') as THREE.InstancedBufferAttribute;
  for (let i = 0; i < gOff.count; i++) {
    const gx = gOff.getX(i);
    const gz = gOff.getZ(i);
    gOff.setY(i, heightAt(gx, gz));
  }
  gOff.needsUpdate = true;
  scene.add(grass);

  // Merge UAL 1 + UAL 2 clips onto the same rig
  const allClips: THREE.AnimationClip[] = [...g1.animations];
  const clipNames = new Set(allClips.map((c) => c.name));
  for (const c of g2.animations) {
    if (!clipNames.has(c.name)) {
      allClips.push(renameUal2Clip(c));
      clipNames.add(c.name);
    }
  }

  const prep = (o: THREE.Object3D) =>
    o.traverse((n) => {
      const m = n as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.frustumCulled = false;
      }
    });

  // Player root + UAL mannequin (drives physics, IK, and Retargeter source) + Vita VRM
  const body = g1.scene;
  prep(body);
  const player = new THREE.Group();
  player.position.set(originX, heightAt(originX, originZ), originZ);
  player.add(body);
  scene.add(player);

  const vita = vitaGltf.scene;
  prep(vita);
  // VRoid models face -Z; rotate inside wrapper so wrapper faces +Z like the UAL source skeleton
  vita.rotation.y = Math.PI;
  const vitaHolder = new THREE.Group();
  vitaHolder.add(vita);
  player.add(vitaHolder);

  const refClip = allClips.find((c) => c.name === 'A_TPose') ?? allClips[0];
  const retargeter = new Retargeter(body, vitaHolder, refClip);

  // Poly Pizza skins: retargeted from the same UAL source skeleton
  const srcPose = sourcePose(body, refClip);
  const skins = new Map<CharId, Skin>();
  for (const s of await skinsLoading) {
    s.holder.visible = false;
    player.add(s.holder);
    skins.set(s.def.id as CharId, s);
  }
  const CHAR_ORDER: CharId[] = ['vita', 'mannequin', ...SKINS.map((s) => s.id)];

  const anim = new Animator(body, allClips);
  const vel = new THREE.Vector3();
  let yaw = 0;
  let vy = 0;
  let grounded = true;
  let dashT = 0;
  const dashDir = new THREE.Vector3();
  let attackT = -1;
  let attackHitAt = 0;
  let attackOnHit: (() => void) | null = null;
  let attackResolved = true;
  let swordCombo = 0;
  let fistCombo = 0;
  let lastAttackAt = 0;

  const bones = new Map<string, THREE.Bone>();
  body.traverse((n) => {
    if ((n as THREE.Bone).isBone) bones.set(n.name, n as THREE.Bone);
  });

  const spineBones = ['DEF-spine.001', 'DEF-spine.002', 'DEF-spine.003']
    .map((n) => bones.get(n) ?? bones.get(n.replace('.', '')))
    .filter((b): b is THREE.Bone => !!b);

  function applyChar(id: CharId): void {
    currentChar = id;
    body.traverse((n) => {
      if ((n as THREE.Mesh).isMesh) n.visible = id === 'mannequin';
    });
    vitaHolder.visible = id === 'vita';
    for (const [k, s] of skins) s.holder.visible = k === id;
    document.querySelectorAll<HTMLButtonElement>('#switcher button[data-char]').forEach((b) => {
      b.classList.toggle('active', b.dataset.char === id);
    });
  }

  // Measure stance-foot speeds
  const clipByName = new Map(allClips.map((c) => [c.name, c]));
  const footL = bones.get('DEF-foot.L') ?? bones.get('DEF-footL');
  const footR = bones.get('DEF-foot.R') ?? bones.get('DEF-footR');
  const clipSpeed = { crouch: SPEED.crouch, walk: SPEED.walk, jog: SPEED.jog, sprint: SPEED.sprint };
  if (footL && footR) {
    const mC = clipByName.get('Crouch_Fwd_Loop') ? measureClipSpeed(body, clipByName.get('Crouch_Fwd_Loop')!, footL, footR) : 0;
    const mW = clipByName.get('Walk_Loop') ? measureClipSpeed(body, clipByName.get('Walk_Loop')!, footL, footR) : 0;
    const mJ = clipByName.get('Jog_Fwd_Loop') ? measureClipSpeed(body, clipByName.get('Jog_Fwd_Loop')!, footL, footR) : 0;
    const mS = clipByName.get('Sprint_Loop') ? measureClipSpeed(body, clipByName.get('Sprint_Loop')!, footL, footR) : 0;
    if (mC > 0.3) clipSpeed.crouch = mC;
    if (mW > 0.3) clipSpeed.walk = mW;
    if (mJ > 0.5) clipSpeed.jog = Math.max(mJ, clipSpeed.walk * 1.2);
    if (mS > 1.0) clipSpeed.sprint = Math.max(mS, clipSpeed.jog * 1.25);
  }

  // Foot locks
  interface FootLock {
    thigh: THREE.Bone;
    shin: THREE.Bone;
    foot: THREE.Bone;
    groundY: number;
    locked: boolean;
    weight: number;
    lockPos: THREE.Vector3;
  }
  const footLocks: FootLock[] = [];
  for (const s of ['L', 'R'] as const) {
    const thigh = bones.get(`DEF-thigh.${s}`) ?? bones.get(`DEF-thigh${s}`);
    const shin = bones.get(`DEF-shin.${s}`) ?? bones.get(`DEF-shin${s}`);
    const foot = bones.get(`DEF-foot.${s}`) ?? bones.get(`DEF-foot${s}`);
    if (thigh && shin && foot) {
      body.updateMatrixWorld(true);
      const localFootY = foot.getWorldPosition(new THREE.Vector3()).y - player.position.y;
      footLocks.push({ thigh, shin, foot, groundY: localFootY, locked: false, weight: 0, lockPos: new THREE.Vector3() });
    }
  }

  const weapons = new WeaponsRig({ body, vita, swordScene: swordGltf.scene, staffScene: staffGltf.scene });
  for (const [id, s] of skins) {
    const fit = handFit(srcPose, s.pose);
    if (s.handR && fit) weapons.addSkin(id as SkinId, s.handR, s.handL, fit);
  }
  // Enemy duelist (enemy.ts): approaches, circles, telegraphs, blocks/dodges; owns the player HP bar
  const duel = await createDuelist({
    scene, camera, clips: allClips, heightAt, player, hpFill,
    spawn: new THREE.Vector3(originX, 0, originZ + 7.5),
    onPlayerHit: (_dmg, heavy, from) => {
      interruptAttack();
      if (heavy) anim.playOnce('Hit_Knockback', 1.2, 0.05, () => anim.playOnce('LayToIdle', 1.5, 0.15));
      else anim.playOnce(Math.random() < 0.5 ? 'Hit_Chest' : 'Hit_Head', 1, 0.05);
      vel.subVectors(player.position, from).setY(0).setLength(heavy ? 4.5 : 1.8);
    },
    onPlayerGuard: (parried) => {
      interruptAttack();
      anim.playOnce('Sword_Block', parried ? 1.8 : 1.4, 0.05);
    },
    onPlayerDown: () => {
      interruptAttack();
      anim.playOnce('Death01', 1, 0.1, () => anim.playOnce('LayToIdle', 1, 0.2));
    },
    impact: (pos, blocked) => impactAt(pos, blocked ? 0xfff2d0 : 0xff7a2e, 0.7),
    sfx: (k) => (k === 'swing' ? playWhoosh(0.55) : k === 'parry' || k === 'cast' ? playSpellCast(k === 'parry') : playHit(k !== 'hurt')),
  });
  const dummy = duel.root;
  function interruptAttack(): void {
    attackT = -1;
    attackOnHit = null;
    attackUpper = false;
    torsoTwistTarget = 0;
    for (let i = pendingHits.length - 1; i >= 0; i--) if (pendingHits[i].radius < 0) pendingHits.splice(i, 1);
  }
  let dummyDown = 0;

  const physics = await WorldPhysics.create(scene, heightAt, { root: duel.root, skeletonRoot: duel.root }, { x: originX, z: originZ });

  const duelMode = new DuelEngagement({
    scene,
    camera,
    clips: allClips,
    heightAt,
    playerRoot: player,
    playerRigRoot: body,
    enemyRoot: duel.root,
    enemyRigRoot: duel.rigRoot,
    resolveCollision: (pos, radius) => physics.resolvePlayerCollision(pos, radius),
    getEnemyHp: () => duel.hp,
    getPlayerHp: () => duel.playerHp,
    isEnemyDown: () => duel.down,
    isPlayerDown: () => duel.playerDown,
    setEnemyExternalDuel: (on) => duel.setExternalDuel(on),
    syncExternalHp: (eHp, pHp) => duel.syncExternalHp(eHp, pHp),
    onEnter: () => {
      interruptAttack();
      rmbHeld = false;
      lmbDownAt = -1;
      charging = false;
      if (chargeFx) {
        chargeFx.stop();
        chargeFx = null;
      }
      dashT = 0;
      vel.set(0, 0, 0);
      locked = true;
      if (weapon !== 'sword') equip('sword');
      interruptAttack();
      pendingHits.length = 0;
      beamT = -1;
      anim.resetForExternal();
    },
    onExit: (outYaw, outPitch) => {
      locked = false;
      rmbHeld = false;
      lmbDownAt = -1;
      camYaw = outYaw;
      camPitch = outPitch;
      vel.set(0, 0, 0);
      anim.setLoco('Sword_Idle');
    },
    onTutorialEvent: (ev) => tut(ev),
  });
  (window as unknown as Record<string, unknown>).__worldDuel = duelMode;

  const hex = (c: number) => `#${new THREE.Color(c).getHexString()}`;
  function impactAt(pos: THREE.Vector3, color: number, scale = 1): void {
    const at = pos.clone();
    fx.play('impact', { life: 0.9, pool: 4, params: { color: hex(color), scale }, place: (h) => h.position.set(at.x, at.y - 1.5, at.z) });
  }

  function hitDummy(dmg: number, heavy = false, from: THREE.Vector3 = player.position, melee = false): void {
    const r = duel.hit(dmg, heavy, melee);
    if (r === 'none' || r === 'dodged') return;
    playHit(heavy || r === 'blocked');
    const hitPos = duel.chest();
    impactAt(hitPos, r === 'blocked' ? 0xfff2d0 : MOODS[currentMood].spellColor, heavy ? 0.75 : 0.5);
    const kbDir = flatDir(from, duel.position);
    if (duel.hp <= 0) {
      physics.activateTargetRagdoll(kbDir, hitPos, heavy ? 8.5 : 4.8);
    } else if (r === 'hit') {
      physics.knockbackTarget(kbDir, heavy ? 6.5 : 2.2);
    } else if (r === 'blocked') {
      physics.knockbackTarget(kbDir, heavy ? 2.4 : 0.9);
    }
    if (duel.down && locked) locked = false;
  }

  // Input & combat state
  const keys = new Set<string>();
  // `?camyaw=0` starts with the camera in front of the hero (character review shots).
  let camYaw = Number(new URLSearchParams(location.search).get('camyaw') ?? Math.PI);
  let camPitch = 0.14;
  let locked = false;
  let weapon: Weapon = 'sword';
  let shiftDownAt = 0;
  let sprintHeld = false;
  let active = false;
  let aiming = false;
  let stance = false;
  let rmbHeld = false;
  let lmbDownAt = -1;
  // Melee: holding left click and dragging picks the lane the attack is released into.
  const dragVec = new THREE.Vector2();
  let dragLane: GuardDir | null = null;
  let charging = false;
  let chargeFx: FxHandle | null = null;
  let spell: SpellId = 'bolt';
  let treeIdx = 0;
  const cycles = TREES.map((t) => new Set<SpellId>(t.cycle));
  const lastInTree: SpellId[] = TREES.map((t) => t.cycle[0]);
  let attackUpper = false;
  let bladeTrailBoost = 1;
  const bladeTrail = new BladeTrail();
  scene.add(bladeTrail.mesh);
  const bladeLen: Partial<Record<CharId, number>> = {};
  const bladeBase = new THREE.Vector3();
  const bladeTip = new THREE.Vector3();
  let torsoTwist = 0;
  let torsoTwistTarget = 0;
  let wheelOpen = false;
  let wheelPick = -1;
  let invOpen = false;
  let timeScale = 1;
  const wheelVec = new THREE.Vector2();
  let beamT = -1;
  let beamPower = 1;
  let beamTick = 0;
  const beamOrigin = new THREE.Vector3();
  const beamDir = new THREE.Vector3(0, 0, 1);
  const pendingHits: { t: number; pos: THREE.Vector3; radius: number; dmg: number }[] = [];
  let aimBlend = 0;
  let landDip = 0;
  let warpYaw = 0;
  let warpBack = false;
  let pointerLockBlocked = false;
  let lastMouseX: number | null = null;
  let lastMouseY: number | null = null;

  const raycaster = new THREE.Raycaster();
  const screenCenter = new THREE.Vector2(0, 0);
  const spellAimPoint = new THREE.Vector3();
  const frameAim = new THREE.Vector3();
  const tmp = new THREE.Vector3();

  // Where the centre reticle points. Marches the heightfield instead of raycasting the
  // 520k-triangle terrain mesh, which cost tens of milliseconds per call.
  function computeAimPoint(): THREE.Vector3 {
    camera.updateMatrixWorld(true);
    raycaster.setFromCamera(screenCenter, camera);
    const o = raycaster.ray.origin;
    const d = raycaster.ray.direction;
    let best = 65;
    if (dummyDown <= 0) {
      const ox = o.x - dummy.position.x;
      const oz = o.z - dummy.position.z;
      const a = d.x * d.x + d.z * d.z;
      const b = 2 * (ox * d.x + oz * d.z);
      const c = ox * ox + oz * oz - 0.45 * 0.45;
      const disc = b * b - 4 * a * c;
      if (a > 1e-6 && disc >= 0) {
        const t = (-b - Math.sqrt(disc)) / (2 * a);
        const y = o.y + d.y * t;
        if (t > 1.5 && t < best && y >= dummy.position.y && y <= dummy.position.y + 1.9) best = t;
      }
    }
    const propHitT = physics.raycastProp(o, d, best);
    if (propHitT !== null && propHitT < best) best = propHitT;
    let prev = 1.5;
    for (let t = 1.5; t < best; t += 0.4 + t * 0.03) {
      if (o.y + d.y * t < heightAt(o.x + d.x * t, o.z + d.z * t)) {
        let lo = prev;
        let hi = t;
        for (let i = 0; i < 6; i++) {
          const mid = (lo + hi) / 2;
          if (o.y + d.y * mid < heightAt(o.x + d.x * mid, o.z + d.z * mid)) hi = mid;
          else lo = mid;
        }
        best = hi;
        break;
      }
      prev = t;
    }
    return o.clone().addScaledVector(d, best);
  }

  const dummyChest = () => new THREE.Vector3(dummy.position.x, dummy.position.y + 1.25, dummy.position.z);
  const groundAt = (p: THREE.Vector3) => new THREE.Vector3(p.x, heightAt(p.x, p.z), p.z);

  function meleeHit(dmg: number, reach: number, heavy = false): void {
    const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const strikePt = player.position.clone().addScaledVector(fwd, reach * 0.65);
    strikePt.y += 1.05;
    physics.impulseAt(strikePt, heavy ? 2.4 : 1.5, heavy ? 6.5 : 2.2, { dir: fwd });
    const dx = dummy.position.x - player.position.x;
    const dz = dummy.position.z - player.position.z;
    if (Math.hypot(dx, dz) < reach && Math.abs(angleDelta(yaw, Math.atan2(dx, dz))) < 0.95) hitDummy(dmg, heavy, player.position, true);
  }

  function slashFx(scale = 1): void {
    // The arc is drawn by bladeTrail from the blade's real motion; this only widens it for heavy swings.
    bladeTrailBoost = scale;
  }

  function slam(power: number): void {
    const at = player.position.clone().add(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(1.2));
    at.y = heightAt(at.x, at.z);
    fx.play('shockwave', { life: 2.2, params: { scale: 0.7 + 0.4 * power }, place: (h) => h.position.copy(at) });
    physics.impulseAt(at, 4.2 + power * 1.4, 7.5 + power * 4.5, { up: 0.55 });
    pendingHits.push({ t: 0.12, pos: at, radius: 3 + power, dmg: 18 + 14 * power });
    playHit(true);
  }

  function spawnBolt(from: THREE.Vector3, dmg: number, speed: number, color: number, scale: number, life: number): void {
    const params = { style: fx.style, color: hex(color), color2: '#ffffff', intensity: 1.3, scale } as FxParams;
    const head = makeOrb(1);
    applyParams(head.material, params);
    head.material.uniforms.uScale.value = 1.5 * scale;
    head.position.copy(from);
    const tail = new Ribbon(28);
    applyParams(tail.material, params);
    tail.u.uWidth.value = 0.42 * scale;
    tail.reset(from);
    scene.add(head, tail.mesh);
    const v = spellAimPoint.clone().sub(from).normalize().multiplyScalar(speed);
    bolts.push({ mesh: head, tail, vel: v, life, dmg, color });
  }

  function castSpell(power: number, fromHand: boolean): void {
    const accent = TREES[treeIdx].color;
    const scale = Math.min(2, 0.55 + 0.45 * power);
    const spawn = weapons.getSpellOrigin(weapon, currentChar, player.position, fromHand);
    const aim = spellAimPoint.clone();
    if (spell === 'bolt') {
      spawnBolt(spawn, 18 * power, 26 + 10 * power, accent, scale, 2.4);
    } else if (spell === 'burst') {
      const at = player.position.clone();
      fx.play('shockwave', { life: 2.2, params: { scale: 0.3 + 0.12 * power }, place: (h) => h.position.copy(at) });
      pendingHits.push({ t: 0.08, pos: at, radius: 3.2 + power, dmg: 26 * power });
    } else if (spell === 'beam') {
      beamT = 0;
      beamTick = 0;
      beamPower = power;
      beamOrigin.copy(spawn);
      beamDir.copy(aim).sub(spawn).normalize();
      const xAxis = new THREE.Vector3(1, 0, 0);
      fx.play('beam', {
        life: 2.5,
        follow: true,
        params: { scale: 0.3 + 0.15 * power },
        place: (h) => {
          h.quaternion.setFromUnitVectors(xAxis, beamDir);
          h.position.copy(beamOrigin).sub(new THREE.Vector3(-5.5, 1.5, 0).applyQuaternion(h.quaternion));
        },
      });
    } else if (spell === 'lightning') {
      const at = groundAt(aim);
      fx.play('lightning', { life: 1.6, pool: 3, params: { scale }, place: (h) => h.position.copy(at) });
      pendingHits.push({ t: 0.1, pos: at, radius: 2.4 * scale, dmg: 34 * power });
    } else if (spell === 'phalanx') {
      const origin = player.position.clone();
      const to = aim.clone().sub(origin).setY(0);
      const s = THREE.MathUtils.clamp(to.length() / 9, 0.5, 2.6);
      const ry = Math.atan2(to.x, to.z);
      fx.play('phalanx', { life: 3.4, params: { scale: Math.min(1.6, scale) }, place: (h) => { h.position.copy(origin); h.rotation.y = ry; h.scale.setScalar(s); } });
      const land = origin.clone().add(new THREE.Vector3(0.5, 0, 9).multiplyScalar(s).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry));
      for (let i = 0; i < 5; i++) pendingHits.push({ t: 1.7 + i * 0.16 + 0.32, pos: land, radius: 2.4, dmg: 9 * power });
    } else if (spell === 'sigil') {
      const at = groundAt(aim);
      at.y += 0.05;
      const id = `sigil-${TREES[treeIdx].id}`;
      fx.play(id, { life: 6.4, params: { scale }, place: (h) => h.position.copy(at) });
      pendingHits.push({ t: 3.3, pos: at, radius: 3.2 * scale, dmg: 45 * power });
    } else {
      fx.play('shield', { life: 4.3, follow: true, params: { scale }, place: (h) => h.position.copy(player.position) });
      if (power > 1.5) fx.play('aura', { life: 3, follow: true, place: (h) => h.position.copy(player.position) });
    }
  }

  /** hold = the button was held past the tap window; charge is 0..1 of the full charge time. */
  function startAttack(hold: boolean, charge: number): void {
    if (duel.playerDown || anim.busy || !grounded || dashT > 0) return;
    tut(weapon === 'staff' ? (aiming ? 'cast-aimed' : hold ? 'cast-charged' : 'cast-quick') : stance ? 'melee-stance' : hold ? 'melee-charged' : 'melee-quick');
    const now = performance.now();
    if (now - lastAttackAt > 1100) {
      swordCombo = 0;
      fistCombo = 0;
    }
    lastAttackAt = now;

    attackResolved = false;
    attackT = 0;
    const framed = aiming || stance;
    const moveSpeed = Math.hypot(vel.x, vel.z);
    const faceYaw = locked && !framed && dummyDown <= 0
      ? Math.atan2(dummy.position.x - player.position.x, dummy.position.z - player.position.z)
      : camYaw + Math.PI;
    // Moving attacks, and every quick throw, play on the upper body only: the legs keep
    // their stride and the torso twists toward the target instead of the whole body snapping round.
    const lunging = stance || (hold && weapon !== 'staff');
    attackUpper = !lunging && (moveSpeed > 0.8 || (weapon === 'staff' && !aiming && !hold));
    if (attackUpper) {
      const off = angleDelta(player.rotation.y, faceYaw);
      torsoTwistTarget = THREE.MathUtils.clamp(off, -1.1, 1.1);
      // Only what the torso cannot reach is turned with the feet.
      yaw += off - torsoTwistTarget;
    } else {
      torsoTwistTarget = 0;
      yaw = faceYaw;
    }
    const play = (name: string, ts: number, fade: number, cb: () => void) =>
      attackUpper ? anim.playUpper(name, ts, fade, cb) : anim.playOnce(name, ts, fade, cb);
    const done = () => {
      attackT = -1;
      attackUpper = false;
      torsoTwistTarget = 0;
    };
    const accent = MOODS[currentMood].spellColor;
    const lunge = (v: number) => vel.set(Math.sin(yaw) * v, 0, Math.cos(yaw) * v);

    if (weapon === 'staff') {
      const quick = !aiming && !hold;
      const power = quick ? 0.6 : 1 + charge * 1.2;
      const target = !aiming && locked && dummyDown <= 0 ? dummyChest() : computeAimPoint();
      if (!aiming) {
        // Hip casts are rough: the quick throw scatters most, a charged one a little.
        // Rougher on the move: about 2x at a jog, 3x at a sprint.
        // Exact when still or walking; scatter grows through jog (about 1x) to sprint (about 2x).
        // Lock-on is not free aim: a locked cast always scatters at least as much as one thrown at a jog.
        const moveK = THREE.MathUtils.clamp((moveSpeed - SPEED.walk) / (SPEED.jog - SPEED.walk), 0, 2.2) + (locked ? 1.2 : 0);
        const spread = (quick ? 0.05 : 0.025) * moveK * target.distanceTo(player.position);
        target.x += (Math.random() - 0.5) * 2 * spread;
        target.y += (Math.random() - 0.5) * spread;
        target.z += (Math.random() - 0.5) * 2 * spread;
      }
      spellAimPoint.copy(target);
      playSpellCast(!quick);
      if (!quick) spawnSigilRing(player.position, accent, 0.5, 1.8 + charge, 0.5);
      attackOnHit = () => castSpell(power, quick);
      if (quick) {
        const qt = weapons.triggerQuickThrow(target, player.position, { has: (n: string) => anim.has(n), playOnce: play }, done);
        attackHitAt = qt.hitAt;
      } else {
        attackHitAt = 0.16;
        play('Spell_Simple_Shoot', 1.15, 0.07, done);
      }
    } else if (weapon === 'sword') {
      if (stance && hold) {
        // Guard + hold: the full heavy string, three hits.
        playWhoosh(0.7);
        const ts = 1.5;
        attackHitAt = 0.55 / ts;
        const dmg = 18 + 16 * charge;
        attackOnHit = () => { slashFx(1.2); meleeHit(dmg, 2.8, true); };
        for (const t of [1.5, 2.6]) pendingHits.push({ t: t / ts, pos: player.position, radius: -2.8, dmg });
        play(anim.has('Sword_Heavy_Combo') ? 'Sword_Heavy_Combo' : 'Sword_Attack', ts, 0.07, done);
      } else if (stance) {
        // Guard + tap: lunging thrust.
        playWhoosh(0.8);
        attackHitAt = 0.34;
        lunge(7.5);
        attackOnHit = () => { slashFx(1); meleeHit(40, 3.1, true); };
        play(anim.has('Sword_Dash') ? 'Sword_Dash' : 'Sword_Attack', 1.1, 0.07, done);
      } else if (hold) {
        // Charged cleave; past 60% charge it also cracks the ground.
        playWhoosh(0.6);
        attackHitAt = 0.42;
        attackOnHit = () => {
          slashFx(1.2 + 0.6 * charge);
          meleeHit(30 + 40 * charge, 2.8 + 0.6 * charge, true);
          if (charge > 0.6) slam(charge);
        };
        play('Sword_Attack', 1.25, 0.07, done);
      } else {
        const comboClips = ['Sword_Regular_A', 'Sword_Regular_B', 'Sword_Regular_C'];
        const chosen = comboClips[swordCombo % 3];
        playWhoosh(1.0 + swordCombo * 0.12);
        swordCombo = (swordCombo + 1) % 3;
        attackHitAt = 0.24;
        const dmg = swordCombo === 0 ? 34 : 24;
        attackOnHit = () => { slashFx(0.9); meleeHit(dmg, MELEE_REACH, dmg > 30); };
        play(anim.has(chosen) ? chosen : 'Sword_Attack', 1.35, 0.06, done);
      }
    } else if (stance && hold) {
      // Guard + hold: shoulder charge.
      playWhoosh(0.8);
      attackHitAt = 0.35;
      lunge(8 + 3 * charge);
      attackOnHit = () => { meleeHit(26 + 30 * charge, 3, true); if (charge > 0.6) slam(charge); };
      play(anim.has('Shield_Dash') ? 'Shield_Dash' : 'Punch_Cross', 1.3, 0.07, done);
    } else if (stance) {
      playWhoosh(1.0);
      attackHitAt = 0.2;
      attackOnHit = () => meleeHit(26, MELEE_REACH, true);
      play(anim.has('Melee_Hook') ? 'Melee_Hook' : 'Punch_Cross', 1.2, 0.06, done);
    } else if (hold) {
      // Charged ki blast from the palm.
      attackHitAt = 0.24;
      spellAimPoint.copy(locked && dummyDown <= 0 ? dummyChest() : computeAimPoint());
      playSpellCast(true);
      spawnSigilRing(player.position, 0xffcf6e, 0.4, 2 + charge, 0.45);
      attackOnHit = () => {
        const from = weapons.getSpellOrigin('fists', currentChar, player.position, true);
        spawnBolt(from, 20 + 30 * charge, 22, 0xffcf6e, 0.9 + 0.8 * charge, 0.9 + 0.6 * charge);
      };
      play('Punch_Cross', 1.15, 0.07, done);
    } else {
      playWhoosh(1.25 + fistCombo * 0.1);
      const fistClips = ['Punch_Jab', 'Punch_Cross', 'Melee_Hook'];
      const chosen = fistClips[fistCombo % 3];
      fistCombo = (fistCombo + 1) % 3;
      attackHitAt = 0.19;
      const dmg = fistCombo === 0 ? 22 : 14;
      attackOnHit = () => meleeHit(dmg, MELEE_REACH, false);
      play(anim.has(chosen) ? chosen : 'Punch_Jab', 1.55, 0.06, done);
    }
  }

  function inputDir(): THREE.Vector3 {
    if (duel.playerDown) return new THREE.Vector3();
    const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const fx = -Math.sin(camYaw);
    const fz = -Math.cos(camYaw);
    const v = new THREE.Vector3(fx * f - fz * r, 0, fz * f + fx * r);
    return v.lengthSq() > 1 ? v.normalize() : v;
  }

  function startDash(): void {
    if (duel.playerDown || anim.busy || !grounded || dashT > 0) return;
    const dir = inputDir();
    if (dir.lengthSq() < 0.01) dir.set(Math.sin(yaw), 0, Math.cos(yaw));
    dashDir.copy(dir.normalize());
    dashT = DASH_TIME;
    tut('roll');
    yaw = Math.atan2(dashDir.x, dashDir.z);
    playWhoosh(1.4);
    anim.playOnce('Roll', 1.4583 / DASH_TIME, 0.06);
  }

  function tryPointerLock(): void {
    try {
      Promise.resolve(renderer.domElement.requestPointerLock?.()).catch(() => {
        pointerLockBlocked = true;
      });
    } catch {
      pointerLockBlocked = true;
    }
  }
  document.addEventListener('pointerlockerror', () => {
    pointerLockBlocked = true;
  });
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === renderer.domElement) pointerLockBlocked = false;
  });

  // Wire UI switchers
  document.querySelectorAll<HTMLButtonElement>('#switcher button[data-mood]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      applyMood(b.dataset.mood as MoodId);
    };
  });
  document.querySelectorAll<HTMLButtonElement>('#switcher button[data-char]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      applyChar(b.dataset.char as CharId);
    };
  });
  document.querySelectorAll<HTMLButtonElement>('#switcher button[data-post]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      applyPostQuality(b.dataset.post as PostQuality);
    };
  });
  applyPostQuality(post.getQuality());

  addEventListener('keydown', (e) => {
    if (active && ['Space', 'KeyS', 'KeyD', 'KeyA', 'Tab'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') shiftDownAt = performance.now();
    if (e.code === 'Space') {
      if (duelMode.active) duelMode.triggerDodge();
      else if (grounded && !anim.busy && !duel.playerDown) {
        vy = JUMP_SPEED;
        grounded = false;
      }
    }
    if (e.code === 'KeyE' && !invOpen && !wheelOpen) {
      if (duelMode.active) duelMode.exit(true);
      else duelMode.enter(yaw);
    }
    if (e.code === 'Escape' && !invOpen && duelMode.active) duelMode.exit(true);
    if (e.code === 'Tab') {
      e.preventDefault();
      setTree((treeIdx + 1) % TREES.length);
      tut('tree');
    }
    if (e.code === 'KeyT') {
      tutStep = tutStep >= TUTORIAL.length ? 0 : TUTORIAL.length;
      renderTut();
    }
    if (e.code === 'KeyK') helpEl.classList.toggle('open');
    if (e.code === 'KeyQ' && !invOpen) openWheel();
    if (e.code === 'KeyI' || (e.code === 'Escape' && invOpen)) toggleInventory(!invOpen);
    if (e.code === 'Digit1') equip('fists');
    if (e.code === 'Digit2') equip('sword');
    if (e.code === 'Digit3') {
      if (duelMode.active) duelMode.exit(true);
      equip('staff');
    }
    if (e.code === 'KeyM') {
      const order: MoodId[] = ['teyvat', 'erdtree', 'glintstone'];
      applyMood(order[(order.indexOf(currentMood) + 1) % order.length]);
    }
    if (e.code === 'KeyH') {
      applyChar(CHAR_ORDER[(CHAR_ORDER.indexOf(currentChar) + (e.shiftKey ? CHAR_ORDER.length - 1 : 1)) % CHAR_ORDER.length]);
    }
    if (e.code === 'KeyP') {
      const order: PostQuality[] = ['off', 'low', 'high'];
      applyPostQuality(order[(order.indexOf(post.getQuality()) + 1) % order.length]);
    }
    if (e.code === 'KeyF') {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen().then(() => tryPointerLock());
    }
    if (e.code === 'KeyR') physics.reset();
  });
  addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (e.code === 'KeyQ') closeWheel();
    if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && performance.now() - shiftDownAt < TAP_MS) {
      if (duelMode.active) duelMode.triggerDodge();
      else startDash();
    }
  });
  addEventListener('blur', () => {
    keys.clear();
    rmbHeld = false;
    lmbDownAt = -1;
    closeWheel(false);
    duelMode.cancelGestures();
    lastMouseX = lastMouseY = null;
  });
  document.documentElement.addEventListener('mouseleave', () => {
    lastMouseX = lastMouseY = null;
  });
  addEventListener('mousemove', (e) => {
    let dx = 0;
    let dy = 0;
    if (document.pointerLockElement === renderer.domElement) {
      dx = e.movementX;
      dy = e.movementY;
    } else if (lastMouseX !== null && lastMouseY !== null) {
      dx = e.clientX - lastMouseX;
      dy = e.clientY - lastMouseY;
    }
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    if (wheelOpen) {
      wheelVec.x += dx;
      wheelVec.y += dy;
      if (wheelVec.length() > 110) wheelVec.setLength(110);
      updateWheel();
      return;
    }
    if (duelMode.active && active && !invOpen) {
      duelMode.onMouseMove(dx, dy);
      return;
    }
    if (lmbDownAt >= 0 && weapon !== 'staff') {
      // The drag picks a lane instead of turning the view. Back in the middle (or down) is no lane.
      dragVec.x += dx;
      dragVec.y += dy;
      if (dragVec.length() > 70) dragVec.setLength(70);
      dragLane = dragVec.length() < 22 ? null : Math.abs(dragVec.x) > Math.abs(dragVec.y) * 0.8 ? (dragVec.x < 0 ? 'left' : 'right') : dragVec.y < 0 ? 'top' : null;
      return;
    }
    if (!active || invOpen || (locked && !aiming)) return;
    const sens = aiming ? 0.002 : 0.003;
    camYaw -= dx * sens;
    camPitch = THREE.MathUtils.clamp(camPitch + dy * (sens * 0.85), -0.45, 1.1);
  });
  renderer.domElement.addEventListener('mousedown', (e) => {
    ensureAudio();
    if (!active) {
      active = true;
      startEl.classList.add('hidden');
    }
    if (document.pointerLockElement !== renderer.domElement) tryPointerLock();
    if (wheelOpen || invOpen) return;
    if (e.button === 1) {
      e.preventDefault();
      if (duelMode.active) {
        duelMode.exit(true);
      } else if (duelMode.canEngage()) {
        duelMode.enter(yaw);
        tut('lock');
      } else {
        locked = !locked && dummyDown <= 0;
        tut('lock');
      }
      return;
    }
    if (duelMode.active) {
      duelMode.onMouseDown(e.button, e.timeStamp);
      return;
    }
    if (e.button === 2) {
      rmbHeld = true;
      if (weapon === 'staff') {
        const list = TREES[treeIdx].abilities.filter((a) => cycles[treeIdx].has(a));
        if (list.length) setSpell(list[(list.indexOf(spell) + 1) % list.length]);
        tut('ability');
      }
    }
    else if (e.button === 0) {
      lmbDownAt = performance.now();
      dragVec.set(0, 0);
      dragLane = null;
    }
  });
  addEventListener('mouseup', (e) => {
    if (duelMode.active) {
      duelMode.onMouseUp(e.button, e.timeStamp);
      return;
    }
    if (e.button === 2) rmbHeld = false;
    if (e.button === 0 && lmbDownAt >= 0) {
      const held = performance.now() - lmbDownAt;
      lmbDownAt = -1;
      if (wheelOpen || invOpen) return;
      if (weapon !== 'staff') {
        // Released in the middle without a drag: the attack is cancelled.
        if (!dragLane) return;
        duel.playerLane = dragLane;
      }
      if (held < HOLD_MS) startAttack(false, 0);
      else startAttack(true, Math.min(1, (held - HOLD_MS) / CHARGE_MS));
    }
  });

  // Loadout, combat wheel (Q) and inventory (I)
  const wheelEl = document.getElementById('wheel')!;
  const wheelDot = document.getElementById('wheel-dot')!;
  const wheelName = document.getElementById('wheel-name')!;
  const invEl = document.getElementById('inventory')!;
  const chargeEl = document.getElementById('charge')!;
  const wedges = WHEEL.map((w, i) => {
    const el = document.createElement('div');
    el.className = 'wedge';
    el.textContent = w.label;
    const a = (i / WHEEL.length) * Math.PI * 2;
    el.style.left = `${50 + Math.sin(a) * 38}%`;
    el.style.top = `${50 - Math.cos(a) * 38}%`;
    wheelEl.appendChild(el);
    return el;
  });
  const loadoutLabel = () => `${WEAPON_LABEL[weapon]} · ${TREES[treeIdx].label}: ${SPELL_LABEL[spell]}`;

  const helpEl = document.getElementById('help')!;
  const tutEl = document.getElementById('tutorial')!;
  const loadoutEl = document.getElementById('loadout')!;
  let tutStep = 0;
  function renderTut(): void {
    const step = TUTORIAL[tutStep];
    tutEl.innerHTML = step
      ? `<span class="tut-n">Tutorial ${tutStep + 1} / ${TUTORIAL.length}</span><div class="tut-text">${step.text}</div><span class="tut-skip"><kbd>T</kbd> skip tutorial</span>`
      : `<span class="tut-skip"><kbd>T</kbd> replay tutorial · <kbd>K</kbd> all controls</span>`;
    tutEl.classList.toggle('done', !step);
  }
  /** Reports a player action; the tutorial advances when it matches the current step. */
  function tut(event: string): void {
    if (TUTORIAL[tutStep]?.on !== event) return;
    tutStep++;
    renderTut();
  }
  function renderLoadout(): void {
    const tree = TREES[treeIdx];
    const col = `#${tree.color.toString(16).padStart(6, '0')}`;
    const slots = (['fists', 'sword', 'staff'] as Weapon[])
      .map((w, i) => `<div class="slot${w === weapon ? ' on' : ''}"><kbd>${i + 1}</kbd>${WEAPON_LABEL[w]}</div>`)
      .join('');
    const abil = tree.abilities
      .filter((a) => cycles[treeIdx].has(a))
      .map((a) => `<div class="slot${a === spell ? ' on' : ''}">${SPELL_LABEL[a]}</div>`)
      .join('');
    loadoutEl.innerHTML =
      `<div class="lo-group"><span class="lo-title">Weapon</span>${slots}</div>` +
      `<div class="lo-group" style="--tree:${col}"><span class="lo-title"><kbd>Tab</kbd> Tree</span><div class="slot on tree">${tree.label}</div></div>` +
      `<div class="lo-group" style="--tree:${col}"><span class="lo-title"><kbd>RMB</kbd> Spell${weapon === 'staff' ? '' : ' (staff)'}</span>${abil}</div>`;
  }
  function refreshInventory(): void {
    renderLoadout();
    invEl.querySelectorAll<HTMLElement>('[data-weapon]').forEach((b) => b.classList.toggle('active', b.dataset.weapon === weapon));
    invEl.querySelectorAll<HTMLElement>('[data-spell]').forEach((b) => {
      const t = Number(b.dataset.tree);
      const sp = b.dataset.spell as SpellId;
      b.classList.toggle('active', cycles[t].has(sp));
      b.classList.toggle('current', t === treeIdx && sp === spell);
    });
    invEl.querySelectorAll<HTMLElement>('[data-tree-head]').forEach((h) => h.classList.toggle('current', Number(h.dataset.treeHead) === treeIdx));
  }
  function equip(w: Weapon): void {
    if (duelMode.active && w !== 'sword') duelMode.exit(true);
    weapon = w;
    tut(`weapon-${w}`);
    refreshInventory();
  }
  function setSpell(sp: SpellId): void {
    spell = sp;
    lastInTree[treeIdx] = sp;
    refreshInventory();
  }
  function setTree(i: number): void {
    treeIdx = i;
    const keep = lastInTree[i];
    setSpell(cycles[i].has(keep) ? keep : TREES[i].abilities.find((a) => cycles[i].has(a))!);
  }
  /** Inventory click: add or remove an ability from its tree's E cycle (one always stays). */
  function toggleAbility(t: number, sp: SpellId): void {
    if (cycles[t].has(sp)) {
      if (cycles[t].size > 1) cycles[t].delete(sp);
    } else cycles[t].add(sp);
    if (t === treeIdx && !cycles[t].has(spell)) setTree(t);
    else refreshInventory();
  }

  function updateWheel(): void {
    wheelPick = -1;
    if (wheelVec.length() > 30) {
      const a = Math.atan2(wheelVec.x, -wheelVec.y);
      wheelPick = ((Math.round((a / (Math.PI * 2)) * WHEEL.length) % WHEEL.length) + WHEEL.length) % WHEEL.length;
    }
    wedges.forEach((el, i) => el.classList.toggle('pick', i === wheelPick));
    wheelDot.style.transform = `translate(${wheelVec.x}px, ${wheelVec.y}px)`;
    wheelName.textContent = wheelPick >= 0 ? WHEEL[wheelPick].label : loadoutLabel();
  }

  function openWheel(): void {
    if (wheelOpen || !active) return;
    wheelOpen = true;
    lmbDownAt = -1;
    wheelVec.set(0, 0);
    updateWheel();
    wheelEl.classList.add('open');
  }

  function closeWheel(apply = true): void {
    if (!wheelOpen) return;
    wheelOpen = false;
    wheelEl.classList.remove('open');
    if (apply && wheelPick >= 0) equip(WHEEL[wheelPick].weapon);
  }

  function toggleInventory(open: boolean): void {
    if (open) tut('inventory');
    invOpen = open;
    invEl.classList.toggle('open', open);
    closeWheel(false);
    lmbDownAt = -1;
    rmbHeld = false;
    if (open && duelMode.active) duelMode.exit(true);
    if (open) document.exitPointerLock();
    else if (active) tryPointerLock();
  }

  const invWeapons = document.getElementById('inv-weapons')!;
  const invSpells = document.getElementById('inv-spells')!;
  const WEAPON_NOTE: Record<Weapon, string> = {
    fists: 'Tap: jab, cross, hook. Hold: charged ki blast. Guard: hook, shoulder charge.',
    sword: 'Tap: 3-hit string. Hold: charged cleave. Guard: thrust, heavy string.',
    staff: 'Casts the current ability. Tap: quick throw. Hold: charged. Right click: aim.',
  };
  (Object.keys(WEAPON_LABEL) as Weapon[]).forEach((w) => {
    const b = document.createElement('button');
    b.dataset.weapon = w;
    b.innerHTML = `<strong>${WEAPON_LABEL[w]}</strong><span>${WEAPON_NOTE[w]}</span>`;
    b.onclick = () => equip(w);
    invWeapons.appendChild(b);
  });
  TREES.forEach((tree, t) => {
    const head = document.createElement('h3');
    head.dataset.treeHead = String(t);
    head.textContent = tree.label;
    head.style.setProperty('--tree', `#${tree.color.toString(16).padStart(6, '0')}`);
    const grid = document.createElement('div');
    grid.className = 'inv-grid';
    for (const sp of tree.abilities) {
      const b = document.createElement('button');
      b.dataset.spell = sp;
      b.dataset.tree = String(t);
      b.innerHTML = `<strong>${SPELL_LABEL[sp]}</strong><span>${SPELL_NOTE[sp]}</span>`;
      b.onclick = () => toggleAbility(t, sp);
      grid.appendChild(b);
    }
    invSpells.append(head, grid);
  });
  equip(weapon);
  renderTut();

  addEventListener('contextmenu', (e) => e.preventDefault());
  document.getElementById('go')!.onclick = () => {
    ensureAudio();
    active = true;
    startEl.classList.add('hidden');
    tryPointerLock();
  };

  applyMood('teyvat');
  const heroParam = new URLSearchParams(location.search).get('hero') as CharId | null;
  applyChar(heroParam && CHAR_ORDER.includes(heroParam) ? heroParam : 'vita');

  const camPos = new THREE.Vector3(originX, heightAt(originX, originZ) + 2.2, originZ - 5);
  const camLook = new THREE.Vector3(originX, heightAt(originX, originZ) + 1.4, originZ);
  camera.position.copy(camPos);
  const clock = new THREE.Clock();
  let elapsed = 0;

  function step(dt: number): void {
    elapsed += dt;
    skyU.uTime.value = elapsed;
    vegShared.uTime.value = elapsed;
    skyU.uCloudOffset.value.set(elapsed * 0.004, elapsed * 0.0015);

    if (duelMode.active) {
      const res = duelMode.step(dt, { keys, camPos, camLook });
      yaw = res.yaw;
      camYaw = res.camYaw;
      camPitch = res.camPitch;
      dummyDown = duel.down ? 1 : 0;
      aimReticle.style.display = 'none';
      reticle.style.display = 'none';
      chargeEl.style.display = 'none';
      sun.position.copy(player.position).addScaledVector(skyU.uLightDir.value, 28);
      sun.target.position.copy(player.position);
      sky.uniforms.uCamXZ.value.set(camera.position.x, camera.position.z);
      const plNote = pointerLockBlocked && document.pointerLockElement !== renderer.domElement ? ' · Open in new tab for cursor lock' : '';
      statusEl.textContent = `${MOODS[currentMood].label} · 1:1 Duel · ${loadoutLabel()} · ${res.speed.toFixed(1)} m/s${plNote}`;
      physics.step(dt);
      weapons.setVisible('sword');
      const duelPose: WeaponPoseInput = {
        dt,
        elapsed,
        weapon: 'sword',
        char: currentChar,
        aiming: false,
        stance: false,
        charging: false,
        chargeK: 0,
        aimBlend: 0,
        speed: res.speed,
        grounded: true,
        dashing: false,
        attacking: false,
        aimPoint: frameAim,
        playerPos: player.position,
        playerYaw: yaw,
      };
      weapons.applyPose(duelPose);
      if (currentChar === 'vita') {
        retargeter.apply();
      } else {
        const skin = skins.get(currentChar);
        if (skin) retarget(srcPose, skin.pose);
      }
      duel.syncExternalVisual();
      weapons.postRetarget(duelPose);
      const swordRoot = weapons.getSwordRoot(currentChar);
      if (swordRoot && res.attacking) {
        swordRoot.updateWorldMatrix(true, true);
        const len = bladeLen[currentChar] ?? 0.95;
        bladeBase.set(0, len * 0.3, 0).applyMatrix4(swordRoot.matrixWorld);
        bladeTip.set(0, len * 0.95, 0).applyMatrix4(swordRoot.matrixWorld);
        bladeTrail.update(dt, MOODS[currentMood].spellColor, bladeBase, bladeTip);
      } else {
        bladeTrail.update(dt, MOODS[currentMood].spellColor);
      }
      return;
    }
    duelMode.updateIdle(dt, locked, weapon !== 'staff', yaw, active);
    if (duelMode.active) return;

    aiming = false; // casting has no aim mode: the reticle is the aim, right click cycles spells
    stance = rmbHeld && weapon !== 'staff';
    const framed = aiming || stance;
    const heldMs = lmbDownAt >= 0 ? performance.now() - lmbDownAt : 0;
    const wasCharging = charging;
    charging = heldMs >= HOLD_MS && !anim.busy && grounded && dashT <= 0;
    if (charging && !wasCharging) {
      chargeFx = fx.play('charge', { life: 4, follow: true, params: { scale: 0.35 }, place: (h) => { h.position.copy(player.position); h.rotation.y = yaw; } });
    } else if (!charging && chargeFx) {
      chargeFx.stop();
      chargeFx = null;
    }
    const chargeK = charging ? Math.min(1, (heldMs - HOLD_MS) / CHARGE_MS) : 0;
    chargeEl.style.display = charging ? 'block' : 'none';
    if (charging) chargeEl.style.background = `conic-gradient(#ffd26a ${chargeK * 360}deg, rgba(255,255,255,0.16) 0deg)`;
    if (aiming || (weapon === 'staff' && !locked) || beamT >= 0) frameAim.copy(computeAimPoint());

    const crouch = keys.has('KeyC') && grounded;
    sprintHeld = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && performance.now() - shiftDownAt >= TAP_MS && !crouch && !framed && !charging;
    const dir = inputDir();
    const moving = dir.lengthSq() > 0.01;
    const toDummy = tmp.subVectors(dummy.position, player.position).setY(0);
    const dist = toDummy.length();
    const targetYaw = Math.atan2(toDummy.x, toDummy.z);
    if (locked && dist > 30) locked = false;
    if (stance && !locked && dist < 9 && dummyDown <= 0) locked = true;

    const attacking = attackT >= 0;
    const rooted = attacking && !attackUpper;
    if (dashT > 0) {
      dashT -= dt;
      const k = Math.max(0.25, dashT / DASH_TIME);
      vel.copy(dashDir).multiplyScalar(DASH_SPEED * k);
      if (dashT <= 0) anim.endOneShot(0.15);
    } else {
      const top = rooted
        ? 0
        : crouch
          ? SPEED.crouch
          : framed || charging
            ? SPEED.walk
            : sprintHeld
              ? SPEED.sprint
              : locked
                ? SPEED.jog * 0.8
                : SPEED.jog;
      const want = dir.clone().multiplyScalar(top);
      const reversing = moving && vel.lengthSq() > 1 && want.dot(vel) < 0;
      let rate = !moving || rooted ? BRAKE : reversing ? REVERSE_ACCEL : ACCEL;
      if (!grounded) rate *= AIR_CONTROL;
      const dv = want.sub(vel);
      const maxStep = rate * dt;
      if (dv.length() > maxStep) dv.setLength(maxStep);
      vel.add(dv);
    }
    player.position.addScaledVector(vel, dt);
    sanctuary.collide(player.position);
    physics.resolvePlayerCollision(player.position, 0.42);

    // Keep bodies from overlapping
    const sepX = player.position.x - dummy.position.x;
    const sepZ = player.position.z - dummy.position.z;
    const sep = Math.hypot(sepX, sepZ);
    if (sep < 0.85 && sep > 1e-4 && dummyDown <= 0) {
      player.position.x = dummy.position.x + (sepX / sep) * 0.85;
      player.position.z = dummy.position.z + (sepZ / sep) * 0.85;
    }

    // Terrain height following + smooth moving landings
    const groundY = heightAt(player.position.x, player.position.z);
    if (!grounded) {
      vy -= GRAVITY * dt;
      player.position.y += vy * dt;
      if (player.position.y <= groundY) {
        const impact = Math.abs(vy);
        player.position.y = groundY;
        vy = 0;
        grounded = true;
        if (vel.length() < 1.0) {
          vel.multiplyScalar(0.25);
          anim.playOnce('Jump_Land', 2.2, 0.08);
        } else {
          landDip = Math.min(0.18, impact * 0.018);
        }
      }
    } else {
      player.position.y = THREE.MathUtils.damp(player.position.y, groundY, 24, dt);
    }
    landDip = THREE.MathUtils.damp(landDip, 0, 14, dt);
    body.position.y = -landDip;
    vitaHolder.position.y = -landDip;
    for (const s of skins.values()) s.holder.position.y = -landDip;

    // Facing + Orientation Warping when aiming or locked on
    const speed = vel.length();
    let wantYaw = yaw;
    if (dashT > 0) wantYaw = Math.atan2(dashDir.x, dashDir.z);
    else if (framed || (charging && !locked)) wantYaw = camYaw + Math.PI;
    else if (locked && (rooted || !sprintHeld)) wantYaw = targetYaw;
    else if (rooted) wantYaw = yaw;
    else if (speed > 0.3) wantYaw = Math.atan2(vel.x, vel.z);
    const d = angleDelta(yaw, wantYaw);
    yaw += THREE.MathUtils.clamp(d, -TURN_RATE * dt, TURN_RATE * dt);

    const wantWarp = (framed || (locked && !sprintHeld)) && grounded && dashT <= 0 && !rooted && speed > 0.25;
    let locoDir = 1;
    let targetWarp = 0;
    if (wantWarp) {
      const travelYaw = Math.atan2(vel.x, vel.z);
      const moveAngle = angleDelta(yaw, travelYaw);
      // Hysteresis: a sideways strafe sits right at the forward/backward boundary, and flipping
      // there swings the hips ~170 degrees every time the angle wobbles.
      const abs = Math.abs(moveAngle);
      if (abs > Math.PI * 0.62) warpBack = true;
      else if (abs < Math.PI * 0.42) warpBack = false;
      if (warpBack) {
        locoDir = -1;
        targetWarp = THREE.MathUtils.clamp(angleDelta(yaw, travelYaw + Math.PI), -1.2, 1.2);
      } else {
        targetWarp = THREE.MathUtils.clamp(moveAngle, -1.2, 1.2);
      }
    } else warpBack = false;
    // Rate-limited so the hips never whip round in a frame or two.
    const warpStep = THREE.MathUtils.damp(warpYaw, targetWarp, 10, dt) - warpYaw;
    warpYaw += THREE.MathUtils.clamp(warpStep, -4.5 * dt, 4.5 * dt);
    player.rotation.y = yaw + warpYaw;
    torsoTwist = THREE.MathUtils.damp(torsoTwist, attackUpper ? torsoTwistTarget : 0, 16, dt);
    // Guard is held on the upper body while the legs keep moving.
    const guardClip = weapon === 'sword' && anim.has('Sword_Block') ? 'Sword_Block' : anim.has('Idle_Shield_Loop') ? 'Idle_Shield_Loop' : null;
    anim.setUpperLoop(stance && !attacking && dashT <= 0 && grounded && speed >= 0.25 ? guardClip : null);

    // Locomotion
    const walkCut = (SPEED.walk + SPEED.jog) * 0.5;
    const jogCut = (SPEED.jog + SPEED.sprint) * 0.5;
    if (!grounded) anim.setLoco('Jump_Loop', 1, 0.12);
    else if (crouch) anim.setLoco(speed > 0.25 ? 'Crouch_Fwd_Loop' : 'Crouch_Idle_Loop', speed > 0.25 ? locoDir * THREE.MathUtils.clamp(speed / clipSpeed.crouch, 0.6, 1.4) : 1);
    else if (speed < 0.25) anim.setLoco(weapons.getIdleClip(weapon, aiming, stance, anim));
    else if (speed < walkCut) anim.setLoco('Walk_Loop', locoDir * THREE.MathUtils.clamp(speed / clipSpeed.walk, 0.55, 1.4));
    else if (speed < jogCut) anim.setLoco('Jog_Fwd_Loop', locoDir * THREE.MathUtils.clamp(speed / clipSpeed.jog, 0.7, 1.3));
    else anim.setLoco('Sprint_Loop', THREE.MathUtils.clamp(speed / clipSpeed.sprint, 0.75, 1.25));

    // Weapon visibility
    weapons.setVisible(weapon);

    // Attack resolution
    if (attackT >= 0) {
      attackT += dt;
      if (!attackResolved && attackT >= attackHitAt) {
        attackResolved = true;
        attackOnHit?.();
        attackOnHit = null;
      }
    }

    // Delayed hits (lightning, blades, sigils, slams, later swings of a string)
    for (let i = pendingHits.length - 1; i >= 0; i--) {
      const h = pendingHits[i];
      h.t -= dt;
      if (h.t > 0) continue;
      pendingHits.splice(i, 1);
      if (h.radius < 0) {
        slashFx(1.2);
        playWhoosh(0.7);
        meleeHit(h.dmg, -h.radius, true);
      } else {
        physics.impulseAt(h.pos, h.radius * 1.15, Math.max(4, h.dmg * 0.22), { up: 0.5 });
        if (Math.hypot(dummy.position.x - h.pos.x, dummy.position.z - h.pos.z) < h.radius) hitDummy(h.dmg, h.dmg >= 26, h.pos);
      }
    }

    // Beam: tracks the reticle and ticks damage along its length
    if (beamT >= 0) {
      beamT += dt;
      beamOrigin.copy(weapons.getSpellOrigin(weapon, currentChar, player.position));
      beamDir.lerp(tmp.copy(frameAim).sub(beamOrigin).normalize(), Math.min(1, 10 * dt)).normalize();
      beamTick -= dt;
      if (beamT > 0.4 && beamT < 2.0 && beamTick <= 0) {
        beamTick = 0.25;
        const beamEnd = beamOrigin.clone().addScaledVector(beamDir, 11.5);
        const propHit = physics.hitSegment(beamOrigin, beamEnd, 4.5 * beamPower, 1.5);
        if (propHit) impactAt(propHit, MOODS[currentMood].spellColor, 0.7);
        const rel = dummyChest().sub(beamOrigin);
        const along = rel.dot(beamDir);
        if (along > 0 && along < 11.5 && rel.addScaledVector(beamDir, -along).length() < 0.9) hitDummy(7 * beamPower, false, beamOrigin);
      }
      if (beamT > 2.5) beamT = -1;
    }

    // Update bolts & VFX rings
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      const prev = b.mesh.position.clone();
      b.mesh.position.addScaledVector(b.vel, dt);
      b.tail.push(b.mesh.position);
      b.life -= dt;
      const p = b.mesh.position;
      const hitDummyNow =
        dummyDown <= 0 &&
        p.y >= dummy.position.y &&
        p.y <= dummy.position.y + 1.9 &&
        Math.hypot(p.x - dummy.position.x, p.z - dummy.position.z) < 0.6;
      const hitProp = !hitDummyNow ? physics.hitSegment(prev, p, Math.max(3.5, b.dmg * 0.25), 1.65) : null;
      const hitGround = !hitDummyNow && !hitProp && p.y <= heightAt(p.x, p.z) + 0.14;
      if (hitDummyNow) hitDummy(b.dmg, b.dmg >= 26, prev);
      else if (hitProp) {
        playHit(b.dmg >= 26);
        impactAt(hitProp, b.color, 0.7);
      } else if (hitGround) {
        impactAt(p, b.color, 0.5);
        physics.impulseAt(p, 2.2, Math.max(3.0, b.dmg * 0.2), { dir: b.vel.clone().normalize() });
      }
      if (hitDummyNow || hitProp || hitGround || b.life <= 0) {
        disposeTree(b.mesh);
        disposeTree(b.tail.mesh);
        bolts.splice(i, 1);
      }
    }
    const lead = bolts[bolts.length - 1];
    boltLight.intensity = lead ? 6 : 0;
    if (lead) {
      boltLight.position.copy(lead.mesh.position);
      boltLight.color.set(lead.color);
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.age += dt;
      const k = Math.min(1, r.age / r.maxAge);
      r.mesh.scale.setScalar(THREE.MathUtils.lerp(r.startScale, r.endScale, 1 - (1 - k) * (1 - k)));
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.85;
      if (r.age >= r.maxAge) {
        scene.remove(r.mesh);
        (r.mesh.material as THREE.Material).dispose();
        rings.splice(i, 1);
      }
    }

    if (active) duel.update(dt, { stance, yaw, attacking: attackT >= 0, dodging: dashT > 0, winding: lmbDownAt >= 0 && weapon !== 'staff', lane: dragLane });
    if (physics.isTargetRagdoll() && duel.hp > 0) {
      physics.resetTargetRagdoll(duel.root.position.clone(), duel.root.rotation.y);
    }
    dummyDown = duel.down ? 1 : 0;
    if (dummyDown > 0 && locked) locked = false;

    // Camera
    aimBlend = THREE.MathUtils.damp(aimBlend, aiming ? 1 : stance ? 0.4 : 0, 12, dt);
    if (locked && !aiming) {
      camYaw += angleDelta(camYaw, targetYaw + Math.PI) * Math.min(1, 6 * dt);
      camPitch = THREE.MathUtils.damp(camPitch, 0.28, 5, dt);
    }
    const baseDist = locked ? 4.6 : 4.2;
    const camDist = THREE.MathUtils.lerp(baseDist, 2.15, aimBlend);
    const rightX = Math.cos(camYaw);
    const rightZ = -Math.sin(camYaw);
    const shoulderOffset = 0.62 * aimBlend;
    const pivot = tmp.set(
      player.position.x + rightX * shoulderOffset,
      player.position.y + THREE.MathUtils.lerp(1.45, 1.56, aimBlend),
      player.position.z + rightZ * shoulderOffset
    );
    const want = new THREE.Vector3(
      pivot.x + Math.sin(camYaw) * Math.cos(camPitch) * camDist,
      pivot.y + Math.sin(camPitch) * camDist,
      pivot.z + Math.cos(camYaw) * Math.cos(camPitch) * camDist
    );
    want.y = Math.max(heightAt(want.x, want.z) + 0.45, want.y);
    camPos.x = THREE.MathUtils.damp(camPos.x, want.x, 16, dt);
    camPos.y = THREE.MathUtils.damp(camPos.y, want.y, 16, dt);
    camPos.z = THREE.MathUtils.damp(camPos.z, want.z, 16, dt);
    camLook.x = THREE.MathUtils.damp(camLook.x, pivot.x, 20, dt);
    camLook.y = THREE.MathUtils.damp(camLook.y, pivot.y, 20, dt);
    camLook.z = THREE.MathUtils.damp(camLook.z, pivot.z, 20, dt);
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    const wantFov = aiming ? 42 : sprintHeld && speed > 5 ? 62 : 55;
    camera.fov = THREE.MathUtils.damp(camera.fov, wantFov, 8, dt);
    camera.updateProjectionMatrix();

    // Keep shadow frustum centered on player
    sun.position.copy(player.position).addScaledVector(skyU.uLightDir.value, 28);
    sun.target.position.copy(player.position);
    sky.uniforms.uCamXZ.value.set(camera.position.x, camera.position.z);

    // Reticles & status
    const hipReticle = weapon === 'staff' && !locked && !aiming;
    aimReticle.style.display = aiming || hipReticle || charging ? 'block' : 'none';
    aimReticle.classList.toggle('hip', !aiming);
    if (locked && !framed) {
      const p = new THREE.Vector3(dummy.position.x, dummy.position.y + 1.3, dummy.position.z).project(camera);
      reticle.style.display = 'block';
      reticle.style.left = `${(p.x * 0.5 + 0.5) * innerWidth}px`;
      reticle.style.top = `${(-p.y * 0.5 + 0.5) * innerHeight}px`;
    } else reticle.style.display = 'none';
    if (speed > 1) tut('move');
    if (stance) tut('guard');
    const camWord = aiming ? 'Aiming' : stance ? 'Guard stance' : locked ? 'Locked on' : 'Free';
    const weaponLabel = loadoutLabel();
    const plNote = pointerLockBlocked && document.pointerLockElement !== renderer.domElement ? ' · Open in new tab for cursor lock' : '';
    const ps = physics.stats();
    statusEl.textContent = `${MOODS[currentMood].label} · ${camWord} · ${weaponLabel} · ${speed.toFixed(1)} m/s · phys ${ps.stepMs.toFixed(2)}ms (${ps.debris}/${ps.debrisMax})${plNote}`;

    // Update animations & Rapier physics
    anim.mixer.update(dt);
    physics.step(dt);

    // Counter-twist spine for orientation-warped strafing
    const spineYaw = torsoTwist - warpYaw;
    if (Math.abs(spineYaw) > 1e-3 && spineBones.length) {
      player.updateMatrixWorld(true);
      const weights = [0.4, 0.35, 0.25];
      const worldUp = new THREE.Vector3(0, 1, 0);
      for (let i = 0; i < spineBones.length; i++) {
        applyWorldDelta(spineBones[i], new THREE.Quaternion().setFromAxisAngle(worldUp, spineYaw * (weights[i] ?? 0.25)));
      }
    }

    // Upper-body weapon poses (staff upright idle/aim/charge/quick-throw, sword & fists guard/charge)
    const poseInput: WeaponPoseInput = {
      dt,
      elapsed,
      weapon,
      char: currentChar,
      aiming,
      stance,
      charging,
      chargeK,
      aimBlend,
      speed,
      grounded,
      dashing: dashT > 0,
      attacking,
      aimPoint: frameAim,
      playerPos: player.position,
      playerYaw: yaw,
    };
    weapons.applyPose(poseInput);

    // 2-bone leg IK foot locking on terrain
    if (footLocks.length) {
      player.updateMatrixWorld(true);
      const allowLock = grounded && dashT <= 0;
      for (const fl of footLocks) {
        const animPos = fl.foot.getWorldPosition(new THREE.Vector3());
        const footGround = heightAt(animPos.x, animPos.z) + fl.groundY;
        const inContact = allowLock && animPos.y <= footGround + 0.06;
        if (inContact && !fl.locked) {
          fl.locked = true;
          fl.lockPos.set(animPos.x, footGround, animPos.z);
        } else if (!inContact || animPos.distanceTo(fl.lockPos) > 0.36) {
          fl.locked = false;
        }
        fl.weight = THREE.MathUtils.damp(fl.weight, fl.locked ? 1 : 0, 22, dt);
        if (fl.weight > 0.01) {
          solveTwoBoneIK(fl.thigh, fl.shin, fl.foot, animPos.lerp(fl.lockPos, fl.weight));
        }
      }
    }

    // Retarget live pose onto Vita VRM
    if (currentChar === 'vita') {
      retargeter.apply();
    } else {
      const skin = skins.get(currentChar);
      if (skin) retarget(srcPose, skin.pose);
    }
    weapons.postRetarget(poseInput);

    const swordRoot = weapons.getSwordRoot(currentChar);
    if (swordRoot && weapon === 'sword' && attackT >= 0) {
      swordRoot.updateWorldMatrix(true, true);
      let len = bladeLen[currentChar];
      if (len === undefined) {
        // Blade length along the sword's local +Y, measured once from its meshes.
        const inv = swordRoot.matrixWorld.clone().invert();
        const box = new THREE.Box3();
        swordRoot.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          m.geometry.computeBoundingBox();
          box.union(m.geometry.boundingBox!.clone().applyMatrix4(inv.clone().multiply(m.matrixWorld)));
        });
        len = bladeLen[currentChar] = box.max.y;
      }
      bladeBase.set(0, len * 0.3, 0).applyMatrix4(swordRoot.matrixWorld);
      bladeTip.set(0, len * Math.min(1.25, 0.9 + 0.1 * bladeTrailBoost), 0).applyMatrix4(swordRoot.matrixWorld);
      bladeTrail.update(dt, MOODS[currentMood].spellColor, bladeBase, bladeTip);
    } else {
      bladeTrail.update(dt, MOODS[currentMood].spellColor);
      bladeTrailBoost = 1;
    }
  }

  renderer.setAnimationLoop(() => {
    const raw = Math.min(clock.getDelta(), 0.1);
    timeScale = THREE.MathUtils.damp(timeScale, wheelOpen ? 0.12 : 1, 16, raw);
    const scaled = invOpen ? 0 : raw * timeScale;
    if (scaled > 1e-5) {
      const n = Math.min(4, Math.ceil(scaled * 60));
      for (let i = 0; i < n; i++) step(scaled / n);
      fx.update(scaled);
      sanctuary.update(scaled);
    }
    sanctuary.prepass(renderer, scene, camera);
    post.updateLightShafts(skyU.uLightDir.value);
    post.render();
  });
}

function resize(): void {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  post.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize);
resize();

void init().catch((err) => {
  console.error(err);
  statusEl.textContent = `Load error: ${String(err)}`;
});
