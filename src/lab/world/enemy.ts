import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { applyParams, makeOrb } from '../vfx/effects/util';
import { Ribbon } from '../vfx/core/trail';
import { disposeTree, type FxParams } from '../vfx/core/types';
import { SKINS, fitToHand, handFit, loadSkin, retarget, sourcePose, type Skin } from './skins';
import type { RigPose } from '../characters/retarget';
import './enemy.css';

/**
 * Enemy duelist for the unified world: a For Honor-style 1v1 opponent.
 *
 * It approaches, circles at sword range, and attacks from one of three directions
 * (left / top / right). Every attack has a held wind-up pose, a glint on the blade and a
 * red chevron on the guard indicator. The player blocks by holding RMB with their guard
 * (set by flicking the mouse while RMB is held) on the attack's side, and parries by
 * entering guard or switching to the right side just before the hit lands.
 * At range it throws a vermilion talisman bolt: block it in any guard, parry it to send it
 * back, or dash through it.
 */

export type GuardDir = 'left' | 'top' | 'right';
export type HitResult = 'hit' | 'blocked' | 'dodged' | 'none';
export type DuelSfx = 'swing' | 'block' | 'parry' | 'hurt' | 'heavy' | 'cast';

export interface DuelistOptions {
  scene: THREE.Scene;
  camera: THREE.Camera;
  clips: THREE.AnimationClip[];
  heightAt: (x: number, z: number) => number;
  player: THREE.Object3D;
  spawn: THREE.Vector3;
  hpFill: HTMLElement;
  onPlayerHit: (dmg: number, heavy: boolean, from: THREE.Vector3) => void;
  onPlayerGuard: (parried: boolean) => void;
  onPlayerDown: () => void;
  impact: (pos: THREE.Vector3, blocked: boolean) => void;
  sfx: (kind: DuelSfx) => void;
}

export interface DuelFrame {
  stance: boolean;
  yaw: number;
  attacking: boolean;
  dodging: boolean;
  /** Left click is held for a melee attack: the lane dragged to so far, null while still in the middle. */
  winding?: boolean;
  lane?: GuardDir | null;
}

interface AttackDef {
  dir: GuardDir;
  clip: string;
  rec?: string;
  from: number;
  hold: number;
  contact: number;
  end: number;
  windup: number;
  release: number;
  dmg: number;
  heavy: boolean;
  unblockable?: boolean;
  reach: number;
  lunge?: number;
}

// Clip times measured from the right-hand speed peak of each UAL2 clip.
const ATTACKS: Record<string, AttackDef> = {
  left: { dir: 'left', clip: 'Sword_Regular_A', rec: 'Sword_Regular_A_Rec', from: 0, hold: 0.17, contact: 0.24, end: 0.43, windup: 0.42, release: 0.9, dmg: 12, heavy: false, reach: 2.7 },
  right: { dir: 'right', clip: 'Sword_Regular_B', rec: 'Sword_Regular_B_Rec', from: 0, hold: 0.17, contact: 0.25, end: 0.53, windup: 0.42, release: 0.9, dmg: 12, heavy: false, reach: 2.7 },
  heavy: { dir: 'top', clip: 'Sword_Heavy_Combo', from: 2.2, hold: 2.5, contact: 2.58, end: 3.05, windup: 0.72, release: 0.85, dmg: 26, heavy: true, reach: 2.9 },
  thrust: { dir: 'right', clip: 'Sword_Dash', from: 0.1, hold: 0.24, contact: 0.33, end: 0.75, windup: 0.62, release: 0.9, dmg: 22, heavy: true, unblockable: true, reach: 3.2, lunge: 9 },
};

const MAX_HP = 220;
const PLAYER_MAX_HP = 100;
const PARRY_WINDOW = 0.3;
const RING = 2.5;
const BOLT_COLOR = 0xff7a2e;
const CAST_WINDUP = 0.85;
const BOLT_SPEED = 14;
const UP = new THREE.Vector3(0, 1, 0);
const simpleGuard = new URLSearchParams(location.search).get('guard') === 'simple';

const loader = new GLTFLoader();
// Start fetching as soon as main.ts imports this module, in parallel with its own loads.
const assets = Promise.all([
  loader.loadAsync('/inhouse/fighter.glb'),
  loader.loadAsync('/characters/polyhaven/antique_katana_01/antique_katana_01.gltf'),
]);

// `?enemy=<skin id>` swaps the in-house fighter's mesh for a Poly Pizza skin (retargeted from the fighter's rig).
const enemySkinDef = SKINS.find((d) => d.id === new URLSearchParams(location.search).get('enemy'));
const enemySkin: Promise<Skin | undefined> = enemySkinDef ? loadSkin(loader, enemySkinDef) : Promise.resolve(undefined);

const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

class Rig {
  mixer: THREE.AnimationMixer;
  private acts = new Map<string, THREE.AnimationAction>();
  private loco?: THREE.AnimationAction;
  shot?: THREE.AnimationAction;

  constructor(root: THREE.Object3D, clips: THREE.AnimationClip[]) {
    this.mixer = new THREE.AnimationMixer(root);
    for (const c of clips) this.acts.set(c.name, this.mixer.clipAction(c));
  }

  has(name: string): boolean {
    return this.acts.has(name);
  }

  setLoco(name: string, ts = 1, fade = 0.25): void {
    const next = this.acts.get(name);
    if (!next) return;
    next.timeScale = ts;
    if (next === this.loco) return;
    next.reset().setEffectiveWeight(1).play();
    if (this.shot) next.setEffectiveWeight(0);
    else if (this.loco) this.loco.crossFadeTo(next, fade, false);
    const prev = this.loco;
    this.loco = next;
    if (this.shot && prev) prev.stop();
  }

  play(name: string, from = 0, ts = 1, fade = 0.1): THREE.AnimationAction | undefined {
    const next = this.acts.get(name);
    if (!next) return undefined;
    const prev = this.shot ?? this.loco;
    next.reset();
    next.setLoop(THREE.LoopOnce, 1);
    next.clampWhenFinished = true;
    next.timeScale = ts;
    next.time = from;
    next.setEffectiveWeight(1).play();
    if (prev && prev !== next) prev.crossFadeTo(next, fade, false);
    this.shot = next;
    return next;
  }

  end(fade = 0.2): void {
    const o = this.shot;
    if (!o) return;
    this.shot = undefined;
    if (this.loco) {
      this.loco.reset().setEffectiveWeight(1).play();
      o.crossFadeTo(this.loco, fade, false);
    } else o.fadeOut(fade);
  }
}

/** Soft star texture for the blade glint. */
function glintTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.18, 'rgba(255,255,255,0.65)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  g.globalCompositeOperation = 'lighter';
  for (const [w, h] of [[128, 5], [5, 128]]) {
    const s = g.createLinearGradient(64 - w / 2, 64 - h / 2, 64 + w / 2, 64 + h / 2);
    s.addColorStop(0, 'rgba(255,255,255,0)');
    s.addColorStop(0.5, 'rgba(255,255,255,0.95)');
    s.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = s;
    g.fillRect(64 - w / 2, 64 - h / 2, w, h);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Talisman sigil: concentric rings, a hexagram and tick marks. */
function sigilTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#fff';
  g.lineWidth = 6;
  g.translate(128, 128);
  for (const r of [118, 92]) {
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.lineWidth = 4;
  for (const off of [0, Math.PI]) {
    g.beginPath();
    for (let i = 0; i <= 3; i++) {
      const a = off + (i * Math.PI * 2) / 3 - Math.PI / 2;
      g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * 90, Math.sin(a) * 90);
    }
    g.stroke();
  }
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI) / 12;
    g.beginPath();
    g.moveTo(Math.cos(a) * 96, Math.sin(a) * 96);
    g.lineTo(Math.cos(a) * (i % 2 ? 106 : 114), Math.sin(a) * (i % 2 ? 106 : 114));
    g.stroke();
  }
  g.beginPath();
  g.arc(0, 0, 26, 0, Math.PI * 2);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Bolt {
  head: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  tail: Ribbon;
  vel: THREE.Vector3;
  life: number;
  homing: number;
  reflected: boolean;
  passed: boolean;
}

/** Re-paints the in-house adept (cyan / white) as a vermilion-and-ivory rival. */
function repaint(root: THREE.Object3D): void {
  const c = new THREE.Color();
  const hsl = { h: 0, s: 0, l: 0 };
  root.traverse((n) => {
    const m = n as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.frustumCulled = false;
    const mat = m.material as THREE.MeshStandardMaterial;
    const col = m.geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
    const name = mat.name;
    if (name === 'gem') {
      mat.color.set(0xffb070);
      mat.emissive.set(0xff6a1a);
      return;
    }
    if (!col || (name !== 'cloth' && name !== 'hair')) return;
    for (let i = 0; i < col.count; i++) {
      c.setRGB(col.getX(i), col.getY(i), col.getZ(i), THREE.LinearSRGBColorSpace).getHSL(hsl, THREE.SRGBColorSpace);
      if (name === 'hair') {
        c.setHSL(0.7, 0.28, 0.05 + 0.13 * hsl.l, THREE.SRGBColorSpace);
      } else if (hsl.s > 0.22 && hsl.l < 0.32) {
        c.setHSL(0.975, 0.55, hsl.l * 1.05, THREE.SRGBColorSpace); // navy -> wine
      } else if (hsl.s > 0.22) {
        c.setHSL(0.995, Math.min(1, hsl.s * 0.95), hsl.l * 0.8, THREE.SRGBColorSpace); // cyan -> vermilion
      } else if (hsl.l > 0.55) {
        c.setHSL(0.09, 0.35, hsl.l * 0.93, THREE.SRGBColorSpace); // white -> ivory
      } else continue;
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  });
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, id: string, html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.id = id;
  e.innerHTML = html;
  document.body.appendChild(e);
  return e;
}

type State = 'idle' | 'approach' | 'circle' | 'cast' | 'windup' | 'strike' | 'recover' | 'guard' | 'dodge' | 'stagger' | 'dead' | 'rise';

export class Duelist {
  readonly root = new THREE.Group();
  readonly rigRoot: THREE.Object3D;
  hp = MAX_HP;
  playerHp = PLAYER_MAX_HP;

  private rig: Rig;
  private state: State = 'idle';
  private stateT = 0;
  private t = 0;
  private yaw = Math.PI;
  private warp = 0;
  private vel = new THREE.Vector3();
  private circleDir = 1;
  private circleFor = 0;
  private cooldown = 1.2;
  private attack: AttackDef | null = null;
  private resolved = false;
  private chain = 0;
  private lastDodge = -10;
  private prevAttacking = false;
  private prevStance = false;
  private stanceAt = -10;
  private guard: GuardDir = 'top';
  private guardAt = -10;
  /** Lane the player's current melee attack was thrown into, and the lane the duelist's block covers. */
  playerLane: GuardDir = 'top';
  private blockLane: GuardDir = 'top';
  /** The player's own guard channel, drawn around the player rather than on the enemy. */
  private mine!: HTMLDivElement;
  private flick = new THREE.Vector2();
  private stanceNow = false;
  private playerDownT = 0;
  private spine: THREE.Bone[] = [];
  private glint: THREE.Sprite;
  private bladeGlow: THREE.Mesh;
  private tip = new THREE.Object3D();
  private hud: { guard: HTMLDivElement; chev: Record<GuardDir, HTMLDivElement>; player: HTMLDivElement; fill: HTMLDivElement; lag: HTMLDivElement; num: HTMLSpanElement; callout: HTMLDivElement; hurt: HTMLDivElement };
  private calloutT = 0;
  private handR?: THREE.Object3D;
  private srcPose?: RigPose;
  private sigil: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private bolts: Bolt[] = [];
  private rangedCd = 2;
  private cast = 0;

  constructor(private o: DuelistOptions, fighter: THREE.Object3D, katana: THREE.Object3D, private skin?: Skin) {
    this.rigRoot = fighter;
    repaint(fighter);
    this.root.add(fighter);
    const tpose = o.clips.find((c) => c.name === 'A_TPose');
    if (skin && tpose) {
      // Both rest poses are captured before the root is rotated.
      this.srcPose = sourcePose(fighter, tpose);
      fighter.traverse((n) => {
        if ((n as THREE.Mesh).isMesh) n.visible = false;
      });
      this.root.add(skin.holder);
    }
    this.root.position.set(o.spawn.x, o.heightAt(o.spawn.x, o.spawn.z), o.spawn.z);
    this.root.rotation.y = this.yaw;
    o.scene.add(this.root);
    this.rig = new Rig(fighter, o.clips);
    this.rig.setLoco('Sword_Idle');

    let hand: THREE.Object3D | undefined;
    fighter.traverse((n) => {
      if (/^DEF-hand\.?R$/.test(n.name)) hand = n;
      const sp = /^DEF-spine\.?00([123])$/.exec(n.name);
      if (sp && (n as THREE.Bone).isBone) this.spine[Number(sp[1]) - 1] = n as THREE.Bone;
    });
    this.spine = this.spine.filter(Boolean);

    // Poly Haven katana: blade along +Y, guard at the origin; shift so the grip sits in the palm.
    const sword = new THREE.Group();
    katana.traverse((n) => {
      if ((n as THREE.Mesh).isMesh) n.castShadow = true;
    });
    katana.position.y = 0.17;
    sword.add(katana);
    sword.position.set(0, 0.075, 0.028);
    sword.rotation.set(Math.PI / 2, 0, 0);
    const fit = this.srcPose && skin ? handFit(this.srcPose, skin.pose) : undefined;
    if (fit && skin?.handR) {
      hand = skin.handR;
      fitToHand(sword, fit);
    }
    hand?.add(sword);
    this.handR = hand;
    this.sigil = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, 0.9),
      new THREE.MeshBasicMaterial({ map: sigilTexture(), color: BOLT_COLOR, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
    );
    this.sigil.renderOrder = 9;
    o.scene.add(this.sigil);

    const glowMat = new THREE.MeshBasicMaterial({ color: 0xff3b2f, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const blade = new THREE.PlaneGeometry(0.07, 0.74);
    this.bladeGlow = new THREE.Mesh(blade, glowMat);
    const cross = new THREE.Mesh(blade, glowMat);
    cross.rotation.y = Math.PI / 2;
    this.bladeGlow.add(cross);
    this.bladeGlow.position.y = 0.17 + 0.36;
    sword.add(this.bladeGlow);
    this.tip.position.y = 0.17 + 0.7;
    sword.add(this.tip);
    this.glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTexture(), color: 0xff3b2f, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
    this.glint.renderOrder = 10;
    o.scene.add(this.glint);

    const target = document.getElementById('target-hp');
    const name = el('div', 'duel-name', 'Vermilion Duelist');
    if (target) target.before(name);
    const guard = el('div', 'duel-guard', '<div class="ring"></div><div class="chev left"></div><div class="chev top"></div><div class="chev right"></div>');
    const player = el('div', 'duel-player', '<div class="row"><span>HP</span><span class="num"></span></div><div class="bar"><div class="lag"></div><div class="fill"></div></div>');
    this.hud = {
      guard,
      chev: {
        left: guard.querySelector('.left')!,
        top: guard.querySelector('.top')!,
        right: guard.querySelector('.right')!,
      },
      player,
      fill: player.querySelector('.fill')!,
      lag: player.querySelector('.lag')!,
      num: player.querySelector('.num')!,
      callout: el('div', 'duel-callout'),
      hurt: el('div', 'duel-hurt'),
    };
    this.mine = el('div', 'duel-mine', '<div class="chev left"></div><div class="chev top"></div><div class="chev right"></div><div class="lbl"></div>');
    this.syncBars();

    // Guard direction: flick the mouse left / up / right while RMB is held.
    addEventListener('mousemove', (e) => {
      this.flick.x += e.movementX || 0;
      this.flick.y += e.movementY || 0;
    });
  }

  get playerDown(): boolean {
    return this.playerHp <= 0;
  }

  get down(): boolean {
    return this.state === 'dead' || this.state === 'rise';
  }

  get position(): THREE.Vector3 {
    return this.root.position;
  }

  chest(): THREE.Vector3 {
    return new THREE.Vector3(this.root.position.x, this.root.position.y + 1.2, this.root.position.z);
  }

  /** Hands control of the duelist rig/HUD to DuelEngagement during 1:1 duel mode. */
  setExternalDuel(on: boolean): void {
    this.clearTell();
    this.attack = null;
    this.chain = 0;
    this.vel.set(0, 0, 0);
    if (on) {
      if (!this.down) this.enter('idle');
      this.hud.guard.style.display = 'none';
      for (const b of this.bolts) {
        disposeTree(b.head);
        disposeTree(b.tail.mesh);
      }
      this.bolts.length = 0;
      this.rig.mixer.stopAllAction();
    } else {
      this.yaw = this.root.rotation.y;
      if (!this.down) {
        this.rig.setLoco('Sword_Idle');
        this.enter('idle');
        this.cooldown = 1.1;
      }
      this.syncBars();
    }
  }

  /** Syncs HP changes (and death/down states) from DuelEngagement back to the world HUD & respawn timers. */
  syncExternalHp(enemyHp: number, playerHp: number): void {
    this.hp = Math.max(0, Math.min(MAX_HP, enemyHp));
    this.playerHp = Math.max(0, Math.min(PLAYER_MAX_HP, playerHp));
    this.syncBars();
    if (this.hp <= 0 && !this.down) {
      this.enter('dead');
      this.rig.play('Death01', 0, 1, 0.1);
    }
    if (this.playerHp <= 0 && this.playerDownT <= 0) {
      this.playerDownT = 4.5;
      this.o.onPlayerDown();
    }
  }

  /** Retargets the enemy's visible skin from its animated rig while driven externally by DuelEngagement. */
  syncExternalVisual(): void {
    if (this.srcPose && this.skin) retarget(this.srcPose, this.skin.pose);
  }

  /** Damage from any player attack or spell. */
  hit(dmg: number, heavy = false, melee = false): HitResult {
    if (this.down) return 'none';
    if (this.state === 'dodge' && this.stateT < 0.55) return 'dodged';
    const wrongLane = melee && this.state === 'guard' && this.blockLane !== this.playerLane;
    if (wrongLane) this.callout(`Through on the ${this.playerLane}`, 'parry');
    if (this.state === 'guard' && this.facingPlayer(1.3) && !wrongLane) {
      this.rig.play('Sword_Block', 0.08, 1.4, 0.05);
      this.stateT = Math.min(this.stateT, 0.2);
      this.hp = Math.max(1, this.hp - dmg * 0.05);
      this.syncBars();
      return 'blocked';
    }
    this.hp = Math.max(0, this.hp - dmg);
    this.syncBars();
    this.clearTell();
    if (this.hp <= 0) {
      this.enter('dead');
      this.rig.play('Death01', 0, 1, 0.1);
      this.callout('Duelist slain', 'parry');
      return 'hit';
    }
    // Lights interrupt a wind-up; a heavy always knocks back.
    const armoured = this.state === 'strike' && this.attack?.heavy && !heavy;
    if (armoured) return 'hit';
    this.enter('stagger');
    this.attack = null;
    if (heavy && this.rig.has('Hit_Knockback') && Math.random() < 0.6) {
      this.rig.play('Hit_Knockback', 0, 1.15, 0.06);
      this.stagger = 0.72;
      this.vel.copy(this.awayFromPlayer()).multiplyScalar(3.2);
    } else {
      this.rig.play(Math.random() < 0.5 ? 'Hit_Chest' : 'Hit_Head', 0, 1, 0.05);
      this.stagger = heavy ? 0.5 : 0.36;
      this.vel.copy(this.awayFromPlayer()).multiplyScalar(heavy ? 1.6 : 0.8);
    }
    this.cooldown = Math.min(this.cooldown, 0.5 + Math.random() * 0.6);
    return 'hit';
  }

  private stagger = 0.4;

  update(dt: number, f: DuelFrame): void {
    this.t += dt;
    this.stateT += dt;
    this.stanceNow = f.stance;
    this.readGuard(dt, f);

    const p = this.o.player.position;
    const pos = this.root.position;
    const to = new THREE.Vector3(p.x - pos.x, 0, p.z - pos.z);
    const dist = to.length();
    const faceYaw = Math.atan2(to.x, to.z);
    const home = Math.hypot(pos.x - this.o.spawn.x, pos.z - this.o.spawn.z);
    const engaged = this.playerHp > 0 && dist < 16 && Math.hypot(p.x - this.o.spawn.x, p.z - this.o.spawn.z) < 24;

    // Player reading: react to the start of a player attack with a block or a side-step.
    if (f.attacking && !this.prevAttacking && dist < 4.2 && (this.state === 'circle' || this.state === 'approach' || this.state === 'recover' && this.stateT > 0.3)) {
      const r = Math.random();
      if (r < 0.34) this.startGuard();
      else if (r < 0.52 && this.t - this.lastDodge > 2.5) this.startDodge(faceYaw);
    }
    this.prevAttacking = f.attacking;

    if (this.playerHp <= 0) {
      this.playerDownT -= dt;
      if (this.playerDownT <= 0) {
        this.playerHp = PLAYER_MAX_HP;
        this.syncBars();
      }
    } else if (!engaged || this.down) {
      this.playerHp = Math.min(PLAYER_MAX_HP, this.playerHp + 6 * dt);
      this.syncBars();
    }

    let moveYaw = faceYaw;
    let turn = 7;
    let speed = 0;
    switch (this.state) {
      case 'idle': {
        if (engaged) this.enter('approach');
        else if (home > 0.6) {
          moveYaw = Math.atan2(this.o.spawn.x - pos.x, this.o.spawn.z - pos.z);
          this.steer(moveYaw, 1.4, dt);
          speed = 1.4;
        } else {
          this.steer(0, 0, dt);
          this.hp = Math.min(MAX_HP, this.hp + 25 * dt);
          this.syncBars();
        }
        if (!engaged) moveYaw = home > 0.6 ? moveYaw : this.yaw;
        break;
      }
      case 'approach': {
        if (!engaged) { this.enter('idle'); break; }
        const run = dist > 6 ? 3.4 : 1.5;
        if (dist > RING + 0.6) {
          this.steer(faceYaw, run, dt);
          speed = run;
        } else this.startCircle();
        if (dist < 4.5 && dist > 3 && this.cooldown <= 0 && Math.random() < dt * 0.8) this.startAttack(ATTACKS.thrust);
        else if (dist > 5.5 && dist < 15 && this.rangedCd <= 0 && Math.random() < dt * 1.5) this.startCast();
        break;
      }
      case 'cast': {
        this.steer(faceYaw, 0, dt);
        turn = 6;
        const k = Math.min(1, this.stateT / CAST_WINDUP);
        if (this.cast === 0) {
          this.showSigil(k);
          if (this.stateT >= CAST_WINDUP) {
            this.cast = 1;
            this.rig.play('Spell_Simple_Shoot', 0, 1.2, 0.06);
          }
        } else if (this.cast === 1 && this.stateT >= CAST_WINDUP + 0.14) {
          this.cast = 2;
          this.clearTell();
          this.fireBolt();
        } else if (this.stateT >= CAST_WINDUP + 0.6) {
          this.rig.end(0.25);
          this.enter(engaged ? 'approach' : 'idle');
        }
        break;
      }
      case 'circle': {
        if (!engaged) { this.enter('idle'); break; }
        this.circleFor -= dt;
        const radial = THREE.MathUtils.clamp((dist - RING) * 1.6, -1.4, 1.4);
        const tx = Math.cos(faceYaw) * this.circleDir;
        const tz = -Math.sin(faceYaw) * this.circleDir;
        const want = new THREE.Vector3(tx * 1.15 + (to.x / Math.max(dist, 1e-3)) * radial, 0, tz * 1.15 + (to.z / Math.max(dist, 1e-3)) * radial);
        speed = want.length();
        this.steer(Math.atan2(want.x, want.z), speed, dt);
        if (this.circleFor <= 0) {
          this.circleDir = -this.circleDir;
          this.circleFor = 0.9 + Math.random() * 1.6;
        }
        if (dist > RING + 2) this.enter('approach');
        else if (this.cooldown <= 0 && dist < 3.1) this.startAttack(this.pickAttack());
        break;
      }
      case 'windup':
      case 'strike': {
        const a = this.attack!;
        const act = this.rig.shot;
        this.steer(faceYaw, 0, dt);
        turn = this.state === 'windup' ? 5 : 1.5;
        if (!act) { this.recover(); break; }
        if (this.state === 'windup') {
          if (act.time >= a.hold) act.timeScale = (a.contact - a.hold) * 0.12 / a.windup;
          const left = a.windup - this.stateT;
          this.tell(Math.min(1, this.stateT / a.windup), a, left < PARRY_WINDOW);
          if (left <= 0) {
            this.enter('strike');
            act.timeScale = a.release;
            this.o.sfx('swing');
          }
        } else {
          this.tell(1, a, true);
          if (a.lunge && act.time < a.contact) {
            const k = Math.max(0, dist - 1.1);
            this.vel.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(Math.min(a.lunge, k * 8));
          }
          if (!this.resolved && act.time >= a.contact) {
            this.resolved = true;
            this.clearTell();
            this.resolveStrike(a, f, dist, faceYaw);
            if (this.state !== 'strike') break;
          }
          if (act.time >= a.end) {
            if (a.rec && this.rig.has(a.rec)) this.rig.play(a.rec, 0, 1.1, 0.08);
            else this.rig.end(0.25);
            this.recover();
          }
        }
        break;
      }
      case 'recover': {
        this.steer(faceYaw, 0, dt);
        turn = 3;
        if (this.chain > 0 && this.stateT > 0.18 && dist < 3) {
          this.chain--;
          this.startAttack(this.attack?.dir === 'left' ? ATTACKS.right : ATTACKS.left);
        } else if (this.stateT > 0.65) {
          this.rig.end(0.25);
          this.startCircle();
        }
        break;
      }
      case 'guard': {
        this.steer(faceYaw, 0, dt);
        if (this.stateT > 0.8) {
          this.rig.end(0.2);
          // A blocked string is answered with a riposte half of the time.
          if (dist < 3 && Math.random() < 0.5) this.startAttack(ATTACKS[Math.random() < 0.5 ? 'left' : 'right']);
          else this.startCircle();
        }
        break;
      }
      case 'dodge': {
        moveYaw = this.yaw;
        turn = 0;
        this.vel.multiplyScalar(Math.exp(-2.2 * dt));
        if (this.stateT > 0.85) {
          this.rig.end(0.25);
          this.startCircle();
        }
        break;
      }
      case 'stagger': {
        turn = 0;
        this.vel.multiplyScalar(Math.exp(-5 * dt));
        if (this.stateT > this.stagger) {
          this.rig.end(0.2);
          if (dist < 3 && Math.random() < 0.45) {
            this.cooldown = 0;
            this.startAttack(this.pickAttack());
          } else this.startCircle();
        }
        break;
      }
      case 'dead': {
        turn = 0;
        this.vel.set(0, 0, 0);
        if (this.stateT > 5) {
          this.hp = MAX_HP;
          this.syncBars();
          this.enter('rise');
          this.rig.play('LayToIdle', 0, 1.2, 0.3);
        }
        break;
      }
      case 'rise': {
        turn = 0;
        if (this.stateT > 1.2) {
          this.rig.end(0.3);
          this.cooldown = 1.5;
          this.enter('idle');
        }
        break;
      }
    }
    this.cooldown -= dt;
    this.rangedCd -= dt;
    this.updateBolts(dt, f);

    // Movement, ground snapping, keep clear of the player.
    pos.addScaledVector(this.vel, dt);
    const sep = Math.hypot(pos.x - p.x, pos.z - p.z);
    if (sep < 0.95 && sep > 1e-4 && !this.down) {
      pos.x = p.x + ((pos.x - p.x) / sep) * 0.95;
      pos.z = p.z + ((pos.z - p.z) / sep) * 0.95;
    }
    pos.y = THREE.MathUtils.damp(pos.y, this.o.heightAt(pos.x, pos.z), 20, dt);

    // Face the player; when strafing, swing the hips toward travel and counter-twist the spine.
    const facing = this.state === 'idle' && !engaged ? moveYaw : faceYaw;
    if (turn > 0) this.yaw += THREE.MathUtils.clamp(angleDelta(this.yaw, facing), -turn * dt, turn * dt);
    let wantWarp = 0;
    let back = 1;
    if (speed > 0.3 && (this.state === 'circle' || this.state === 'approach' && dist < 6)) {
      const rel = angleDelta(this.yaw, Math.atan2(this.vel.x, this.vel.z));
      if (Math.abs(rel) > Math.PI * 0.6) {
        back = -1;
        wantWarp = THREE.MathUtils.clamp(angleDelta(this.yaw, Math.atan2(this.vel.x, this.vel.z) + Math.PI), -1.1, 1.1);
      } else wantWarp = THREE.MathUtils.clamp(rel, -1.1, 1.1);
    }
    this.warp = THREE.MathUtils.damp(this.warp, wantWarp, 10, dt);
    this.root.rotation.y = this.yaw + this.warp;

    const v = this.vel.length();
    if (v < 0.3) this.rig.setLoco('Sword_Idle');
    else if (v < 2.2) this.rig.setLoco('Walk_Loop', back * THREE.MathUtils.clamp(v / 1.25, 0.6, 1.5));
    else this.rig.setLoco('Jog_Fwd_Loop', THREE.MathUtils.clamp(v / 3.4, 0.7, 1.3));

    this.rig.mixer.update(dt);
    if (Math.abs(this.warp) > 1e-3 && this.spine.length) {
      this.root.updateMatrixWorld(true);
      const w = [0.4, 0.35, 0.25];
      for (let i = 0; i < this.spine.length; i++) twist(this.spine[i], -this.warp * (w[i] ?? 0.25));
    }
    if (this.srcPose && this.skin) retarget(this.srcPose, this.skin.pose);

    this.updateHud(dist, f);
  }

  // --- behaviour helpers ---

  private enter(s: State): void {
    this.state = s;
    this.stateT = 0;
  }

  private steer(yaw: number, speed: number, dt: number): void {
    const want = new THREE.Vector3(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed);
    const dv = want.sub(this.vel);
    const max = 9 * dt;
    if (dv.length() > max) dv.setLength(max);
    this.vel.add(dv);
  }

  private facingPlayer(limit: number): boolean {
    const p = this.o.player.position;
    return Math.abs(angleDelta(this.yaw, Math.atan2(p.x - this.root.position.x, p.z - this.root.position.z))) < limit;
  }

  private awayFromPlayer(): THREE.Vector3 {
    const p = this.o.player.position;
    return new THREE.Vector3(this.root.position.x - p.x, 0, this.root.position.z - p.z).normalize();
  }

  private startCircle(): void {
    this.enter('circle');
    if (Math.random() < 0.5) this.circleDir = -this.circleDir;
    this.circleFor = 0.8 + Math.random() * 1.4;
  }

  private pickAttack(): AttackDef {
    const r = Math.random();
    return r < 0.34 ? ATTACKS.left : r < 0.68 ? ATTACKS.right : r < 0.9 ? ATTACKS.heavy : ATTACKS.thrust;
  }

  private startAttack(a: AttackDef): void {
    if (!this.rig.has(a.clip)) return;
    this.attack = a;
    this.resolved = false;
    this.enter('windup');
    this.vel.multiplyScalar(0.3);
    this.rig.play(a.clip, a.from, 1, 0.12);
    if (!a.heavy && this.chain === 0 && Math.random() < 0.35) this.chain = 1;
  }

  private startCast(): void {
    if (!this.rig.has('Spell_Simple_Shoot')) return;
    this.enter('cast');
    this.cast = 0;
    this.chain = 0;
    this.vel.multiplyScalar(0.2);
    this.rangedCd = 3.5 + Math.random() * 2.5;
    this.rig.play(this.rig.has('Spell_Simple_Enter') ? 'Spell_Simple_Enter' : 'Spell_Simple_Shoot', 0, 0.9, 0.12);
    this.o.sfx('cast');
  }

  private castPoint(): THREE.Vector3 {
    const at = this.handR ? this.handR.getWorldPosition(new THREE.Vector3()) : this.chest();
    at.y = Math.max(at.y, this.root.position.y + 1.1);
    return at.addScaledVector(new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), 0.4);
  }

  private showSigil(k: number): void {
    const s = this.sigil;
    s.position.copy(this.castPoint());
    s.lookAt(this.o.player.position.x, this.o.player.position.y + 1.2, this.o.player.position.z);
    s.rotateZ(this.t * 3);
    s.scale.setScalar(0.4 + 0.8 * k);
    s.material.opacity = Math.min(1, k * 1.4) * (k > 0.7 ? 1 : 0.7 + 0.3 * Math.sin(this.t * 24));
    const g = this.glint.material as THREE.SpriteMaterial;
    g.color.setHex(BOLT_COLOR);
    g.opacity = k;
    this.glint.scale.setScalar(0.5 + 0.6 * k);
  }

  private fireBolt(): void {
    const from = this.castPoint();
    const params = { style: 'radiant', color: '#ff7a2e', color2: '#fff1c8', intensity: 1.4, scale: 1 } as FxParams;
    const head = makeOrb(1);
    applyParams(head.material, params);
    head.material.uniforms.uScale.value = 1.1;
    head.position.copy(from);
    const tail = new Ribbon(24);
    applyParams(tail.material, params);
    tail.u.uWidth.value = 0.3;
    tail.reset(from);
    this.o.scene.add(head, tail.mesh);
    const p = this.o.player.position;
    const vel = new THREE.Vector3(p.x, p.y + 1.1, p.z).sub(from).setLength(BOLT_SPEED);
    this.bolts.push({ head, tail, vel, life: 2.2, homing: 0.45, reflected: false, passed: false });
    this.o.sfx('swing');
  }

  private updateBolts(dt: number, f: DuelFrame): void {
    const p = this.o.player.position;
    const chestP = new THREE.Vector3(p.x, p.y + 1.1, p.z);
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      const pos = b.head.position;
      const target = b.reflected ? this.chest() : chestP;
      if (b.homing > 0 || b.reflected) {
        b.homing -= dt;
        const want = target.clone().sub(pos).setLength(BOLT_SPEED);
        b.vel.lerp(want, Math.min(1, (b.reflected ? 8 : 2.2) * dt)).setLength(BOLT_SPEED);
      }
      pos.addScaledVector(b.vel, dt);
      b.tail.push(pos);
      b.life -= dt;
      let gone = b.life <= 0 || pos.y < this.o.heightAt(pos.x, pos.z) + 0.1;
      if (!gone && b.reflected && pos.distanceTo(target) < 0.6) {
        gone = true;
        this.o.impact(pos.clone(), false);
        this.hit(18, true);
      } else if (!gone && !b.reflected && !b.passed && pos.distanceTo(chestP) < 0.6 && this.playerHp > 0) {
        const toBolt = Math.atan2(pos.x - p.x, pos.z - p.z);
        const facing = Math.abs(angleDelta(f.yaw, toBolt)) < 1.4;
        const fresh = this.t - Math.max(this.stanceAt, this.guardAt) <= PARRY_WINDOW + 0.06;
        if (f.dodging) {
          b.passed = true;
          this.callout('Evaded', 'block');
        } else if (f.stance && facing && fresh) {
          b.reflected = true;
          b.life = 2;
          b.vel.copy(this.chest().sub(pos).setLength(BOLT_SPEED));
          this.o.onPlayerGuard(true);
          this.o.sfx('parry');
          this.callout('Deflected', 'parry');
        } else if (f.stance && facing) {
          gone = true;
          this.o.impact(pos.clone(), true);
          this.o.onPlayerGuard(false);
          this.o.sfx('block');
          this.callout('Blocked', 'block');
        } else {
          gone = true;
          this.o.impact(pos.clone(), false);
          this.damagePlayer(10, false);
        }
      } else if (gone && b.life > 0) this.o.impact(pos.clone(), false);
      if (gone) {
        disposeTree(b.head);
        disposeTree(b.tail.mesh);
        this.bolts.splice(i, 1);
      }
    }
  }

  private recover(): void {
    this.enter('recover');
    this.cooldown = 1.1 + Math.random() * 1.3;
  }

  private startGuard(): void {
    this.clearTell();
    this.attack = null;
    this.chain = 0;
    // It reads the player's lane most of the time; otherwise it guesses and can be hit round the block.
    const lanes: GuardDir[] = ['left', 'top', 'right'];
    this.blockLane = Math.random() < 0.6 ? this.playerLane : lanes[Math.floor(Math.random() * 3)];
    this.enter('guard');
    this.vel.set(0, 0, 0);
    this.rig.play('Sword_Block', 0, 1.1, 0.06);
  }

  private startDodge(faceYaw: number): void {
    if (!this.rig.has('Roll')) return;
    this.clearTell();
    this.attack = null;
    this.chain = 0;
    this.lastDodge = this.t;
    const side = Math.random() < 0.5 ? 1 : -1;
    const dir = faceYaw + side * Math.PI * 0.62;
    this.yaw = dir;
    this.vel.set(Math.sin(dir), 0, Math.cos(dir)).multiplyScalar(4.2);
    this.enter('dodge');
    this.rig.play('Roll', 0.05, 1.5, 0.06);
  }

  private resolveStrike(a: AttackDef, f: DuelFrame, dist: number, faceYaw: number): void {
    const inReach = dist < a.reach && this.facingPlayer(0.9);
    if (!inReach) return;
    const playerFacing = Math.abs(angleDelta(f.yaw, faceYaw + Math.PI)) < 1.4;
    const guardOk = simpleGuard || this.guard === a.dir;
    const fresh = Math.max(this.stanceAt, this.guardAt);
    const parried = f.stance && playerFacing && guardOk && this.t - fresh <= PARRY_WINDOW + 0.06;
    if (f.dodging) {
      this.callout('Evaded', 'block');
      return;
    }
    if (parried) {
      this.o.onPlayerGuard(true);
      this.o.sfx('parry');
      this.callout('Parry', 'parry');
      this.chain = 0;
      this.attack = null;
      this.enter('stagger');
      this.stagger = 1.25;
      this.rig.play(this.rig.has('Idle_Shield_Break') ? 'Idle_Shield_Break' : 'Hit_Chest', 0, 1, 0.06);
      this.vel.copy(this.awayFromPlayer()).multiplyScalar(1.4);
      return;
    }
    if (f.stance && playerFacing && guardOk && !a.unblockable) {
      this.o.onPlayerGuard(false);
      this.o.sfx('block');
      this.callout('Blocked', 'block');
      if (a.heavy) this.damagePlayer(2, false);
      this.rig.play('Sword_Block', 0.15, 1.6, 0.05);
      this.chain = Math.random() < 0.3 ? 1 : 0;
      this.recover();
      return;
    }
    if (f.stance && a.unblockable) this.callout('Unblockable', 'bad');
    else if (f.stance && !guardOk) this.callout(`Guard ${a.dir}`, 'bad');
    this.damagePlayer(a.dmg, a.heavy);
  }

  private damagePlayer(dmg: number, heavy: boolean): void {
    if (this.playerHp <= 0) return;
    this.playerHp = Math.max(0, this.playerHp - dmg);
    this.syncBars();
    this.o.sfx(heavy ? 'heavy' : 'hurt');
    if (dmg > 3) {
      this.o.onPlayerHit(dmg, heavy, this.root.position.clone());
      this.hud.hurt.classList.add('on');
      requestAnimationFrame(() => requestAnimationFrame(() => this.hud.hurt.classList.remove('on')));
    }
    if (this.playerHp <= 0) {
      this.playerDownT = 4.5;
      this.chain = 0;
      this.callout('Defeated', 'bad');
      this.o.onPlayerDown();
      this.rig.end(0.3);
      this.enter('idle');
    }
  }

  private readGuard(dt: number, f: DuelFrame): void {
    if (f.stance && !this.prevStance) this.stanceAt = this.t;
    this.prevStance = f.stance;
    if (this.flick.length() > 26) {
      const next: GuardDir = Math.abs(this.flick.x) > Math.abs(this.flick.y) * 0.8 ? (this.flick.x < 0 ? 'left' : 'right') : this.flick.y < 0 ? 'top' : this.guard;
      if (next !== this.guard) {
        this.guard = next;
        this.guardAt = this.t;
      }
      this.flick.set(0, 0);
    }
    this.flick.multiplyScalar(Math.exp(-7 * dt));
  }

  // --- telegraph + HUD ---

  private tell(k: number, a: AttackDef, now: boolean): void {
    const color = a.unblockable ? 0xff9a1a : 0xff3b2f;
    (this.glint.material as THREE.SpriteMaterial).color.setHex(color);
    (this.bladeGlow.material as THREE.MeshBasicMaterial).color.setHex(color);
    const pulse = now ? 1 : 0.55 + 0.25 * Math.sin(this.t * 30);
    (this.glint.material as THREE.SpriteMaterial).opacity = Math.min(1, k * 1.6) * pulse;
    (this.bladeGlow.material as THREE.MeshBasicMaterial).opacity = 0.25 + 0.55 * k;
    this.glint.scale.setScalar((a.heavy ? 0.9 : 0.6) * (0.6 + 0.8 * k) * (now ? 1.3 : 1));
  }

  private clearTell(): void {
    this.sigil.material.opacity = 0;
    (this.glint.material as THREE.SpriteMaterial).opacity = 0;
    (this.bladeGlow.material as THREE.MeshBasicMaterial).opacity = 0;
  }

  private callout(text: string, cls: string): void {
    const c = this.hud.callout;
    c.textContent = text;
    c.className = `${cls} show`;
    this.calloutT = 0.55;
  }

  private syncBars(): void {
    this.o.hpFill.style.width = `${(this.hp / MAX_HP) * 100}%`;
    const k = this.playerHp / PLAYER_MAX_HP;
    this.hud.fill.style.width = this.hud.lag.style.width = `${k * 100}%`;
    this.hud.num.textContent = `${Math.ceil(this.playerHp)} / ${PLAYER_MAX_HP}`;
    this.hud.player.classList.toggle('low', k < 0.3);
  }

  private updateHud(dist: number, f: DuelFrame): void {
    this.tip.getWorldPosition(this.glint.position);
    if (this.calloutT > 0) {
      this.calloutT -= 1 / 60;
      if (this.calloutT <= 0) this.hud.callout.classList.remove('show');
    }
    this.mine.classList.toggle('show', (f.stance || f.attacking || !!f.winding) && this.playerHp > 0);
    this.mine.classList.toggle('atk', f.attacking || !!f.winding);
    const lane = f.winding ? f.lane ?? 'none' : f.attacking ? this.playerLane : this.guard;
    this.mine.dataset.dir = lane;
    this.mine.querySelector('.lbl')!.textContent = f.winding ? (f.lane ? `Release: attack ${f.lane}` : 'Drag left, up or right') : `${f.attacking ? 'Attacking' : 'Guarding'} ${lane}`;
    const g = this.hud.guard;
    const show = !this.down && dist < 9 && this.playerHp > 0;
    const p = this.chest().project(this.o.camera);
    if (!show || p.z > 1) {
      g.style.display = 'none';
      return;
    }
    g.style.display = 'block';
    g.style.left = `${(p.x * 0.5 + 0.5) * innerWidth}px`;
    g.style.top = `${(-p.y * 0.5 + 0.5) * innerHeight}px`;
    const a = (this.state === 'windup' || this.state === 'strike') && !this.resolved ? this.attack : null;
    g.querySelector('.ring')!.classList.toggle('ranged', this.state === 'cast' && this.cast === 0);
    const late = a && (this.state === 'strike' || a.windup - this.stateT < PARRY_WINDOW);
    for (const d of ['left', 'top', 'right'] as GuardDir[]) {
      const c = this.hud.chev[d];
      c.classList.toggle('mine', f.stance && d === this.guard);
      c.classList.toggle('incoming', !!a && a.dir === d);
      c.classList.toggle('blocking', this.state === 'guard' && d === this.blockLane);
      c.classList.toggle('unblockable', !!a?.unblockable);
      c.classList.toggle('now', !!late && a?.dir === d);
    }
  }
}

function twist(bone: THREE.Bone, angle: number): void {
  const parent = bone.parent;
  if (!parent) return;
  const pq = parent.getWorldQuaternion(new THREE.Quaternion());
  const q = new THREE.Quaternion().setFromAxisAngle(UP, angle);
  bone.quaternion.premultiply(pq.clone().invert().multiply(q).multiply(pq));
}

export async function createDuelist(o: DuelistOptions): Promise<Duelist> {
  const [[fighter, katana], skin] = await Promise.all([assets, enemySkin]);
  const d = new Duelist(o, fighter.scene, katana.scene, skin);
  if (import.meta.env.DEV) (globalThis as { __duel?: Duelist }).__duel = d;
  return d;
}
