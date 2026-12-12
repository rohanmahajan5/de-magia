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

type Weapon = 'fists' | 'sword';

const view = document.getElementById('view')!;
const statusEl = document.getElementById('status')!;
const reticle = document.getElementById('reticle')!;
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
for (const [x, z, w, h] of [[-8, 4, 2, 3], [9, 7, 3, 1.2], [5, -9, 1.5, 4], [-10, -8, 4, 2], [0, 16, 6, 1]] as const) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), blockMat);
  b.position.set(x, h / 2, z);
  b.castShadow = b.receiveShadow = true;
  scene.add(b);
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

interface Bolt { mesh: THREE.Mesh; vel: THREE.Vector3; life: number }
const bolts: Bolt[] = [];
const boltGeo = new THREE.SphereGeometry(0.16, 16, 12);
const boltMat = new THREE.MeshBasicMaterial({ color: 0x8fd0ff });

const tmp = new THREE.Vector3();
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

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
  let attackIsSpell = false;
  let attackResolved = true;

  // Placeholder blade so the sword swing reads; real weapons come from the art work.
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
  let hand: THREE.Object3D | undefined;
  body.traverse((n) => {
    if (/hand\.?R$/i.test(n.name)) hand = n;
  });
  hand?.add(sword);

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

  function startAttack(spell: boolean): void {
    if (anim.busy || !grounded || dashT > 0) return;
    attackIsSpell = spell;
    attackResolved = false;
    attackT = 0;
    if (spell) {
      attackHitAt = 0.18;
      anim.playOnce('Spell_Simple_Shoot', 1, 0.08, () => (attackT = -1));
    } else if (weapon === 'sword') {
      attackHitAt = 0.45;
      attackDamage = 34;
      anim.playOnce('Sword_Attack', 1.5, 0.08, () => (attackT = -1));
    } else {
      punchAlt = !punchAlt;
      attackHitAt = 0.22;
      attackDamage = 14;
      anim.playOnce(punchAlt ? 'Punch_Jab' : 'Punch_Cross', 1.6, 0.06, () => (attackT = -1));
    }
    // Attacks aim at the target when locked on, otherwise where the camera looks.
    if (!locked) yaw = camYaw + Math.PI;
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
  let lastMouseX: number | null = null;
  let lastMouseY: number | null = null;

  function tryPointerLock(): void {
    try {
      Promise.resolve(renderer.domElement.requestPointerLock?.()).catch(() => {});
    } catch {
      // Preview iframes may disallow pointer lock; mouse fallback handles look and clicks.
    }
  }

  addEventListener('keydown', (e) => {
    if (active && ['Space', 'Tab', 'KeyS', 'KeyD', 'KeyA'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') shiftDownAt = performance.now();
    if (e.code === 'Space' && grounded && !anim.busy) {
      vy = JUMP_SPEED;
      grounded = false;
    }
    if (e.code === 'KeyQ') locked = !locked && dummyDown <= 0;
    if (e.code === 'Digit1') weapon = 'fists';
    if (e.code === 'Digit2') weapon = 'sword';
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
    lastMouseX = lastMouseY = null;
  });
  document.documentElement.addEventListener('mouseleave', () => {
    lastMouseX = lastMouseY = null;
  });
  addEventListener('mousemove', (e) => {
    if (!active || locked) {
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
    camYaw -= dx * 0.003;
    camPitch = THREE.MathUtils.clamp(camPitch + dy * 0.0025, -0.5, 1.2);
  });
  renderer.domElement.addEventListener('mousedown', (e) => {
    if (!active) {
      active = true;
      startEl.classList.add('hidden');
    }
    if (document.pointerLockElement !== renderer.domElement) tryPointerLock();
    if (e.button === 0) startAttack(false);
    if (e.button === 2) startAttack(true);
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
    sprintHeld = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && performance.now() - shiftDownAt >= TAP_MS && !crouch;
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
      const top = attacking ? 0 : crouch ? SPEED.crouch : sprintHeld ? SPEED.sprint : locked ? SPEED.jog * 0.8 : SPEED.jog;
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

    // Vertical
    if (!grounded) {
      vy -= GRAVITY * dt;
      player.position.y += vy * dt;
      if (player.position.y <= 0) {
        player.position.y = 0;
        vy = 0;
        grounded = true;
        anim.playOnce('Jump_Land', 2.2, 0.08);
      }
    }

    // Facing: toward the target when locked on (unless sprinting or dashing), otherwise along travel.
    const speed = vel.length();
    let wantYaw = yaw;
    if (dashT > 0) wantYaw = Math.atan2(dashDir.x, dashDir.z);
    else if (locked && (attacking || !sprintHeld)) wantYaw = targetYaw;
    else if (attacking) wantYaw = yaw;
    else if (speed > 0.3) wantYaw = Math.atan2(vel.x, vel.z);
    const d = angleDelta(yaw, wantYaw);
    yaw += THREE.MathUtils.clamp(d, -TURN_RATE * dt, TURN_RATE * dt);
    player.rotation.y = yaw;
    // Lean into turns and acceleration a little.
    body.rotation.z = THREE.MathUtils.damp(body.rotation.z, grounded ? THREE.MathUtils.clamp(-d * 0.35, -0.25, 0.25) * Math.min(1, speed / 4) : 0, 8, dt);

    // Locomotion animation follows actual speed so feet match momentum.
    if (!grounded) anim.setLoco('Jump_Loop', 1, 0.12);
    else if (crouch) anim.setLoco(speed > 0.3 ? 'Crouch_Fwd_Loop' : 'Crouch_Idle_Loop', speed > 0.3 ? speed / SPEED.crouch : 1);
    else if (speed < 0.25) anim.setLoco(weapon === 'sword' ? 'Sword_Idle' : 'Idle_Loop');
    else if (speed < 2.6) anim.setLoco('Walk_Loop', THREE.MathUtils.clamp(speed / 1.6, 0.6, 1.6));
    else if (speed < 5.4) anim.setLoco('Jog_Fwd_Loop', THREE.MathUtils.clamp(speed / SPEED.jog, 0.7, 1.25));
    else anim.setLoco('Sprint_Loop', THREE.MathUtils.clamp(speed / SPEED.sprint, 0.8, 1.2));

    // Attack resolution
    sword.visible = weapon === 'sword';
    if (attackT >= 0) {
      attackT += dt;
      if (!attackResolved && attackT >= attackHitAt) {
        attackResolved = true;
        if (attackIsSpell) {
          const m = new THREE.Mesh(boltGeo, boltMat);
          const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
          m.position.copy(player.position).addScaledVector(fwd, 0.7).setY(1.35);
          const light = new THREE.PointLight(0x8fd0ff, 6, 6);
          m.add(light);
          scene.add(m);
          bolts.push({ mesh: m, vel: fwd.multiplyScalar(26), life: 2 });
        } else if (dist < MELEE_REACH && Math.abs(angleDelta(yaw, targetYaw)) < 0.9) hitDummy(attackDamage);
      }
    }
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      b.mesh.position.addScaledVector(b.vel, dt);
      b.life -= dt;
      const hit = dummyDown <= 0 && Math.hypot(b.mesh.position.x - dummy.position.x, b.mesh.position.z - dummy.position.z) < 0.6;
      if (hit) hitDummy(18);
      if (hit || b.life <= 0) {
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

    // Camera: free orbit, or behind the player looking past them at the target when locked on.
    if (locked) {
      camYaw += angleDelta(camYaw, targetYaw + Math.PI) * Math.min(1, 6 * dt);
      camPitch = THREE.MathUtils.damp(camPitch, 0.28, 5, dt);
    }
    const camDist = locked ? 4.6 : 4.2;
    const pivot = tmp.copy(player.position).setY(player.position.y + 1.45);
    const want = new THREE.Vector3(
      pivot.x + Math.sin(camYaw) * Math.cos(camPitch) * camDist,
      Math.max(0.3, pivot.y + Math.sin(camPitch) * camDist),
      pivot.z + Math.cos(camYaw) * Math.cos(camPitch) * camDist
    );
    camPos.x = THREE.MathUtils.damp(camPos.x, want.x, 14, dt);
    camPos.y = THREE.MathUtils.damp(camPos.y, want.y, 14, dt);
    camPos.z = THREE.MathUtils.damp(camPos.z, want.z, 14, dt);
    camLook.x = THREE.MathUtils.damp(camLook.x, pivot.x, 18, dt);
    camLook.y = THREE.MathUtils.damp(camLook.y, pivot.y, 18, dt);
    camLook.z = THREE.MathUtils.damp(camLook.z, pivot.z, 18, dt);
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    camera.fov = THREE.MathUtils.damp(camera.fov, sprintHeld && speed > 5 ? 62 : 55, 4, dt);
    camera.updateProjectionMatrix();

    sun.position.copy(player.position).add(new THREE.Vector3(6, 12, 4));
    sun.target.position.copy(player.position);

    // Lock-on marker and status line
    if (locked) {
      const p = new THREE.Vector3(dummy.position.x, 1.3, dummy.position.z).project(camera);
      reticle.style.display = 'block';
      reticle.style.left = `${(p.x * 0.5 + 0.5) * innerWidth}px`;
      reticle.style.top = `${(-p.y * 0.5 + 0.5) * innerHeight}px`;
    } else reticle.style.display = 'none';
    const moveWord = !grounded ? 'Jumping' : dashT > 0 ? 'Dashing' : attacking ? 'Attacking' : crouch ? 'Crouching' : speed < 0.25 ? 'Standing' : sprintHeld ? 'Sprinting' : 'Running';
    statusEl.textContent = `${locked ? 'Locked on' : 'Free camera'} · ${weapon === 'sword' ? 'Sword' : 'Fists'} · ${moveWord} · ${speed.toFixed(1)} m/s`;

    anim.mixer.update(dt);
    dummyAnim.mixer.update(dt);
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
