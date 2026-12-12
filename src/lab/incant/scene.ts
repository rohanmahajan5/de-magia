import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { PostPipeline } from '../vfx/core/post';
import { Stage } from '../vfx/core/stage';
import { FxRunner } from '../world/fx';
import type { IncantResult } from './methods';
import { TRADITION_CONFIGS, type TraditionId } from './traditions';

export const CAST_TIME_SCALE = 0.25;

export interface Floater {
  el: HTMLElement;
  pos: THREE.Vector3;
  age: number;
}

export class IncantScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
  readonly post: PostPipeline;
  readonly stage: Stage;

  private fx: FxRunner | null = null;
  private casterRoot = new THREE.Group();
  private casterMixer: THREE.AnimationMixer | null = null;
  private casterClips = new Map<string, THREE.AnimationAction>();

  private dummyRoot = new THREE.Group();
  private dummyMixer: THREE.AnimationMixer | null = null;
  private dummyClips = new Map<string, THREE.AnimationAction>();
  private dummyMats: THREE.MeshStandardMaterial[] = [];

  private orbitGroup = new THREE.Group();
  private orbitOrb: THREE.Mesh;
  private orbitRing: THREE.Mesh;
  private threatArc: THREE.Mesh;

  readonly casterPos = new THREE.Vector3(0, 0, -3.2);
  readonly dummyPos = new THREE.Vector3(0, 0, 3.4);

  dummyHp = 600;
  dummyMaxHp = 600;
  dummyDown = 0;
  dummyFlash = 0;

  /** Current smoothed world time scale (1.0 normal, 0.25 while casting). */
  timeScale = 1.0;
  targetTimeScale = 1.0;
  simTime = 0;
  realTime = 0;

  /** Dummy periodic attack/pulse cycle in sim-time so slow-mo is unmistakable. */
  threatPhase = 0;
  readonly threatPeriod = 4.2;

  private floaters: Floater[] = [];
  private floaterRoot: HTMLElement;
  private pending: { atSim: number; run: () => void }[] = [];
  private tmp = new THREE.Vector3();

  constructor(container: HTMLElement, floaterRoot: HTMLElement) {
    this.floaterRoot = floaterRoot;

    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.post = new PostPipeline(this.renderer, this.scene, this.camera);
    this.stage = new Stage(this.post);
    this.stage.set('day');
    this.scene.add(this.stage.group);

    this.casterRoot.position.copy(this.casterPos);
    this.dummyRoot.position.copy(this.dummyPos);
    this.dummyRoot.rotation.y = Math.PI;
    this.scene.add(this.casterRoot, this.dummyRoot);

    // Orbiting tempo orb & ring around the dummy: visibly slows to 0.25x while casting!
    this.orbitGroup.position.copy(this.dummyPos);
    this.orbitRing = new THREE.Mesh(
      new THREE.RingGeometry(1.38, 1.48, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#72c4ff', transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
    );
    this.orbitRing.position.y = 0.06;

    this.orbitOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 16, 12),
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        emissive: '#72c4ff',
        emissiveIntensity: 2.2,
        roughness: 0.2,
      }),
    );
    this.orbitOrb.position.set(1.43, 1.3, 0);

    this.threatArc = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.15, 36).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#ff6e4a', transparent: true, opacity: 0.25, side: THREE.DoubleSide }),
    );
    this.threatArc.position.y = 0.05;

    this.orbitGroup.add(this.orbitRing, this.orbitOrb, this.threatArc);
    this.scene.add(this.orbitGroup);

    this.camera.position.set(3.2, 3.1, -8.4);
    this.camera.lookAt(0, 1.4, 1.8);
    this.resize();
  }

  async load(): Promise<void> {
    const base = import.meta.env.BASE_URL;
    const loader = new GLTFLoader();
    const [mannequin, runner] = await Promise.all([
      loader.loadAsync(base + 'models/AnimationLibrary_Godot_Standard.gltf'),
      FxRunner.create(this.scene, this.camera),
    ]);
    this.fx = runner;

    // Dummy actor
    const dummyModel = cloneSkinned(mannequin.scene);
    dummyModel.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.frustumCulled = false;
        const mat = new THREE.MeshStandardMaterial({ color: '#ebe4d6', roughness: 0.65, metalness: 0.08 });
        m.material = mat;
        this.dummyMats.push(mat);
      }
    });
    this.dummyRoot.add(dummyModel);
    this.dummyMixer = new THREE.AnimationMixer(dummyModel);
    for (const name of ['Idle_Loop', 'Hit_Chest', 'Death01', 'Punch_Cross']) {
      const clip = mannequin.animations.find((c) => c.name === name);
      if (clip) this.dummyClips.set(name, this.dummyMixer.clipAction(clip));
    }
    this.dummyClips.get('Idle_Loop')?.play();
    const death = this.dummyClips.get('Death01');
    if (death) death.clampWhenFinished = true;

    // Caster actor (positioned in foreground left-of-center)
    const casterModel = cloneSkinned(mannequin.scene);
    casterModel.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.frustumCulled = false;
        m.material = new THREE.MeshStandardMaterial({ color: '#2b3446', roughness: 0.55, metalness: 0.15 });
      }
    });
    this.casterRoot.add(casterModel);
    this.casterMixer = new THREE.AnimationMixer(casterModel);
    for (const name of ['Idle_Loop', 'Spell_Simple_Idle_Loop', 'Spell_Simple_Shoot']) {
      const clip = mannequin.animations.find((c) => c.name === name);
      if (clip) this.casterClips.set(name, this.casterMixer.clipAction(clip));
    }
    this.casterClips.get('Idle_Loop')?.play();
  }

  setTraditionVisuals(tradition: TraditionId): void {
    const cfg = TRADITION_CONFIGS[tradition];
    (this.orbitRing.material as THREE.MeshBasicMaterial).color.set(cfg.primary);
    (this.orbitOrb.material as THREE.MeshStandardMaterial).emissive.set(cfg.primary);
  }

  setCasting(active: boolean): void {
    this.targetTimeScale = active ? CAST_TIME_SCALE : 1.0;
    if (active) {
      const hold = this.casterClips.get('Spell_Simple_Idle_Loop');
      if (hold) {
        hold.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(0.12).play();
        this.casterClips.get('Idle_Loop')?.fadeOut(0.12);
      }
    } else {
      const idle = this.casterClips.get('Idle_Loop');
      if (idle) {
        idle.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(0.18).play();
        this.casterClips.get('Spell_Simple_Idle_Loop')?.fadeOut(0.18);
      }
    }
  }

  /** Trigger cast release VFX, dummy reaction, and damage floater. Returns dealt damage. */
  triggerCastResult(res: IncantResult): number {
    const cfg = TRADITION_CONFIGS[res.tradition];
    this.setCasting(false);

    if (!res.success) {
      this.spawnFloater(`FIZZLE (${res.accuracy}%)`, '#ff7a7a', this.casterPos.clone().setY(2.1));
      return 0;
    }

    const shoot = this.casterClips.get('Spell_Simple_Shoot');
    if (shoot) {
      shoot.reset().setLoop(THREE.LoopOnce, 1);
      shoot.clampWhenFinished = false;
      shoot.fadeIn(0.06).play();
    }

    const power = Math.max(0.25, res.accuracy / 100);
    const dmg = Math.round(cfg.baseDamage * (0.45 + 0.85 * power));
    const dist = this.casterPos.distanceTo(this.dummyPos);
    const flight = 0.24;

    if (this.fx) {
      this.fx.style = cfg.fxStyle;
      // Sigil at caster feet
      if (this.fx.has(cfg.fxSigil)) {
        this.fx.play(cfg.fxSigil, {
          life: 1.4,
          pool: 2,
          place: (h) => {
            h.position.set(this.casterPos.x, 0.08, this.casterPos.z);
          },
          params: { scale: 1.15, color: cfg.fxPalette[0], accent: cfg.fxPalette[1] },
        });
      }
      // Primary or enhanced spell projectile/beam
      const fxId = res.accuracy >= 85 && this.fx.has(cfg.fxEnhanced) ? cfg.fxEnhanced : cfg.fxPrimary;
      if (this.fx.has(fxId)) {
        this.fx.play(fxId, {
          life: 1.6 + power * 0.8,
          pool: 2,
          place: (h) => {
            h.position.copy(this.casterPos);
            h.rotation.y = 0;
          },
          params: {
            dist,
            power,
            flight,
            color: cfg.fxPalette[0],
            accent: cfg.fxPalette[1],
          },
        });
      }
    }

    this.pending.push({
      atSim: this.simTime + flight,
      run: () => this.applyDummyHit(dmg, res, cfg.primary),
    });

    return dmg;
  }

  private applyDummyHit(dmg: number, res: IncantResult, color: string): void {
    if (this.dummyDown > 0) return;
    this.dummyHp = Math.max(0, this.dummyHp - dmg);
    this.dummyFlash = 1.0;

    this.spawnFloater(
      `${dmg} · ${res.grade} (${res.accuracy}%)`,
      color,
      this.dummyPos.clone().setY(2.25),
    );

    if (this.dummyHp <= 0) {
      this.dummyDown = 2.6;
      this.dummyClips.get('Death01')?.reset().setLoop(THREE.LoopOnce, 1).fadeIn(0.08).play();
    } else {
      this.dummyClips.get('Hit_Chest')?.reset().setLoop(THREE.LoopOnce, 1).fadeIn(0.04).play();
    }
  }

  private spawnFloater(text: string, color: string, worldPos: THREE.Vector3): void {
    const el = document.createElement('div');
    el.className = 'floater';
    el.textContent = text;
    el.style.color = color;
    this.floaterRoot.appendChild(el);
    this.floaters.push({ el, pos: worldPos, age: 0 });
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.post.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Step simulation by wall-clock dtReal; world actors advance by dtReal * timeScale. */
  step(dtReal: number, draw = true): void {
    this.realTime += dtReal;
    // Smoothly transition timeScale toward target (1.0 or 0.25)
    const rate = this.targetTimeScale < this.timeScale ? 16 : 10;
    this.timeScale += (this.targetTimeScale - this.timeScale) * Math.min(1, dtReal * rate);
    const dtSim = dtReal * this.timeScale;
    this.simTime += dtSim;

    // Flush scheduled sim-time callbacks
    for (let i = this.pending.length - 1; i >= 0; i--) {
      if (this.simTime >= this.pending[i].atSim) {
        const fn = this.pending[i].run;
        this.pending.splice(i, 1);
        fn();
      }
    }

    // Orbiting tempo orb & threat pulse (runs strictly on dtSim so 0.25x dilation is obvious!)
    const orbitAng = this.simTime * 2.4;
    this.orbitOrb.position.set(Math.cos(orbitAng) * 1.43, 1.25 + Math.sin(this.simTime * 3.8) * 0.22, Math.sin(orbitAng) * 1.43);
    this.threatPhase = (this.simTime % this.threatPeriod) / this.threatPeriod;
    const pulseScale = 0.45 + this.threatPhase * 0.95;
    this.threatArc.scale.setScalar(pulseScale);
    (this.threatArc.material as THREE.MeshBasicMaterial).opacity =
      this.threatPhase > 0.78 ? 0.65 : 0.14 + this.threatPhase * 0.22;

    // Actors
    this.casterMixer?.update(dtSim);
    this.dummyMixer?.update(dtSim);
    this.dummyFlash = Math.max(0, this.dummyFlash - dtSim * 4.5);
    for (const m of this.dummyMats) m.emissive.setScalar(this.dummyFlash * 0.65);

    if (this.dummyDown > 0) {
      this.dummyDown -= dtSim;
      if (this.dummyDown <= 0) {
        this.dummyHp = this.dummyMaxHp;
        this.dummyClips.get('Death01')?.stop();
        this.dummyClips.get('Idle_Loop')?.reset().fadeIn(0.2).play();
      }
    }

    // Camera gently tightens during slow-motion casting
    const castBlend = (1 - this.timeScale) / (1 - CAST_TIME_SCALE);
    this.camera.position.set(
      THREE.MathUtils.lerp(3.3, 2.4, castBlend),
      THREE.MathUtils.lerp(3.15, 2.65, castBlend),
      THREE.MathUtils.lerp(-8.3, -7.2, castBlend),
    );
    this.camera.lookAt(0, 1.35, 1.7);

    // Floaters (use wall-clock dtReal so feedback stays snappy)
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.age += dtReal;
      f.pos.y += dtReal * 0.75;
      this.projectToScreen(f.pos, f.el);
      f.el.style.opacity = String(Math.max(0, 1 - f.age / 1.25));
      if (f.age >= 1.25) {
        f.el.remove();
        this.floaters.splice(i, 1);
      }
    }

    this.stage.update(dtSim);
    this.fx?.update(dtSim);
    if (draw) this.post.render();
  }

  private projectToScreen(world: THREE.Vector3, el: HTMLElement): void {
    this.tmp.copy(world).project(this.camera);
    const x = (this.tmp.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-this.tmp.y * 0.5 + 0.5) * window.innerHeight;
    el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }
}
