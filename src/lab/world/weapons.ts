import * as THREE from 'three';
import { fitToHand, type HandFit, type SkinId } from './skins';

export type Weapon = 'fists' | 'sword' | 'staff';
export type CharId = 'vita' | 'mannequin' | SkinId;
export type SpellArm = 'right' | 'left';
export type QuickThrowStyle = 'snap' | 'sidearm' | 'rising';

export interface AnimatorLike {
  has(name: string): boolean;
  playOnce(name: string, timeScale?: number, fade?: number, onDone?: () => void): void;
}

export interface WeaponPoseInput {
  dt: number;
  elapsed: number;
  weapon: Weapon;
  char: CharId;
  aiming: boolean;
  stance: boolean;
  charging: boolean;
  chargeK: number;
  aimBlend: number;
  speed: number;
  grounded: boolean;
  dashing: boolean;
  attacking: boolean;
  aimPoint: THREE.Vector3;
  playerPos: THREE.Vector3;
  playerYaw: number;
}

interface QuickThrowState {
  active: boolean;
  t: number;
  duration: number;
  style: QuickThrowStyle;
  yawJitter: number;
  pitchJitter: number;
  rollJitter: number;
  aimDir: THREE.Vector3;
}

interface CharacterWeapons {
  handR: THREE.Object3D;
  handL?: THREE.Object3D;
  swordRoot: THREE.Group;
  staffRoot: THREE.Group;
  staffPivot: THREE.Group;
  staffTip: THREE.Object3D;
  /** Canonical basis rotation that maps weapon (+X edge, +Y tip, +Z flat) into this hand bone's local space. */
  handBasis: THREE.Quaternion;
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);

function prepMeshes(o: THREE.Object3D): void {
  o.traverse((n) => {
    const m = n as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.frustumCulled = false;
    }
  });
}

function applyWorldDelta(bone: THREE.Bone, worldDelta: THREE.Quaternion): void {
  if (!bone.parent) return;
  bone.parent.getWorldQuaternion(_q1);
  bone.getWorldQuaternion(_q2);
  _q2.premultiply(worldDelta);
  bone.quaternion.copy(_q1.invert().multiply(_q2));
  bone.updateMatrixWorld(true);
}

function applyWorldAxisAngle(bone: THREE.Bone, axis: THREE.Vector3, angle: number): void {
  if (Math.abs(angle) < 1e-4) return;
  _q3.setFromAxisAngle(axis, angle);
  applyWorldDelta(bone, _q3);
}

/**
 * Aim a bone's child direction (from `bone` to `child`) toward `wantWorldDir` with blend weight `w`.
 */
function aimBoneToward(bone: THREE.Bone, child: THREE.Object3D, wantWorldDir: THREE.Vector3, w: number): void {
  if (w < 1e-3) return;
  bone.getWorldPosition(_v1);
  child.getWorldPosition(_v2);
  _v2.sub(_v1);
  if (_v2.lengthSq() < 1e-6) return;
  _v2.normalize();
  _v3.copy(wantWorldDir).normalize();
  _q3.setFromUnitVectors(_v2, _v3);
  _qDelta.identity().slerp(_q3, THREE.MathUtils.clamp(w, 0, 1));
  applyWorldDelta(bone, _qDelta);
}

/**
 * Per-character weapon grips, upper-body idle/guard/charge/aim poses, casting arm selection,
 * and randomized staff quick-throw animation.
 *
 * Coordinate bases verified against the rest poses of both rigs (facing +Z, right is -X, up is +Y):
 * - UAL mannequin `DEF-hand.R`: +X = dorsal (up), +Y = wrist->fingers (-X), +Z = thumb side (+Z).
 * - Vita VRM `J_Bip_R_Hand`:    +X = wrist->fingers (-X), +Y = dorsal (up), +Z = pinky side (-Z).
 *
 * Canonical weapon space (Blender in-house sword.glb & staff.glb):
 * - +Y = along blade / staff shaft toward tip/crystal
 * - +X = blade cutting edge / staff head width
 * - +Z = blade flat normal / staff depth
 */
export class WeaponsRig {
  private body: THREE.Object3D;
  private bones = new Map<string, THREE.Bone>();
  private rigs: Partial<Record<CharId, CharacterWeapons>> = {};
  private swordScene!: THREE.Object3D;
  private staffScene!: THREE.Object3D;
  private mannequinBasis = new THREE.Quaternion();

  // Source skeleton (UAL) upper-body bones; edits here retarget automatically onto Vita VRM.
  private spineMid?: THREE.Bone;
  private spineChest?: THREE.Bone;
  private upperArmR?: THREE.Bone;
  private forearmR?: THREE.Bone;
  private handRBone?: THREE.Bone;
  private upperArmL?: THREE.Bone;
  private forearmL?: THREE.Bone;
  private handLBone?: THREE.Bone;
  private fingersR: THREE.Bone[] = [];
  private fingersL: THREE.Bone[] = [];

  // Smooth pose weights (0..1) so transitions never pop.
  private wStaffIdle = 0;
  private wStaffCharge = 0;
  private wSwordGuard = 0;
  private wSwordCharge = 0;
  private wFistsGuard = 0;
  private wFistsCharge = 0;
  private wStaffAim = 0;

  private lastQuickStyle: QuickThrowStyle | null = null;
  private quickThrow: QuickThrowState = {
    active: false,
    t: 0,
    duration: 0.28,
    style: 'snap',
    yawJitter: 0,
    pitchJitter: 0,
    rollJitter: 0,
    aimDir: new THREE.Vector3(0, 0, 1),
  };

  constructor(opts: {
    body: THREE.Object3D;
    vita: THREE.Object3D;
    swordScene: THREE.Object3D;
    staffScene: THREE.Object3D;
  }) {
    this.body = opts.body;
    opts.body.traverse((n) => {
      if ((n as THREE.Bone).isBone) this.bones.set(n.name, n as THREE.Bone);
    });

    const getBone = (a: string, b?: string) => this.bones.get(a) ?? (b ? this.bones.get(b) : undefined) ?? this.bones.get(a.replace('.', ''));
    this.spineMid = getBone('DEF-spine.002');
    this.spineChest = getBone('DEF-spine.003');
    this.upperArmR = getBone('DEF-upper_arm.R');
    this.forearmR = getBone('DEF-forearm.R');
    this.handRBone = getBone('DEF-hand.R');
    this.upperArmL = getBone('DEF-upper_arm.L');
    this.forearmL = getBone('DEF-forearm.L');
    this.handLBone = getBone('DEF-hand.L');

    for (const side of ['R', 'L'] as const) {
      const list = side === 'R' ? this.fingersR : this.fingersL;
      for (const f of ['f_index', 'f_middle', 'f_ring', 'f_pinky']) {
        for (const seg of ['01', '02', '03']) {
          const b = getBone(`DEF-${f}.${seg}.${side}`, `DEF-${f}${seg}${side}`);
          if (b) list.push(b);
        }
      }
    }

    // Mannequin DEF-hand.R basis: weapon +X -> hand +Y, weapon +Y -> hand +Z, weapon +Z -> hand +X.
    this.swordScene = opts.swordScene;
    this.staffScene = opts.staffScene;
    const mannequinBasis = this.mannequinBasis.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(1, 0, 0),
      ),
    );
    // Vita J_Bip_R_Hand basis: weapon +X -> hand +X, weapon +Y -> hand -Z (thumb side), weapon +Z -> hand +Y.
    const vitaBasis = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(
        new THREE.Vector3(1, 0, 0),
        new THREE.Vector3(0, 0, -1),
        new THREE.Vector3(0, 1, 0),
      ),
    );

    const handRM = this.handRBone;
    const handLM = this.handLBone;
    if (handRM) this.rigs.mannequin = this.attachMannequinStyle(handRM, handLM);

    let handRV: THREE.Object3D | undefined;
    let handLV: THREE.Object3D | undefined;
    opts.vita.traverse((n) => {
      if (n.name === 'J_Bip_R_Hand') handRV = n;
      else if (n.name === 'J_Bip_L_Hand') handLV = n;
    });
    if (handRV) {
      this.rigs.vita = this.attachWeapons(
        handRV,
        handLV,
        opts.swordScene,
        opts.staffScene,
        vitaBasis,
        {
          scaleSword: 0.85,
          scaleStaff: 0.84,
          // Palm center in J_Bip_R_Hand: +X along fingers, -Y into palm, -Z toward thumb.
          palmOffsetSword: new THREE.Vector3(0.068, -0.02, -0.006),
          palmOffsetStaff: new THREE.Vector3(0.068, -0.02, -0.004),
          swordGripY: -0.05,
          staffGripY: 0.72,
        },
      );
    }
  }

  private attachMannequinStyle(handR: THREE.Object3D, handL: THREE.Object3D | undefined): CharacterWeapons {
    return this.attachWeapons(handR, handL, this.swordScene, this.staffScene, this.mannequinBasis, {
      scaleSword: 0.92,
      scaleStaff: 0.92,
      // Palm center in DEF-hand.R: -X into palm, +Y along fingers, +Z toward thumb.
      palmOffsetSword: new THREE.Vector3(-0.024, 0.084, 0.012),
      palmOffsetStaff: new THREE.Vector3(-0.024, 0.084, 0.008),
      swordGripY: -0.05,
      staffGripY: 0.72,
    });
  }

  /** Mount the mannequin's weapon grips in a retargeted skin's hand. */
  addSkin(id: SkinId, handR: THREE.Object3D, handL: THREE.Object3D | undefined, fit: HandFit): void {
    const rig = this.attachMannequinStyle(handR, handL);
    fitToHand(rig.swordRoot, fit);
    fitToHand(rig.staffRoot, fit);
    this.rigs[id] = rig;
  }

  private attachWeapons(
    handR: THREE.Object3D,
    handL: THREE.Object3D | undefined,
    swordScene: THREE.Object3D,
    staffScene: THREE.Object3D,
    handBasis: THREE.Quaternion,
    cfg: {
      scaleSword: number;
      scaleStaff: number;
      palmOffsetSword: THREE.Vector3;
      palmOffsetStaff: THREE.Vector3;
      swordGripY: number;
      staffGripY: number;
    },
  ): CharacterWeapons {
    // Sword mounted in canonical weapon space inside handR
    const swordRoot = new THREE.Group();
    swordRoot.name = 'WeaponSwordRoot';
    swordRoot.position.copy(cfg.palmOffsetSword);
    swordRoot.quaternion.copy(handBasis);
    const swordMesh = swordScene.clone(true);
    prepMeshes(swordMesh);
    swordMesh.scale.setScalar(cfg.scaleSword);
    // Shift hilt grip point to palm origin; slight forward cant (~6 deg) feels natural in hand
    swordMesh.position.set(0, -cfg.swordGripY * cfg.scaleSword, 0);
    swordRoot.add(swordMesh);
    handR.add(swordRoot);

    // Staff mounted inside a pivot group so it can smoothly stay upright in idle and pitch forward when aiming
    const staffRoot = new THREE.Group();
    staffRoot.name = 'WeaponStaffRoot';
    staffRoot.position.copy(cfg.palmOffsetStaff);
    staffRoot.quaternion.copy(handBasis);

    const staffPivot = new THREE.Group();
    staffPivot.name = 'WeaponStaffPivot';
    const staffMesh = staffScene.clone(true);
    prepMeshes(staffMesh);
    staffMesh.scale.setScalar(cfg.scaleStaff);
    // Grip along lower-mid shaft (y=0.72m) so butt sits cleanly below fist and ornate crystal rises above shoulder
    staffMesh.position.set(0, -cfg.staffGripY * cfg.scaleStaff, 0);
    staffPivot.add(staffMesh);

    const staffTip = new THREE.Object3D();
    staffTip.name = 'WeaponStaffTip';
    // Crystal center in staff.glb is at y = 1.57
    staffTip.position.set(0, (1.57 - cfg.staffGripY) * cfg.scaleStaff, 0);
    staffPivot.add(staffTip);

    staffRoot.add(staffPivot);
    handR.add(staffRoot);

    return { handR, handL, swordRoot, staffRoot, staffPivot, staffTip, handBasis };
  }

  /**
   * Which arm casts spells for the currently equipped weapon.
   * Over-the-right-shoulder reticle puts the right arm closest to the reticle line,
   * so Staff and Fists cast with the right arm; Sword frees the left arm if needed.
   */
  /** Sword group for a character; its local +Y runs along the blade. */
  getSwordRoot(char: CharId): THREE.Object3D | undefined {
    return this.rigs[char]?.swordRoot;
  }

  getSpellArm(weapon: Weapon): SpellArm {
    return weapon === 'sword' ? 'left' : 'right';
  }

  /**
   * World-space origin for spells/beams/ki blasts, respecting equipped item and character rig.
   */
  getSpellOrigin(weapon: Weapon, char: CharId, playerPos: THREE.Vector3, fromHand = false): THREE.Vector3 {
    const rig = this.rigs[char] ?? this.rigs.mannequin;
    const arm = this.getSpellArm(weapon);
    const out = new THREE.Vector3();
    if (rig) {
      let src: THREE.Object3D | undefined;
      if (weapon === 'staff') {
        src = fromHand ? rig.staffTip : rig.staffTip;
      } else if (arm === 'left' && rig.handL) {
        src = rig.handL;
      } else {
        src = rig.handR;
      }
      src.updateWorldMatrix(true, false);
      src.getWorldPosition(out);
    } else {
      out.copy(playerPos).setY(playerPos.y + 1.35);
    }
    if (out.y < playerPos.y + 0.85) out.y = playerPos.y + 1.25;
    return out;
  }

  setVisible(weapon: Weapon): void {
    for (const rig of Object.values(this.rigs)) {
      if (!rig) continue;
      rig.swordRoot.visible = weapon === 'sword';
      rig.staffRoot.visible = weapon === 'staff';
    }
  }

  /**
   * Select the proper looping idle clip so sword guard never loops one-shot Sword_Block
   * and fists guard never plays Idle_Shield_Loop.
   */
  getIdleClip(weapon: Weapon, aiming: boolean, stance: boolean, anim: AnimatorLike): string {
    if (weapon === 'staff') {
      return aiming && anim.has('Spell_Simple_Idle_Loop') ? 'Spell_Simple_Idle_Loop' : 'Idle_Loop';
    }
    if (weapon === 'sword') {
      // Both sword idle and sword guard use looping Sword_Idle as base; guard stance is layered procedurally.
      return anim.has('Sword_Idle') ? 'Sword_Idle' : 'Idle_Loop';
    }
    // Fists idle & fists guard use looping Idle_Loop as base (never Idle_Shield_Loop).
    void stance;
    return 'Idle_Loop';
  }

  /**
   * Trigger a fast, rough, slightly randomized staff quick-throw flick toward the true reticle target.
   * Never plays OverhandThrow while holding the staff.
   */
  triggerQuickThrow(
    target: THREE.Vector3,
    playerPos: THREE.Vector3,
    anim: AnimatorLike,
    onDone: () => void,
  ): { hitAt: number; style: QuickThrowStyle } {
    const styles: QuickThrowStyle[] = ['snap', 'sidearm', 'rising'];
    const pool = styles.filter((s) => s !== this.lastQuickStyle);
    const style = pool[Math.floor(Math.random() * pool.length)];
    this.lastQuickStyle = style;

    const duration = 0.24 + Math.random() * 0.1; // fast, snappy 0.24–0.34s toss
    this.quickThrow.active = true;
    this.quickThrow.t = 0;
    this.quickThrow.duration = duration;
    this.quickThrow.style = style;
    this.quickThrow.yawJitter = (Math.random() - 0.5) * 0.32;
    this.quickThrow.pitchJitter = (Math.random() - 0.5) * 0.24;
    this.quickThrow.rollJitter = (Math.random() - 0.5) * 0.35;
    this.quickThrow.aimDir.copy(target).sub(playerPos).setY(target.y - (playerPos.y + 1.35));
    if (this.quickThrow.aimDir.lengthSq() < 1e-4) this.quickThrow.aimDir.set(0, 0, 1);
    else this.quickThrow.aimDir.normalize();

    // Fast spell-shoot torso/legs foundation; our procedural quick-throw layer shapes the whip-toss arc.
    const timeScale = 2.0 + Math.random() * 0.55;
    if (anim.has('Spell_Simple_Shoot')) {
      anim.playOnce('Spell_Simple_Shoot', timeScale, 0.04, () => {
        this.quickThrow.active = false;
        onDone();
      });
    } else {
      onDone();
    }

    return { hitAt: duration * 0.36, style };
  }

  /**
   * Apply procedural upper-body weapon poses onto the UAL source skeleton (`body`).
   * Call AFTER `anim.mixer.update(dt)` and BEFORE `retargeter.apply()` so both Mannequin and Vita receive it.
   */
  applyPose(inp: WeaponPoseInput): void {
    const { dt, elapsed, weapon, aiming, stance, charging, chargeK, aimBlend, speed, grounded, dashing, attacking } = inp;
    const free = grounded && !dashing;

    // Advance quick-throw timer
    if (this.quickThrow.active) {
      this.quickThrow.t += dt;
      if (this.quickThrow.t >= this.quickThrow.duration) {
        this.quickThrow.active = false;
      }
    }

    // Target blend weights for each pose layer
    const tStaffIdle = weapon === 'staff' && free && !aiming && !charging && !attacking && !this.quickThrow.active ? (speed > 0.35 ? 0.72 : 1.0) : 0;
    const tStaffAim = weapon === 'staff' && free && (aiming || (charging && aiming)) ? Math.max(aimBlend, 0.85) : 0;
    const tStaffCharge = weapon === 'staff' && free && charging ? 1 : 0;
    const tSwordGuard = weapon === 'sword' && free && stance && !attacking && !charging ? 1 : 0;
    const tSwordCharge = weapon === 'sword' && free && charging && !attacking ? 1 : 0;
    const tFistsGuard = weapon === 'fists' && free && stance && !attacking && !charging ? 1 : 0;
    const tFistsCharge = weapon === 'fists' && free && charging && !attacking ? 1 : 0;

    this.wStaffIdle = THREE.MathUtils.damp(this.wStaffIdle, tStaffIdle, 11, dt);
    this.wStaffAim = THREE.MathUtils.damp(this.wStaffAim, tStaffAim, 13, dt);
    this.wStaffCharge = THREE.MathUtils.damp(this.wStaffCharge, tStaffCharge, 12, dt);
    this.wSwordGuard = THREE.MathUtils.damp(this.wSwordGuard, tSwordGuard, 14, dt);
    this.wSwordCharge = THREE.MathUtils.damp(this.wSwordCharge, tSwordCharge, 12, dt);
    this.wFistsGuard = THREE.MathUtils.damp(this.wFistsGuard, tFistsGuard, 14, dt);
    this.wFistsCharge = THREE.MathUtils.damp(this.wFistsCharge, tFistsCharge, 12, dt);

    this.body.updateMatrixWorld(true);

    // Character basis vectors in world space (player faces +Z rotated by playerYaw)
    const fwd = new THREE.Vector3(Math.sin(inp.playerYaw), 0, Math.cos(inp.playerYaw));
    // Character's right side: facing +Z -> right is -X -> (-cos(yaw), 0, sin(yaw))
    const right = new THREE.Vector3(-Math.cos(inp.playerYaw), 0, Math.sin(inp.playerYaw));
    const sway = Math.sin(elapsed * 2.1);

    // 1. STAFF IDLE / WALK CARRY (Genshin polearm/catalyst + Elden Ring upright staff hold)
    if (this.wStaffIdle > 0.01 && this.upperArmR && this.forearmR && this.handRBone) {
      const w = this.wStaffIdle;
      // Upper arm angles down and clearly out to the right so the staff clears the shoulder silhouette
      const wantUpper = new THREE.Vector3()
        .addScaledVector(_up, -0.76)
        .addScaledVector(right, 0.56)
        .addScaledVector(fwd, 0.18 + sway * 0.025)
        .normalize();
      aimBoneToward(this.upperArmR, this.forearmR, wantUpper, w * 0.9);

      // Forearm relaxes slightly downward and outward-forward so hand grips mid-shaft cleanly at hip/waist height
      const wantFore = new THREE.Vector3()
        .addScaledVector(fwd, 0.54)
        .addScaledVector(_up, -0.16 + sway * 0.03)
        .addScaledVector(right, 0.5)
        .normalize();
      aimBoneToward(this.forearmR, this.handRBone, wantFore, w * 0.95);
    }

    // 2. STAFF AIM (RMB held — right arm closer to reticle extends toward aimPoint, Elden Ring / Genshin cast aim)
    if (this.wStaffAim > 0.01 && this.upperArmR && this.forearmR && this.handRBone) {
      const w = this.wStaffAim;
      const shoulderPos = this.upperArmR.getWorldPosition(new THREE.Vector3());
      const aimDir = inp.aimPoint.clone().sub(shoulderPos);
      if (aimDir.lengthSq() > 1e-4) {
        aimDir.normalize();
        // Slight elbow bend: upper arm points slightly below/right of aimDir, forearm tracks directly to aimDir
        const wantUpper = aimDir.clone().addScaledVector(right, 0.18).addScaledVector(_up, -0.14).normalize();
        aimBoneToward(this.upperArmR, this.forearmR, wantUpper, w * 0.88);
        const wantFore = aimDir.clone().addScaledVector(_up, 0.05).normalize();
        aimBoneToward(this.forearmR, this.handRBone, wantFore, w * 0.92);
      }
      // Subtle poise on left arm (drawn back/low near waist)
      if (this.upperArmL && this.forearmL && this.handLBone) {
        const wantUpperL = new THREE.Vector3()
          .addScaledVector(_up, -0.72)
          .addScaledVector(right, -0.35)
          .addScaledVector(fwd, -0.22)
          .normalize();
        aimBoneToward(this.upperArmL, this.forearmL, wantUpperL, w * 0.55);
      }
    }

    // 3. STAFF CHARGE (LMB held — Elden Ring raised sorcery channel / Genshin catalyst gather)
    if (this.wStaffCharge > 0.01 && this.upperArmR && this.forearmR && this.handRBone) {
      const w = this.wStaffCharge;
      const lift = 0.35 + 0.65 * chargeK;
      const tremor = chargeK > 0.65 ? Math.sin(elapsed * 42) * 0.025 * (chargeK - 0.65) : 0;

      if (aiming) {
        // Aimed charge: draw elbow slightly back and lift forearm taut along aim line
        const shoulderPos = this.upperArmR.getWorldPosition(new THREE.Vector3());
        const aimDir = inp.aimPoint.clone().sub(shoulderPos).normalize();
        const wantUpper = aimDir.clone().addScaledVector(right, 0.45 * lift).addScaledVector(_up, 0.25 * lift).normalize();
        aimBoneToward(this.upperArmR, this.forearmR, wantUpper, w * 0.75);
        const wantFore = aimDir.clone().addScaledVector(_up, 0.32 * lift + tremor).normalize();
        aimBoneToward(this.forearmR, this.handRBone, wantFore, w * 0.85);
      } else {
        // Hip charge: raise staff high overhead/forward like Elden Ring sorcery channeling
        const wantUpper = new THREE.Vector3()
          .addScaledVector(_up, 0.55 + 0.35 * lift)
          .addScaledVector(right, 0.45)
          .addScaledVector(fwd, 0.35)
          .normalize();
        aimBoneToward(this.upperArmR, this.forearmR, wantUpper, w * 0.92);
        const wantFore = new THREE.Vector3()
          .addScaledVector(_up, 0.85 + tremor)
          .addScaledVector(fwd, 0.32)
          .addScaledVector(right, 0.1)
          .normalize();
        aimBoneToward(this.forearmR, this.handRBone, wantFore, w * 0.95);
      }

      // Left somatic focus hand raised gently near chest
      if (this.upperArmL && this.forearmL && this.handLBone) {
        const wantUpperL = new THREE.Vector3()
          .addScaledVector(_up, -0.45)
          .addScaledVector(right, -0.42)
          .addScaledVector(fwd, 0.48)
          .normalize();
        aimBoneToward(this.upperArmL, this.forearmL, wantUpperL, w * 0.75);
        const wantForeL = new THREE.Vector3()
          .addScaledVector(fwd, 0.72)
          .addScaledVector(right, 0.48)
          .addScaledVector(_up, 0.25)
          .normalize();
        aimBoneToward(this.forearmL, this.handLBone, wantForeL, w * 0.8);
      }
    }

    // 4. STAFF QUICK THROW (fast, rough, randomized flick toward true reticle — no OverhandThrow!)
    if (this.quickThrow.active && weapon === 'staff' && this.upperArmR && this.forearmR && this.handRBone) {
      const u = THREE.MathUtils.clamp(this.quickThrow.t / this.quickThrow.duration, 0, 1);
      // Fast windup (0..0.28), snappy whip release (0.28..0.62), quick follow-through settle (0.62..1.0)
      const env = u < 0.18 ? u / 0.18 : u > 0.78 ? (1 - u) / 0.22 : 1;
      const swing = u < 0.28 ? -Math.sin((u / 0.28) * Math.PI * 0.5) : Math.sin(((u - 0.28) / 0.72) * Math.PI * 0.85);

      const aim = this.quickThrow.aimDir;
      const wantUpper = new THREE.Vector3();
      const wantFore = new THREE.Vector3();

      if (this.quickThrow.style === 'snap') {
        // High over-shoulder rough flick down toward reticle
        wantUpper
          .copy(aim)
          .addScaledVector(_up, 0.55 - 0.65 * Math.max(0, swing))
          .addScaledVector(right, 0.42 + this.quickThrow.yawJitter)
          .normalize();
        wantFore
          .copy(aim)
          .addScaledVector(_up, 0.65 - 0.95 * Math.max(0, swing) + this.quickThrow.pitchJitter)
          .addScaledVector(right, 0.22 - 0.25 * Math.max(0, swing))
          .normalize();
      } else if (this.quickThrow.style === 'sidearm') {
        // Rough horizontal whip from right side across toward reticle
        wantUpper
          .copy(aim)
          .addScaledVector(right, 0.75 - 0.85 * Math.max(0, swing) + this.quickThrow.yawJitter)
          .addScaledVector(_up, -0.15 + this.quickThrow.pitchJitter)
          .normalize();
        wantFore
          .copy(aim)
          .addScaledVector(right, 0.85 - 1.1 * Math.max(0, swing) + this.quickThrow.yawJitter)
          .addScaledVector(_up, 0.05 + this.quickThrow.pitchJitter)
          .normalize();
      } else {
        // Rising underhand flick upward-outward toward reticle
        wantUpper
          .copy(aim)
          .addScaledVector(_up, -0.45 + 0.75 * Math.max(0, swing))
          .addScaledVector(right, 0.35 + this.quickThrow.yawJitter)
          .normalize();
        wantFore
          .copy(aim)
          .addScaledVector(_up, -0.35 + 0.95 * Math.max(0, swing) + this.quickThrow.pitchJitter)
          .addScaledVector(right, 0.15)
          .normalize();
      }

      aimBoneToward(this.upperArmR, this.forearmR, wantUpper, env * 0.92);
      aimBoneToward(this.forearmR, this.handRBone, wantFore, env * 0.96);

      if (this.spineChest) {
        const twist = (this.quickThrow.style === 'sidearm' ? 0.32 : 0.18) * swing * env;
        applyWorldAxisAngle(this.spineChest, _up, twist);
      }
    }

    // 5. SWORD GUARD STANCE (RMB held — smooth high-mid diagonal guard, replaces popping Sword_Block)
    if (this.wSwordGuard > 0.01 && this.upperArmR && this.forearmR && this.handRBone) {
      const w = this.wSwordGuard;
      if (this.spineChest) applyWorldAxisAngle(this.spineChest, _up, 0.22 * w);

      // Right arm raised forward & slightly across chest
      const wantUpperR = new THREE.Vector3()
        .addScaledVector(fwd, 0.68)
        .addScaledVector(right, 0.32)
        .addScaledVector(_up, -0.32 + sway * 0.025)
        .normalize();
      aimBoneToward(this.upperArmR, this.forearmR, wantUpperR, w * 0.92);

      // Forearm angled up & across torso to hold blade diagonally in front of chest
      const wantForeR = new THREE.Vector3()
        .addScaledVector(fwd, 0.52)
        .addScaledVector(right, -0.58)
        .addScaledVector(_up, 0.56 + sway * 0.03)
        .normalize();
      aimBoneToward(this.forearmR, this.handRBone, wantForeR, w * 0.95);

      // Left arm poised forward-low for balance
      if (this.upperArmL && this.forearmL && this.handLBone) {
        const wantUpperL = new THREE.Vector3()
          .addScaledVector(fwd, 0.42)
          .addScaledVector(right, -0.52)
          .addScaledVector(_up, -0.55)
          .normalize();
        aimBoneToward(this.upperArmL, this.forearmL, wantUpperL, w * 0.78);
        const wantForeL = new THREE.Vector3()
          .addScaledVector(fwd, 0.72)
          .addScaledVector(right, 0.38)
          .addScaledVector(_up, 0.22)
          .normalize();
        aimBoneToward(this.forearmL, this.handLBone, wantForeL, w * 0.8);
      }
    }

    // 6. SWORD CHARGE (LMB held — coiled high-right cleave windup)
    if (this.wSwordCharge > 0.01 && this.upperArmR && this.forearmR && this.handRBone) {
      const w = this.wSwordCharge;
      const k = 0.35 + 0.65 * chargeK;
      if (this.spineMid) applyWorldAxisAngle(this.spineMid, _up, -0.22 * k * w);
      if (this.spineChest) applyWorldAxisAngle(this.spineChest, _up, -0.26 * k * w);

      const wantUpperR = new THREE.Vector3()
        .addScaledVector(right, 0.72)
        .addScaledVector(_up, 0.45 * k)
        .addScaledVector(fwd, -0.35 * k)
        .normalize();
      aimBoneToward(this.upperArmR, this.forearmR, wantUpperR, w * 0.92);

      const wantForeR = new THREE.Vector3()
        .addScaledVector(_up, 0.75)
        .addScaledVector(fwd, -0.45 * k)
        .addScaledVector(right, 0.35)
        .normalize();
      aimBoneToward(this.forearmR, this.handRBone, wantForeR, w * 0.94);
    }

    // 7. FISTS GUARD (RMB held — tight boxing / martial high guard, replaces Idle_Shield_Loop)
    if (this.wFistsGuard > 0.01 && this.upperArmR && this.forearmR && this.handRBone && this.upperArmL && this.forearmL && this.handLBone) {
      const w = this.wFistsGuard;
      if (this.spineChest) applyWorldAxisAngle(this.spineChest, _up, -0.24 * w);

      // Lead left arm forward & up at cheek/chin height
      const wantUpperL = new THREE.Vector3()
        .addScaledVector(fwd, 0.62)
        .addScaledVector(right, -0.32)
        .addScaledVector(_up, -0.52 + sway * 0.025)
        .normalize();
      aimBoneToward(this.upperArmL, this.forearmL, wantUpperL, w * 0.94);
      const wantForeL = new THREE.Vector3()
        .addScaledVector(fwd, 0.62)
        .addScaledVector(right, 0.25)
        .addScaledVector(_up, 0.72 + sway * 0.03)
        .normalize();
      aimBoneToward(this.forearmL, this.handLBone, wantForeL, w * 0.96);

      // Rear right power arm tucked tightly near right cheek/jaw
      const wantUpperR = new THREE.Vector3()
        .addScaledVector(fwd, 0.42)
        .addScaledVector(right, 0.42)
        .addScaledVector(_up, -0.64)
        .normalize();
      aimBoneToward(this.upperArmR, this.forearmR, wantUpperR, w * 0.94);
      const wantForeR = new THREE.Vector3()
        .addScaledVector(fwd, 0.42)
        .addScaledVector(right, -0.3)
        .addScaledVector(_up, 0.84 + sway * 0.025)
        .normalize();
      aimBoneToward(this.forearmR, this.handRBone, wantForeR, w * 0.96);
    }

    // 8. FISTS CHARGE (LMB held — right ki-blast arm coiled back, left arm sighting target)
    if (this.wFistsCharge > 0.01 && this.upperArmR && this.forearmR && this.handRBone && this.upperArmL && this.forearmL && this.handLBone) {
      const w = this.wFistsCharge;
      const k = 0.4 + 0.6 * chargeK;
      if (this.spineChest) applyWorldAxisAngle(this.spineChest, _up, -0.28 * k * w);

      // Right casting arm pulled back near ribs
      const wantUpperR = new THREE.Vector3()
        .addScaledVector(fwd, -0.45 * k)
        .addScaledVector(right, 0.55)
        .addScaledVector(_up, -0.55)
        .normalize();
      aimBoneToward(this.upperArmR, this.forearmR, wantUpperR, w * 0.9);
      const wantForeR = new THREE.Vector3()
        .addScaledVector(fwd, 0.82)
        .addScaledVector(right, -0.15)
        .addScaledVector(_up, 0.15)
        .normalize();
      aimBoneToward(this.forearmR, this.handRBone, wantForeR, w * 0.92);

      // Left arm extended slightly forward toward aim target
      const wantUpperL = new THREE.Vector3()
        .addScaledVector(fwd, 0.88)
        .addScaledVector(right, -0.22)
        .addScaledVector(_up, 0.08)
        .normalize();
      aimBoneToward(this.upperArmL, this.forearmL, wantUpperL, w * 0.82);
      const wantForeL = new THREE.Vector3()
        .addScaledVector(fwd, 0.94)
        .addScaledVector(right, 0.12)
        .addScaledVector(_up, 0.12)
        .normalize();
      aimBoneToward(this.forearmL, this.handLBone, wantForeL, w * 0.85);
    }

    // 9. FINGER CURL — cleanly grip sword/staff in right hand, and close both fists in fists guard/charge
    const curlR = weapon === 'sword' || weapon === 'staff' ? 0.95 : Math.max(this.wFistsGuard, this.wFistsCharge);
    const curlL = weapon === 'fists' ? Math.max(this.wFistsGuard, this.wFistsCharge * 0.5) : 0;
    this.curlFingers(this.fingersR, curlR);
    this.curlFingers(this.fingersL, curlL);
  }

  private curlFingers(bones: THREE.Bone[], amount: number): void {
    if (amount < 0.02 || bones.length === 0) return;
    // In Rigify/UAL finger bones, local +Z curls fingers inward toward the palm.
    const angle = amount * 0.95;
    _q3.setFromAxisAngle(_v1.set(0, 0, 1), angle);
    for (const b of bones) {
      b.quaternion.multiply(_q3);
    }
  }

  /**
   * Align the staff pivot after retargeting so the staff stays cleanly upright in idle/walk,
   * raises vertically on hip-charge, sights forward on RMB aim, and whips cleanly on quick throw.
   * Call AFTER `retargeter.apply()`.
   */
  postRetarget(inp: WeaponPoseInput): void {
    if (inp.weapon !== 'staff') return;
    const rig = this.rigs[inp.char];
    if (!rig) return;

    rig.staffRoot.updateWorldMatrix(true, false);
    const rootWorldQ = rig.staffRoot.getWorldQuaternion(_q1);
    const rootWorldInv = _q2.copy(rootWorldQ).invert();

    const fwd = new THREE.Vector3(Math.sin(inp.playerYaw), 0, Math.cos(inp.playerYaw));
    const right = new THREE.Vector3(-Math.cos(inp.playerYaw), 0, Math.sin(inp.playerYaw));

    // Desired world direction of the staff's +Y axis (shaft -> crystal tip)
    const wantStaffUp = new THREE.Vector3();
    let alignWeight = 0;

    if (this.quickThrow.active) {
      const u = THREE.MathUtils.clamp(this.quickThrow.t / this.quickThrow.duration, 0, 1);
      const flick = u < 0.25 ? -0.5 : Math.sin(((u - 0.25) / 0.75) * Math.PI * 0.85);
      wantStaffUp
        .copy(this.quickThrow.aimDir)
        .addScaledVector(_up, Math.max(0.05, 0.55 - 0.5 * flick))
        .addScaledVector(right, this.quickThrow.yawJitter * 0.6)
        .normalize();
      alignWeight = 0.95;
    } else if (this.wStaffAim > 0.05) {
      // Sight crystal tip toward aimPoint (with subtle elevation so tip stays clear of view)
      rig.staffRoot.getWorldPosition(_v1);
      wantStaffUp.copy(inp.aimPoint).sub(_v1);
      if (wantStaffUp.lengthSq() < 1e-4) wantStaffUp.copy(fwd);
      else wantStaffUp.normalize();
      // Blend slight upright cant when barely aiming -> full forward sight at aimBlend=1
      wantStaffUp.lerp(_up, 0.12 * (1 - inp.aimBlend)).normalize();
      alignWeight = 0.95;
    } else if (this.wStaffCharge > 0.05) {
      // Elden Ring raised channel: vertical + gentle forward tilt
      wantStaffUp.copy(_up).addScaledVector(fwd, 0.16).addScaledVector(right, 0.08).normalize();
      alignWeight = 0.96;
    } else if (inp.grounded && !inp.dashing) {
      // Idle & locomotion: upright with a slight heroic forward-outward cant (Genshin / Elden Ring)
      const moveTilt = inp.speed > 0.35 ? 0.28 : 0.14;
      wantStaffUp
        .copy(_up)
        .addScaledVector(fwd, moveTilt)
        .addScaledVector(right, 0.14)
        .normalize();
      alignWeight = 0.96;
    }

    if (alignWeight > 0.01) {
      // Express desired staff +Y axis in staffRoot local space
      const localWantY = wantStaffUp.clone().applyQuaternion(rootWorldInv).normalize();
      // Build minimal rotation from canonical +Y to localWantY
      const targetLocalQ = new THREE.Quaternion().setFromUnitVectors(_up, localWantY);
      const t = 1 - Math.exp(-18 * inp.dt);
      rig.staffPivot.quaternion.slerp(targetLocalQ, Math.min(1, t * alignWeight));
    } else {
      const t = 1 - Math.exp(-12 * inp.dt);
      rig.staffPivot.quaternion.slerp(_q3.identity(), Math.min(1, t));
    }
    rig.staffPivot.updateMatrixWorld(true);
  }
}
