import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import './play.css';

// Tunables for movement feel.
const SPEED = { crouch: 1.5, walk: 2.0, jog: 4.2, sprint: 7.0 };
const ACCEL = 16; // m/s² gained when pushing off
const BRAKE = 11; // m/s² lost when input is released
const REVERSE_ACCEL = 9; // slower response when reversing direction, so turns carry weight
const AIR_CONTROL = 0.25;
const TURN_RATE = 9; // rad/s the body can rotate toward its heading
const GRAVITY = 22;
const JUMP_SPEED = 7.2;
const DASH_SPEED = 9.5;
const DASH_TIME = 0.55;
const TAP_MS = 180;
const MELEE_REACH = 2.3;

type Weapon = 'fists' | 'sword' | 'staff';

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
view.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xbfd9f2);
scene.fog = new THREE.Fog(0xbfd9f2, 25, 70);
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);

scene.add(new THREE.HemisphereLight(0xdcebff, 0x8a9a6a, 1.6));
const sun = new THREE.DirectionalLight(0xfff0d6, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = sun.shadow.camera.bottom = -14;
sun.shadow.camera.right = sun.shadow.camera.top = 14;
scene.add(sun, sun.target);

// Plain test yard: a gridded floor and a few blocks, only there so speed and momentum are readable.
function gridTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#9fb79a';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#8aa386';
  g.lineWidth = 4;
  g.strokeRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(60, 60);
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(120, 120),
  new THREE.MeshStandardMaterial({ map: gridTexture(), roughness: 0.95 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const blockMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.9 });
const blocks: THREE.Mesh[] = [];
for (const [x, z, w, h] of [[-8, 4, 2, 3], [9, 7, 3, 1.2], [5, -9, 1.5, 4], [-10, -8, 4, 2], [0, 16, 6, 1]] as const) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), blockMat);
  b.position.set(x, h / 2, z);
  b.castShadow = b.receiveShadow = true;
  scene.add(b);
  blocks.push(b);
}

class Animator {
  mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private loco?: THREE.AnimationAction;
  private oneShot?: THREE.AnimationAction;
  private onDone?: () => void;

  constructor(root: THREE.Object3D, clips: THREE.AnimationClip[]) {
    this.mixer = new THREE.AnimationMixer(root);
    for (const c of clips) this.actions.set(c.name, this.mixer.clipAction(c));
    this.mixer.addEventListener('finished', (e) => {
      if (e.action !== this.oneShot) return;
      const done = this.onDone;
      this.endOneShot(0.2);
      done?.();
    });
  }

  get busy(): boolean {
    return !!this.oneShot;
  }

  setLoco(name: string, timeScale = 1, fade = 0.22): void {
    const next = this.actions.get(name)!;
    next.timeScale = timeScale;
    if (next === this.loco) return;
    next.reset().setEffectiveWeight(1).play();
    if (this.oneShot) next.setEffectiveWeight(0);
    else if (this.loco) this.loco.crossFadeTo(next, fade, false);
    const prev = this.loco;
    this.loco = next;
    if (this.oneShot && prev) prev.stop();
  }

  playOnce(name: string, timeScale = 1, fade = 0.1, onDone?: () => void): void {
    const next = this.actions.get(name)!;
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

  endOneShot(fade = 0.2): void {
    if (!this.oneShot) return;
    const o = this.oneShot;
    this.oneShot = undefined;
    this.onDone = undefined;
    if (this.loco) {
      this.loco.reset().setEffectiveWeight(1).play();
      o.crossFadeTo(this.loco, fade, false);
    } else o.fadeOut(fade);
  }
}

const keys = new Set<string>();
let camYaw = Math.PI;
let camPitch = 0.25;
let locked = false;
let weapon: Weapon = 'sword';
let shiftDownAt = 0;
let sprintHeld = false;
let punchAlt = false;

interface Bolt { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; dmg: number }
const bolts: Bolt[] = [];
const boltGeo = new THREE.SphereGeometry(0.16, 16, 12);
const boltMat = new THREE.MeshBasicMaterial({ color: 0x8fd0ff });
const kiBoltMat = new THREE.MeshBasicMaterial({ color: 0xffcf6e });

const tmp = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const screenCenter = new THREE.Vector2(0, 0);
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

// Rotate a bone in world space by a world-space quaternion delta.
function applyWorldDelta(bone: THREE.Bone, worldDelta: THREE.Quaternion): void {
  const parentQuat = new THREE.Quaternion();
  bone.parent!.getWorldQuaternion(parentQuat);
  const boneWorld = new THREE.Quaternion();
  bone.getWorldQuaternion(boneWorld);
  boneWorld.premultiply(worldDelta);
  bone.quaternion.copy(parentQuat.invert().multiply(boneWorld));
  bone.updateMatrixWorld(true);
}

// Analytical 2-bone leg IK that preserves the animated knee bend plane.
function solveTwoBoneIK(thigh: THREE.Bone, shin: THREE.Bone, foot: THREE.Bone, target: THREE.Vector3): void {
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  thigh.getWorldPosition(a);
  shin.getWorldPosition(b);
  foot.getWorldPosition(c);

  const ab = b.clone().sub(a);
  const bc = c.clone().sub(b);
  const len1 = ab.length();
  const len2 = bc.length();
  if (len1 < 1e-4 || len2 < 1e-4) return;

  const axis = ab.clone().cross(bc);
  if (axis.lengthSq() < 1e-6) return;
  axis.normalize();

  const dist = THREE.MathUtils.clamp(a.distanceTo(target), Math.abs(len1 - len2) + 0.02, len1 + len2 - 0.01);
  const cosInner = THREE.MathUtils.clamp((len1 * len1 + len2 * len2 - dist * dist) / (2 * len1 * len2), -1, 1);
  const desBend = Math.PI - Math.acos(cosInner);
  const curBend = ab.angleTo(bc);
  const bendDelta = desBend - curBend;
  if (Math.abs(bendDelta) > 1e-4) {
    applyWorldDelta(shin, new THREE.Quaternion().setFromAxisAngle(axis, bendDelta));
  }

  foot.getWorldPosition(c);
  const curDir = c.sub(a).normalize();
  const wantDir = target.clone().sub(a).normalize();
  const align = new THREE.Quaternion().setFromUnitVectors(curDir, wantDir);
  applyWorldDelta(thigh, align);
}

interface FootLock {
  thigh: THREE.Bone;
  shin: THREE.Bone;
  foot: THREE.Bone;
  groundY: number;
  locked: boolean;
  weight: number;
  lockPos: THREE.Vector3;
}

// Sample a locomotion clip to measure its stance-foot backward speed (m/s).
function measureClipSpeed(root: THREE.Object3D, clip: THREE.AnimationClip, footL: THREE.Bone, footR: THREE.Bone): number {
  const mixer = new THREE.AnimationMixer(root);
  const action = mixer.clipAction(clip);
  action.play();
  const N = 32;
  const dt = clip.duration / N;
  const samplesL: THREE.Vector3[] = [];
  const samplesR: THREE.Vector3[] = [];
  for (let i = 0; i <= N; i++) {
    mixer.setTime((i % N) * dt);
    root.updateMatrixWorld(true);
    samplesL.push(footL.getWorldPosition(new THREE.Vector3()));
    samplesR.push(footR.getWorldPosition(new THREE.Vector3()));
  }
  action.stop();
  mixer.uncacheRoot(root);

  const speeds: number[] = [];
  for (const s of [samplesL, samplesR]) {
    const minY = Math.min(...s.map((p) => p.y));
    for (let i = 1; i < s.length; i++) {
      if (s[i].y <= minY + 0.05 && s[i - 1].y <= minY + 0.05) {
        const backSpeed = (s[i - 1].z - s[i].z) / dt;
        if (backSpeed > 0.2 && backSpeed < 15) speeds.push(backSpeed);
      }
    }
  }
  if (!speeds.length) return 0;
  speeds.sort((x, y) => x - y);
  return speeds[Math.floor(speeds.length / 2)];
}

new GLTFLoader().load('/models/AnimationLibrary_Godot_Standard.gltf', (gltf) => {
  const prep = (o: THREE.Object3D) =>
    o.traverse((n) => {
      const m = n as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.frustumCulled = false;
      }
    });

  // Player
  const body = gltf.scene;
  prep(body);
  const player = new THREE.Group();
  player.add(body);
  scene.add(player);
  const anim = new Animator(body, gltf.animations);
  const vel = new THREE.Vector3();
  let yaw = 0;
  let vy = 0;
  let grounded = true;
  let dashT = 0;
  const dashDir = new THREE.Vector3();
  let attackT = -1; // time since current attack began, -1 when idle
  let attackHitAt = 0;
  let attackDamage = 0;
  let attackReach = MELEE_REACH;
  let attackKind: 'melee' | 'spell' | 'ki' = 'melee';
  let attackBoltSpeed = 30;
  let attackResolved = true;

  // Placeholder weapons so each kit reads; real weapons come from the art work.
  const sword = new THREE.Group();
  const blade = new THREE.Mesh(
    new THREE.BoxGeometry(0.045, 0.95, 0.012),
    new THREE.MeshStandardMaterial({ color: 0xd9dee8, metalness: 0.3, roughness: 0.35 })
  );
  blade.position.y = 0.58;
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.03, 0.04), new THREE.MeshStandardMaterial({ color: 0xb08a3c, metalness: 0.3, roughness: 0.5 }));
  guard.position.y = 0.1;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.2), new THREE.MeshStandardMaterial({ color: 0x3a2a1c }));
  sword.add(blade, guard, grip);
  sword.traverse((n) => ((n as THREE.Mesh).castShadow = true));

  const staff = new THREE.Group();
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.02, 1.45, 10),
    new THREE.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.7 })
  );
  shaft.position.y = 0.55;
  const orb = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.095, 1),
    new THREE.MeshStandardMaterial({ color: 0x9be0ff, emissive: 0x4ca8ff, emissiveIntensity: 1.4, roughness: 0.2 })
  );
  orb.position.y = 1.32;
  const staffTip = new THREE.Object3D();
  staffTip.position.y = 1.36;
  staff.add(shaft, orb, staffTip);
  staff.traverse((n) => ((n as THREE.Mesh).castShadow = true));

  let hand: THREE.Object3D | undefined;
  const bones = new Map<string, THREE.Bone>();
  body.traverse((n) => {
    if ((n as THREE.Bone).isBone) bones.set(n.name, n as THREE.Bone);
    if (/hand\.?R$/i.test(n.name)) hand = n;
  });
  hand?.add(sword);
  hand?.add(staff);
  const spineBones = ['DEF-spine.001', 'DEF-spine.002', 'DEF-spine.003']
    .map((n) => bones.get(n))
    .filter((b): b is THREE.Bone => !!b);
  const upperArmR = bones.get('DEF-upper_arm.R');
  const forearmR = bones.get('DEF-forearm.R');
  const handR = bones.get('DEF-hand.R');

  // Measure actual stance-foot travel speed per locomotion clip so movement matches the feet.
  const clipByName = new Map(gltf.animations.map((c) => [c.name, c]));
  const footL = bones.get('DEF-foot.L');
  const footR = bones.get('DEF-foot.R');
  const clipSpeed = {
    crouch: SPEED.crouch,
    walk: SPEED.walk,
    jog: SPEED.jog,
    sprint: SPEED.sprint,
  };
  if (footL && footR) {
    const mCrouch = clipByName.get('Crouch_Fwd_Loop') ? measureClipSpeed(body, clipByName.get('Crouch_Fwd_Loop')!, footL, footR) : 0;
    const mWalk = clipByName.get('Walk_Loop') ? measureClipSpeed(body, clipByName.get('Walk_Loop')!, footL, footR) : 0;
    const mJog = clipByName.get('Jog_Fwd_Loop') ? measureClipSpeed(body, clipByName.get('Jog_Fwd_Loop')!, footL, footR) : 0;
    const mSprint = clipByName.get('Sprint_Loop') ? measureClipSpeed(body, clipByName.get('Sprint_Loop')!, footL, footR) : 0;
    if (mCrouch > 0.3) clipSpeed.crouch = mCrouch;
    if (mWalk > 0.3) clipSpeed.walk = mWalk;
    if (mJog > 0.5) clipSpeed.jog = Math.max(mJog, clipSpeed.walk * 1.2);
    if (mSprint > 1.0) clipSpeed.sprint = Math.max(mSprint, clipSpeed.jog * 1.25);
  }

  // Foot-locking IK chains (Daniel Holden's contact-lock approach).
  const footLocks: FootLock[] = [];
  body.updateMatrixWorld(true);
  for (const side of ['L', 'R'] as const) {
    const thigh = bones.get(`DEF-thigh.${side}`);
    const shin = bones.get(`DEF-shin.${side}`);
    const foot = bones.get(`DEF-foot.${side}`);
    if (thigh && shin && foot) {
      const p = foot.getWorldPosition(new THREE.Vector3());
      footLocks.push({ thigh, shin, foot, groundY: Math.max(0.05, p.y), locked: false, weight: 0, lockPos: p.clone() });
    }
  }

  // Target dummy
  const dummyBody = cloneSkinned(gltf.scene);
  prep(dummyBody);
  dummyBody.traverse((n) => {
    const m = n as THREE.Mesh;
    if (m.isMesh) {
      const mat = (m.material as THREE.MeshStandardMaterial).clone();
      mat.color.multiplyScalar(0.35).add(new THREE.Color(0x30506a));
      m.material = mat;
    }
  });
  dummyBody.traverse((n) => {
    if (/hand\.?R$/i.test(n.name)) n.remove(...n.children.filter((c) => !(c as THREE.Bone).isBone));
  });
  const dummy = new THREE.Group();
  dummy.add(dummyBody);
  const dummyHit = new THREE.Mesh(
    new THREE.CylinderGeometry(0.45, 0.45, 1.8, 12),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  dummyHit.position.y = 0.9;
  dummy.add(dummyHit);
  dummy.position.set(0, 0, 7);
  dummy.rotation.y = Math.PI;
  scene.add(dummy);
  const dummyAnim = new Animator(dummyBody, gltf.animations);
  dummyAnim.setLoco('Idle_Loop');
  let dummyHp = 100;
  let dummyDown = 0;

  function hitDummy(dmg: number): void {
    if (dummyDown > 0) return;
    dummyHp = Math.max(0, dummyHp - dmg);
    hpFill.style.width = `${dummyHp}%`;
    if (dummyHp <= 0) {
      dummyDown = 4;
      dummyAnim.playOnce('Death01', 1, 0.1);
      if (locked) locked = false;
    } else dummyAnim.playOnce(Math.random() < 0.5 ? 'Hit_Chest' : 'Hit_Head', 1, 0.05);
  }

  const aimTargets: THREE.Object3D[] = [dummyHit, ground, ...blocks];
  const spellAimPoint = new THREE.Vector3();

  function computeAimPoint(): THREE.Vector3 {
    camera.updateMatrixWorld(true);
    raycaster.setFromCamera(screenCenter, camera);
    const hits = raycaster.intersectObjects(aimTargets, false);
    for (const h of hits) {
      if (h.object === dummyHit && dummyDown > 0) continue;
      if (h.distance > 1.5) return h.point.clone();
    }
    return raycaster.ray.origin.clone().addScaledVector(raycaster.ray.direction, 60);
  }

  function startAttack(heavy: boolean): void {
    if (anim.busy || !grounded || dashT > 0) return;
    attackResolved = false;
    attackT = 0;
    attackReach = MELEE_REACH;
    // Attacks aim at the target when locked on (unless over-the-shoulder aiming), otherwise where the camera looks.
    if (locked && !aiming && dummyDown <= 0) {
      yaw = Math.atan2(dummy.position.x - player.position.x, dummy.position.z - player.position.z);
    } else if (!locked || aiming) {
      yaw = camYaw + Math.PI;
    }
    if (weapon === 'staff') {
      attackKind = 'spell';
      attackHitAt = 0.16;
      attackDamage = heavy || aiming ? 28 : 16;
      attackBoltSpeed = heavy || aiming ? 36 : 26;
      spellAimPoint.copy(
        !aiming && locked && dummyDown <= 0
          ? new THREE.Vector3(dummy.position.x, 1.25, dummy.position.z)
          : computeAimPoint()
      );
      anim.playOnce('Spell_Simple_Shoot', heavy || aiming ? 1.15 : 1.45, 0.07, () => (attackT = -1));
    } else if (weapon === 'sword') {
      attackKind = 'melee';
      if (heavy) {
        attackHitAt = 0.52;
        attackDamage = 52;
        attackReach = 2.85;
        vel.set(Math.sin(yaw) * 6.5, 0, Math.cos(yaw) * 6.5);
        anim.playOnce('Sword_Attack', 0.95, 0.08, () => (attackT = -1));
      } else {
        attackHitAt = 0.42;
        attackDamage = 28;
        anim.playOnce('Sword_Attack', 1.55, 0.07, () => (attackT = -1));
      }
    } else {
      if (heavy) {
        attackKind = 'ki';
        attackHitAt = 0.26;
        attackDamage = 26;
        attackBoltSpeed = 20;
        spellAimPoint.copy(
          locked && dummyDown <= 0
            ? new THREE.Vector3(dummy.position.x, 1.25, dummy.position.z)
            : computeAimPoint()
        );
        anim.playOnce('Punch_Cross', 1.15, 0.07, () => (attackT = -1));
      } else {
        attackKind = 'melee';
        punchAlt = !punchAlt;
        attackHitAt = 0.2;
        attackDamage = 14;
        anim.playOnce(punchAlt ? 'Punch_Jab' : 'Punch_Cross', 1.65, 0.06, () => (attackT = -1));
      }
    }
  }

  function startDash(): void {
    if (anim.busy || !grounded || dashT > 0) return;
    const dir = inputDir();
    if (dir.lengthSq() < 0.01) dir.set(Math.sin(yaw), 0, Math.cos(yaw));
    dashDir.copy(dir.normalize());
    dashT = DASH_TIME;
    yaw = Math.atan2(dashDir.x, dashDir.z);
    anim.playOnce('Roll', 1.4583 / DASH_TIME, 0.06);
  }

  function inputDir(): THREE.Vector3 {
    const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    // Camera forward on the ground plane is (-sin(camYaw), -cos(camYaw)).
    const fx = -Math.sin(camYaw);
    const fz = -Math.cos(camYaw);
    const v = new THREE.Vector3(fx * f - fz * r, 0, fz * f + fx * r);
    return v.lengthSq() > 1 ? v.normalize() : v;
  }

  let active = false;
  let aiming = false;
  let firedWhileAiming = false;
  let aimBlend = 0;
  let landDip = 0;
  let warpYaw = 0;
  let pointerLockBlocked = false;
  let lastMouseX: number | null = null;
  let lastMouseY: number | null = null;

  document.addEventListener('pointerlockerror', () => {
    pointerLockBlocked = true;
  });
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === renderer.domElement) pointerLockBlocked = false;
  });

  function tryPointerLock(): void {
    try {
      Promise.resolve(renderer.domElement.requestPointerLock?.()).catch(() => {
        pointerLockBlocked = true;
      });
    } catch {
      pointerLockBlocked = true;
    }
  }

  addEventListener('keydown', (e) => {
    if (active && ['Space', 'KeyS', 'KeyD', 'KeyA'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') shiftDownAt = performance.now();
    if (e.code === 'Space' && grounded && !anim.busy) {
      vy = JUMP_SPEED;
      grounded = false;
    }
    if (e.code === 'KeyQ') locked = !locked && dummyDown <= 0;
    if (e.code === 'Digit1') {
      weapon = 'fists';
      aiming = false;
    }
    if (e.code === 'Digit2') {
      weapon = 'sword';
      aiming = false;
    }
    if (e.code === 'Digit3') weapon = 'staff';
    if (e.code === 'KeyF') {
      if (document.fullscreenElement) void document.exitFullscreen();
      else
        void document.documentElement.requestFullscreen().then(() => {
          tryPointerLock();
        });
    }
  });
  addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && performance.now() - shiftDownAt < TAP_MS) startDash();
  });
  addEventListener('blur', () => {
    keys.clear();
    aiming = false;
    lastMouseX = lastMouseY = null;
  });
  document.documentElement.addEventListener('mouseleave', () => {
    lastMouseX = lastMouseY = null;
  });
  addEventListener('mousemove', (e) => {
    if (!active || (locked && !aiming)) {
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      return;
    }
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
    const sens = aiming ? 0.002 : 0.003;
    camYaw -= dx * sens;
    camPitch = THREE.MathUtils.clamp(camPitch + dy * (sens * 0.85), -0.55, 1.15);
  });
  renderer.domElement.addEventListener('mousedown', (e) => {
    if (!active) {
      active = true;
      startEl.classList.add('hidden');
    }
    if (document.pointerLockElement !== renderer.domElement) tryPointerLock();
    if (e.button === 2) {
      if (weapon === 'staff') {
        aiming = true;
        firedWhileAiming = false;
      } else {
        startAttack(true);
      }
    } else if (e.button === 0) {
      if (aiming) {
        firedWhileAiming = true;
        startAttack(true);
      } else startAttack(false);
    }
  });
  addEventListener('mouseup', (e) => {
    if (e.button === 2 && aiming) {
      if (!firedWhileAiming) startAttack(true);
      aiming = false;
    }
  });
  addEventListener('contextmenu', (e) => e.preventDefault());
  document.getElementById('go')!.onclick = () => {
    active = true;
    startEl.classList.add('hidden');
    tryPointerLock();
  };

  const camPos = new THREE.Vector3(0, 2, -5);
  const camLook = new THREE.Vector3(0, 1.3, 0);
  camera.position.copy(camPos);
  const clock = new THREE.Clock();

  function step(dt: number): void {
    const crouch = keys.has('KeyC') && grounded;
    sprintHeld = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && performance.now() - shiftDownAt >= TAP_MS && !crouch && !aiming;
    const dir = inputDir();
    const moving = dir.lengthSq() > 0.01;
    const toDummy = tmp.subVectors(dummy.position, player.position).setY(0);
    const dist = toDummy.length();
    const targetYaw = Math.atan2(toDummy.x, toDummy.z);
    if (locked && dist > 30) locked = false;

    // Horizontal velocity eases toward the wanted velocity instead of snapping to it.
    const attacking = attackT >= 0;
    if (dashT > 0) {
      dashT -= dt;
      const k = Math.max(0.25, dashT / DASH_TIME);
      vel.copy(dashDir).multiplyScalar(DASH_SPEED * k);
      if (dashT <= 0) anim.endOneShot(0.15);
    } else {
      const top = attacking
        ? 0
        : crouch
          ? SPEED.crouch
          : aiming
            ? SPEED.walk
            : sprintHeld
              ? SPEED.sprint
              : locked
                ? SPEED.jog * 0.8
                : SPEED.jog;
      const want = dir.clone().multiplyScalar(top);
      const reversing = moving && vel.lengthSq() > 1 && want.dot(vel) < 0;
      let rate = !moving || attacking ? BRAKE : reversing ? REVERSE_ACCEL : ACCEL;
      if (!grounded) rate *= AIR_CONTROL;
      const dv = want.sub(vel);
      const maxStep = rate * dt;
      if (dv.length() > maxStep) dv.setLength(maxStep);
      vel.add(dv);
    }
    player.position.addScaledVector(vel, dt);
    // Keep bodies from overlapping.
    const sepX = player.position.x - dummy.position.x;
    const sepZ = player.position.z - dummy.position.z;
    const sep = Math.hypot(sepX, sepZ);
    if (sep < 0.8 && sep > 1e-4 && dummyDown <= 0) {
      player.position.x = dummy.position.x + (sepX / sep) * 0.8;
      player.position.z = dummy.position.z + (sepZ / sep) * 0.8;
    }

    // Vertical: moving landings keep running with a hip-compression dip so feet never skate.
    if (!grounded) {
      vy -= GRAVITY * dt;
      player.position.y += vy * dt;
      if (player.position.y <= 0) {
        const impact = Math.abs(vy);
        player.position.y = 0;
        vy = 0;
        grounded = true;
        if (vel.length() < 1.0) {
          vel.multiplyScalar(0.25);
          anim.playOnce('Jump_Land', 2.2, 0.08);
        } else {
          landDip = Math.min(0.18, impact * 0.018);
        }
      }
    }
    landDip = THREE.MathUtils.damp(landDip, 0, 14, dt);
    body.position.y = -landDip;

    // Facing: camera forward when aiming, target when locked on, otherwise along travel.
    const speed = vel.length();
    let wantYaw = yaw;
    if (dashT > 0) wantYaw = Math.atan2(dashDir.x, dashDir.z);
    else if (aiming) wantYaw = camYaw + Math.PI;
    else if (locked && (attacking || !sprintHeld)) wantYaw = targetYaw;
    else if (attacking) wantYaw = yaw;
    else if (speed > 0.3) wantYaw = Math.atan2(vel.x, vel.z);
    const d = angleDelta(yaw, wantYaw);
    yaw += THREE.MathUtils.clamp(d, -TURN_RATE * dt, TURN_RATE * dt);
    // Orientation warping: when aiming or locked on, turn hips/legs toward travel direction
    // (and play locomotion in reverse when backing up) while counter-twisting the spine so
    // the upper body stays locked onto the reticle or target.
    const wantWarp = (aiming || (locked && !sprintHeld)) && grounded && dashT <= 0 && !attacking && speed > 0.25;
    let locoDir = 1;
    let targetWarp = 0;
    if (wantWarp) {
      const travelYaw = Math.atan2(vel.x, vel.z);
      const moveAngle = angleDelta(yaw, travelYaw);
      if (Math.abs(moveAngle) > Math.PI * 0.6) {
        locoDir = -1;
        targetWarp = THREE.MathUtils.clamp(angleDelta(yaw, travelYaw + Math.PI), -1.15, 1.15);
      } else {
        targetWarp = THREE.MathUtils.clamp(moveAngle, -1.15, 1.15);
      }
    }
    warpYaw = THREE.MathUtils.damp(warpYaw, targetWarp, 12, dt);
    player.rotation.y = yaw + warpYaw;
    // Lean into turns and acceleration a little.
    body.rotation.z = THREE.MathUtils.damp(
      body.rotation.z,
      grounded && !aiming ? THREE.MathUtils.clamp(-d * 0.35, -0.25, 0.25) * Math.min(1, speed / 4) : 0,
      8,
      dt
    );

    // Locomotion animation scaled against each clip's measured stance-foot speed.
    const walkCut = (SPEED.walk + SPEED.jog) * 0.5;
    const jogCut = (SPEED.jog + SPEED.sprint) * 0.5;
    if (!grounded) anim.setLoco('Jump_Loop', 1, 0.12);
    else if (crouch) anim.setLoco(speed > 0.25 ? 'Crouch_Fwd_Loop' : 'Crouch_Idle_Loop', speed > 0.25 ? locoDir * THREE.MathUtils.clamp(speed / clipSpeed.crouch, 0.6, 1.4) : 1);
    else if (speed < 0.25) anim.setLoco(aiming ? 'Spell_Simple_Idle_Loop' : weapon === 'sword' ? 'Sword_Idle' : 'Idle_Loop');
    else if (speed < walkCut) anim.setLoco('Walk_Loop', locoDir * THREE.MathUtils.clamp(speed / clipSpeed.walk, 0.55, 1.4));
    else if (speed < jogCut) anim.setLoco('Jog_Fwd_Loop', locoDir * THREE.MathUtils.clamp(speed / clipSpeed.jog, 0.7, 1.3));
    else anim.setLoco('Sprint_Loop', THREE.MathUtils.clamp(speed / clipSpeed.sprint, 0.75, 1.25));

    // Attack resolution
    sword.visible = weapon === 'sword';
    staff.visible = weapon === 'staff';
    if (attackT >= 0) {
      attackT += dt;
      if (!attackResolved && attackT >= attackHitAt) {
        attackResolved = true;
        if (attackKind === 'spell' || attackKind === 'ki') {
          const isKi = attackKind === 'ki';
          const m = new THREE.Mesh(boltGeo, isKi ? kiBoltMat : boltMat);
          const spawn =
            !isKi && weapon === 'staff'
              ? staffTip.getWorldPosition(new THREE.Vector3())
              : hand
                ? hand.getWorldPosition(new THREE.Vector3())
                : player.position.clone().setY(player.position.y + 1.35);
          if (spawn.y < player.position.y + 0.9) spawn.y = player.position.y + 1.25;
          const shotDir = spellAimPoint.clone().sub(spawn).normalize();
          m.position.copy(spawn);
          const light = new THREE.PointLight(isKi ? 0xffcf6e : 0x8fd0ff, 6, 6);
          m.add(light);
          scene.add(m);
          bolts.push({ mesh: m, vel: shotDir.multiplyScalar(attackBoltSpeed), life: isKi ? 0.9 : 2.2, dmg: attackDamage });
        } else if (dist < attackReach && Math.abs(angleDelta(yaw, targetYaw)) < 0.95) hitDummy(attackDamage);
      }
    }
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      b.mesh.position.addScaledVector(b.vel, dt);
      b.life -= dt;
      const p = b.mesh.position;
      const hitDummyNow =
        dummyDown <= 0 &&
        p.y >= 0 &&
        p.y <= 1.85 &&
        Math.hypot(p.x - dummy.position.x, p.z - dummy.position.z) < 0.55;
      const hitGround = p.y <= 0.12;
      if (hitDummyNow) hitDummy(b.dmg);
      if (hitDummyNow || hitGround || b.life <= 0) {
        scene.remove(b.mesh);
        bolts.splice(i, 1);
      }
    }

    // Dummy respawn
    if (dummyDown > 0) {
      dummyDown -= dt;
      if (dummyDown <= 0) {
        dummyHp = 100;
        hpFill.style.width = '100%';
        dummyAnim.endOneShot(0.3);
      }
    }

    // Camera: free orbit, lock-on framing, or over-the-shoulder spell aiming.
    aimBlend = THREE.MathUtils.damp(aimBlend, aiming ? 1 : 0, 12, dt);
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
      Math.max(0.3, pivot.y + Math.sin(camPitch) * camDist),
      pivot.z + Math.cos(camYaw) * Math.cos(camPitch) * camDist
    );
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

    sun.position.copy(player.position).add(new THREE.Vector3(6, 12, 4));
    sun.target.position.copy(player.position);

    // Reticles and status line
    aimReticle.style.display = aimBlend > 0.25 ? 'block' : 'none';
    if (locked && !aiming) {
      const p = new THREE.Vector3(dummy.position.x, 1.3, dummy.position.z).project(camera);
      reticle.style.display = 'block';
      reticle.style.left = `${(p.x * 0.5 + 0.5) * innerWidth}px`;
      reticle.style.top = `${(-p.y * 0.5 + 0.5) * innerHeight}px`;
    } else reticle.style.display = 'none';
    const camWord = aiming ? 'Aiming' : locked ? 'Locked on' : 'Free camera';
    const moveWord = !grounded ? 'Jumping' : dashT > 0 ? 'Dashing' : attacking ? 'Attacking' : crouch ? 'Crouching' : speed < 0.25 ? 'Standing' : sprintHeld ? 'Sprinting' : 'Running';
    const plNote = pointerLockBlocked && document.pointerLockElement !== renderer.domElement ? ' · Open in new tab for cursor lock' : '';
    const weaponLabel = weapon === 'sword' ? 'Sword' : weapon === 'staff' ? 'Staff' : 'Fists';
    statusEl.textContent = `${camWord} · ${weaponLabel} · ${moveWord} · ${speed.toFixed(1)} m/s${plNote}`;

    anim.mixer.update(dt);
    dummyAnim.mixer.update(dt);

    // Counter-rotate the spine so upper body stays aimed while hips/legs stride along travel.
    if (Math.abs(warpYaw) > 1e-3 && spineBones.length) {
      player.updateMatrixWorld(true);
      const weights = [0.4, 0.35, 0.25];
      const worldUp = new THREE.Vector3(0, 1, 0);
      for (let i = 0; i < spineBones.length; i++) {
        const q = new THREE.Quaternion().setFromAxisAngle(worldUp, -warpYaw * (weights[i] ?? 0.25));
        applyWorldDelta(spineBones[i], q);
      }
    }

    // Raise right (reticle-side) arm with staff toward the aim target while aiming.
    if (aimBlend > 0.02 && weapon === 'staff' && upperArmR && forearmR && handR && dashT <= 0) {
      player.updateMatrixWorld(true);
      const shoulderPos = upperArmR.getWorldPosition(new THREE.Vector3());
      const curArmDir = handR.getWorldPosition(new THREE.Vector3()).sub(shoulderPos).normalize();
      const aimDir = computeAimPoint().sub(shoulderPos).normalize();
      if (curArmDir.lengthSq() > 1e-4 && aimDir.lengthSq() > 1e-4) {
        const fullDelta = new THREE.Quaternion().setFromUnitVectors(curArmDir, aimDir);
        const partial = new THREE.Quaternion().slerp(fullDelta, aimBlend * 0.85);
        applyWorldDelta(upperArmR, partial);
      }
    }

    // 2-bone analytical leg IK foot locking during ground contact to prevent sliding.
    if (footLocks.length) {
      player.updateMatrixWorld(true);
      const allowLock = grounded && dashT <= 0;
      for (const fl of footLocks) {
        const animPos = fl.foot.getWorldPosition(new THREE.Vector3());
        const inContact = allowLock && animPos.y <= fl.groundY + 0.055;
        if (inContact && !fl.locked) {
          fl.locked = true;
          fl.lockPos.set(animPos.x, fl.groundY, animPos.z);
        } else if (!inContact || animPos.distanceTo(fl.lockPos) > 0.35) {
          fl.locked = false;
        }
        fl.weight = THREE.MathUtils.damp(fl.weight, fl.locked ? 1 : 0, 22, dt);
        if (fl.weight > 0.01) {
          const target = animPos.lerp(fl.lockPos, fl.weight);
          solveTwoBoneIK(fl.thigh, fl.shin, fl.foot, target);
        }
      }
    }
  }

  renderer.setAnimationLoop(() => {
    // Fixed sub-steps so game speed stays real-time at low frame rates.
    let left = Math.min(clock.getDelta(), 0.5);
    while (left > 1e-5) {
      const h = Math.min(left, 1 / 60);
      step(h);
      left -= h;
    }
    renderer.render(scene, camera);
  });
});

function resize(): void {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();
