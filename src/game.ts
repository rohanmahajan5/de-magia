import * as THREE from 'three';
import {
  AIStyle,
  ActiveAction,
  Direction,
  FighterState,
  PathwayType,
  Pillar,
  Projectile,
  TraditionId,
} from './types';
import { SKILL_NODES, SkillState, TRADITION_META } from './skills';
import {
  FighterRig,
  WorldHandles,
  animateFighterRig,
  buildSanctuaryWorld,
  createFighterRig,
  createProjectileMesh,
} from './scene';
import { VFXManager } from './vfx';
import { RivalAI } from './ai';
import { sound } from './audio';

const ARENA_RADIUS = 21.0;
const MELEE_THRESHOLD = 5.8;

export class DeMagiaGame {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private camera: THREE.PerspectiveCamera;
  private world: WorldHandles;
  private vfx: VFXManager;
  private ai = new RivalAI();
  public skills = new SkillState();

  private playerRig: FighterRig;
  private rivalRig: FighterRig;
  private player: FighterState;
  private rival: FighterState;
  private projectiles: Projectile[] = [];
  private nextProjId = 1;

  private activeTradition: TraditionId = 'kabbalah';
  private keys = new Set<string>();
  private mouseAccumX = 0;
  private mouseAccumY = 0;

  private running = false;
  private paused = false;
  private outcome: 'none' | 'victory' | 'defeat' = 'none';
  private hitstop = 0;
  private camShake = 0;
  private elapsedTime = 0;
  private lastFrame = 0;
  private duelParries = 0;
  private duelHitsLanded = 0;
  private calloutTimer = 0;

  // DOM references
  private elRivalHp = document.getElementById('rival-hp-fill')!;
  private elRivalHpGhost = document.getElementById('rival-hp-ghost')!;
  private elRivalPosture = document.getElementById('rival-posture-fill')!;
  private elRivalBadge = document.getElementById('rival-stance-badge')!;
  private elRivalPathways = document.getElementById('rival-pathways')!;

  private elPlayerHp = document.getElementById('player-hp-fill')!;
  private elPlayerHpGhost = document.getElementById('player-hp-ghost')!;
  private elPlayerHpNum = document.getElementById('player-hp-num')!;
  private elPlayerStam = document.getElementById('player-stam-fill')!;
  private elPlayerStamNum = document.getElementById('player-stam-num')!;
  private elPlayerPosture = document.getElementById('player-posture-fill')!;
  private elPlayerPostureNum = document.getElementById('player-posture-num')!;
  private elPlayerPathways = document.getElementById('player-pathways')!;

  private elWheel = document.getElementById('melee-wheel')!;
  private elRange = document.getElementById('range-indicator')!;
  private elCallout = document.getElementById('combat-callout')!;
  private elHitFlash = document.getElementById('hit-flash')!;
  private elLog = document.getElementById('combat-log')!;

  private elStartOverlay = document.getElementById('start-overlay')!;
  private elOutcomeOverlay = document.getElementById('outcome-overlay')!;
  private elOutcomeTitle = document.getElementById('outcome-title')!;
  private elOutcomeStats = document.getElementById('outcome-stats')!;
  private elSkillModal = document.getElementById('skill-modal')!;
  private elSkillColumns = document.getElementById('skill-columns')!;
  private elSkillPoints = document.getElementById('skill-points-val')!;

  private sectors: Record<Direction, Element> = {
    left: document.getElementById('sector-left')!,
    high: document.getElementById('sector-high')!,
    right: document.getElementById('sector-right')!,
  };
  private threats: Record<Direction, Element> = {
    left: document.getElementById('threat-left')!,
    high: document.getElementById('threat-high')!,
    right: document.getElementById('threat-right')!,
  };
  private cdEls: Record<TraditionId, HTMLElement> = {
    kabbalah: document.getElementById('cd-kabbalah')!,
    vedic: document.getElementById('cd-vedic')!,
    daoist: document.getElementById('cd-daoist')!,
  };

  constructor(container: HTMLElement) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.2, 220);

    this.world = buildSanctuaryWorld();
    this.vfx = new VFXManager(this.world.scene);

    this.playerRig = createFighterRig(true, this.world.toonMap);
    this.rivalRig = createFighterRig(false, this.world.toonMap);
    this.world.scene.add(this.playerRig.root, this.rivalRig.root);

    this.player = this.makeFighter('player', new THREE.Vector3(0, 0, 10));
    this.rival = this.makeFighter('rival', new THREE.Vector3(0, 0, -10));

    this.bindEvents();
    this.renderSkillTree();
    this.updateCamera(1.0);
    this.lastFrame = performance.now();
    requestAnimationFrame(this.loop);
  }

  private makeFighter(id: 'player' | 'rival', startPos: THREE.Vector3): FighterState {
    return {
      id,
      pos: startPos.clone(),
      vel: new THREE.Vector3(),
      facing: id === 'player' ? Math.PI : 0,
      hp: 100,
      maxHp: 100,
      stamina: 100,
      maxStamina: 100,
      posture: 0,
      maxPosture: 100,
      channel: 'high',
      blocking: false,
      parryWindow: 0,
      parryCooldown: 0,
      invulnTimer: 0,
      action: null,
      cooldowns: { kabbalah: 0, vedic: 0, daoist: 0 },
      pathways: [],
      wardActive: 0,
      bindTimer: 0,
      comboCount: 0,
      hitFlash: 0,
    };
  }

  public resetDuel(): void {
    this.player = this.makeFighter('player', new THREE.Vector3(0, 0, 10));
    this.rival = this.makeFighter('rival', new THREE.Vector3(0, 0, -10));
    this.ai.reset();
    this.outcome = 'none';
    this.duelParries = 0;
    this.duelHitsLanded = 0;
    this.elOutcomeOverlay.classList.add('hidden');

    // Clear projectiles
    for (const p of this.projectiles) {
      this.world.scene.remove(p.mesh);
    }
    this.projectiles = [];

    // Restore shattered cover pillars
    for (const pil of this.world.pillars) {
      pil.hp = pil.maxHp;
      pil.destroyed = false;
      pil.mesh.visible = true;
      pil.crackMat.emissiveIntensity = 0.25;
    }

    this.addLog('Sanctuary duel reset. Engage at range or close for directional melee.');
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    document.getElementById('btn-enter-duel')!.addEventListener('click', () => {
      sound.unlock();
      this.running = true;
      this.paused = false;
      this.elStartOverlay.classList.add('hidden');
      this.renderer.domElement.requestPointerLock?.();
      this.addLog('Entered the Sanctuary. Move mouse or J/I/L to shift melee channel.');
    });

    document.getElementById('btn-rematch')!.addEventListener('click', () => {
      this.resetDuel();
      this.renderer.domElement.requestPointerLock?.();
    });

    document.getElementById('btn-open-skills')!.addEventListener('click', () => this.toggleSkillModal(true));
    document.getElementById('btn-outcome-skills')!.addEventListener('click', () => this.toggleSkillModal(true));
    document.getElementById('btn-close-skills')!.addEventListener('click', () => this.toggleSkillModal(false));
    document.getElementById('btn-reset-skills')!.addEventListener('click', () => {
      this.skills.reset();
      this.renderSkillTree();
    });

    // AI style selector
    document.querySelectorAll('.ai-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.ai-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.ai.style = (btn as HTMLElement).dataset.ai as AIStyle;
        this.addLog(`Rival AI switched to ${this.ai.style.toUpperCase()} stance.`);
      });
    });

    // Tradition art HUD buttons
    document.getElementById('art-1')!.addEventListener('click', () => this.triggerTraditionArt('kabbalah'));
    document.getElementById('art-2')!.addEventListener('click', () => this.triggerTraditionArt('vedic'));
    document.getElementById('art-3')!.addEventListener('click', () => this.triggerTraditionArt('daoist'));

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab' || e.code === 'KeyK') {
        e.preventDefault();
        if (this.running) this.toggleSkillModal();
        return;
      }
      if (!this.running || this.paused) return;

      this.keys.add(e.code);

      if (e.code === 'KeyR') {
        this.resetDuel();
        return;
      }
      if (this.outcome !== 'none') return;

      // Direct keyboard channel controls (J / I / L or Arrow keys)
      if (e.code === 'KeyJ' || e.code === 'ArrowLeft') this.player.channel = 'left';
      if (e.code === 'KeyI' || e.code === 'ArrowUp') this.player.channel = 'high';
      if (e.code === 'KeyL' || e.code === 'ArrowRight') this.player.channel = 'right';

      if (e.code === 'Space') {
        e.preventDefault();
        this.triggerDash(this.player);
      } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyF') {
        this.triggerParryOrBlock(this.player, true);
      } else if (e.code === 'KeyQ') {
        this.triggerGuardBreak(this.player);
      } else if (e.code === 'KeyE' || e.code === 'KeyC') {
        this.triggerFeint(this.player);
      } else if (e.code === 'Digit1') {
        this.triggerTraditionArt('kabbalah');
      } else if (e.code === 'Digit2') {
        this.triggerTraditionArt('vedic');
      } else if (e.code === 'Digit3') {
        this.triggerTraditionArt('daoist');
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyF') {
        this.player.blocking = false;
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.running || this.paused || this.outcome !== 'none') return;
      if (document.pointerLockElement === this.renderer.domElement) {
        this.mouseAccumX += e.movementX;
        this.mouseAccumY += e.movementY;
        const mag = Math.hypot(this.mouseAccumX, this.mouseAccumY);
        if (mag > 22) {
          if (this.mouseAccumY < -14 && Math.abs(this.mouseAccumY) >= Math.abs(this.mouseAccumX) * 0.85) {
            this.player.channel = 'high';
          } else if (this.mouseAccumX < -10) {
            this.player.channel = 'left';
          } else if (this.mouseAccumX > 10) {
            this.player.channel = 'right';
          }
          this.mouseAccumX *= 0.25;
          this.mouseAccumY *= 0.25;
        }
      } else {
        // Non-pointer-lock fallback: screen thirds/top select channel cleanly
        const nx = (e.clientX / window.innerWidth) * 2 - 1;
        const ny = (e.clientY / window.innerHeight) * 2 - 1;
        if (ny < -0.22 && Math.abs(nx) < 0.45) this.player.channel = 'high';
        else if (nx < -0.08) this.player.channel = 'left';
        else if (nx > 0.08) this.player.channel = 'right';
      }
    });

    this.renderer.domElement.addEventListener('mousedown', (e) => {
      if (!this.running || this.paused || this.outcome !== 'none') return;
      sound.unlock();
      if (document.pointerLockElement !== this.renderer.domElement) {
        this.renderer.domElement.requestPointerLock?.();
      }
      if (e.button === 0) {
        this.triggerPrimaryAttack(this.player);
      } else if (e.button === 2) {
        this.triggerHeavyAttack(this.player);
      }
    });

    window.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private toggleSkillModal(force?: boolean): void {
    const open = force !== undefined ? force : this.elSkillModal.classList.contains('hidden');
    if (open) {
      this.paused = true;
      document.exitPointerLock?.();
      this.renderSkillTree();
      this.elSkillModal.classList.remove('hidden');
    } else {
      this.paused = false;
      this.elSkillModal.classList.add('hidden');
      if (this.outcome === 'none') {
        this.renderer.domElement.requestPointerLock?.();
      }
    }
  }

  private renderSkillTree(): void {
    this.elSkillPoints.textContent = String(this.skills.points);
    this.elSkillColumns.innerHTML = '';

    const traditions: TraditionId[] = ['kabbalah', 'vedic', 'daoist'];
    for (const trad of traditions) {
      const meta = TRADITION_META[trad];
      const col = document.createElement('div');
      col.className = `skill-col ${trad}`;
      col.innerHTML = `
        <div class="skill-col-title">${meta.name}</div>
        <div class="skill-col-sub">${meta.subtitle}</div>
      `;

      const nodes = SKILL_NODES.filter((n) => n.tradition === trad);
      for (const node of nodes) {
        const unlocked = this.skills.has(node.id);
        const canUnlock = this.skills.canUnlock(node);
        const btn = document.createElement('button');
        btn.className = `skill-node ${unlocked ? 'unlocked' : canUnlock ? '' : 'locked'}`;
        btn.innerHTML = `
          <div class="node-top">
            <span class="node-name">${node.name}</span>
            <span class="node-tag">${unlocked ? 'ACTIVE' : `TIER ${node.tier}`}</span>
          </div>
          <div class="node-desc">${node.description}</div>
        `;
        btn.addEventListener('click', () => {
          if (this.skills.unlock(node)) {
            sound.playCast(trad);
            this.renderSkillTree();
            this.addLog(`Attuned: ${node.name} (${meta.name}).`);
          }
        });
        col.appendChild(btn);
      }

      this.elSkillColumns.appendChild(col);
    }
  }

  // --- COMBAT ACTIONS ---

  private hasPathway(f: FighterState, type: PathwayType): boolean {
    return f.pathways.some((p) => p.type === type);
  }

  private disruptPathway(f: FighterState, type: PathwayType, duration = 4.2): void {
    const labels: Record<PathwayType, string> = {
      crown: 'CROWN DISRUPTED (SLOW CAST)',
      arms: 'ARMS DISRUPTED (-25% MELEE)',
      root: 'ROOT DISRUPTED (SLOW PRANA)',
    };
    const existing = f.pathways.find((p) => p.type === type);
    if (existing) {
      existing.remaining = Math.max(existing.remaining, duration);
    } else {
      f.pathways.push({ type, label: labels[type], remaining: duration });
    }
  }

  private getDist(): number {
    return this.player.pos.distanceTo(this.rival.pos);
  }

  private triggerPrimaryAttack(f: FighterState): void {
    if (f.action || f.stamina < 12) return;
    const dist = this.getDist();
    const castSlow = this.hasPathway(f, 'crown') ? 1.32 : 1.0;

    if (dist <= MELEE_THRESHOLD) {
      f.stamina -= 12;
      sound.playWhoosh(1.25);
      f.action = {
        type: 'light_melee',
        direction: f.channel,
        elapsed: 0,
        windup: 0.24,
        active: 0.14,
        recovery: 0.2,
        damage: 16,
        postureDamage: 18,
        hasHit: false,
        canParry: true,
        canFeint: false,
      };
    } else {
      f.stamina -= 15;
      sound.playCast(f.id === 'player' ? this.activeTradition : 'kabbalah');
      f.action = {
        type: 'ranged_bolt',
        direction: f.channel,
        tradition: f.id === 'player' ? this.activeTradition : 'kabbalah',
        elapsed: 0,
        windup: 0.18 * castSlow,
        active: 0.08,
        recovery: 0.22,
        damage: 15,
        postureDamage: 14,
        hasHit: false,
        canParry: false,
        canFeint: false,
      };
    }
  }

  private triggerHeavyAttack(f: FighterState): void {
    if (f.action || f.stamina < 24) return;
    const dist = this.getDist();
    const castSlow = this.hasPathway(f, 'crown') ? 1.32 : 1.0;

    if (dist <= MELEE_THRESHOLD) {
      f.stamina -= 24;
      sound.playWhoosh(0.75);
      f.action = {
        type: 'heavy_melee',
        direction: f.channel,
        elapsed: 0,
        windup: 0.48,
        active: 0.16,
        recovery: 0.34,
        damage: 34,
        postureDamage: 38,
        hasHit: false,
        canParry: true,
        canFeint: true,
      };
    } else {
      f.stamina -= 26;
      sound.playCast(f.id === 'player' ? this.activeTradition : 'vedic');
      f.action = {
        type: 'ranged_heavy',
        direction: f.channel,
        tradition: f.id === 'player' ? this.activeTradition : 'vedic',
        elapsed: 0,
        windup: 0.42 * castSlow,
        active: 0.1,
        recovery: 0.32,
        damage: 30,
        postureDamage: 32,
        hasHit: false,
        canParry: false,
        canFeint: true,
      };
    }
  }

  private triggerGuardBreak(f: FighterState): void {
    if (f.action || f.stamina < 20) return;
    f.stamina -= 20;
    sound.playWhoosh(0.6);
    f.action = {
      type: 'guard_break',
      direction: 'high',
      elapsed: 0,
      windup: 0.28,
      active: 0.14,
      recovery: 0.28,
      damage: 10,
      postureDamage: 52,
      hasHit: false,
      canParry: false,
      canFeint: false,
      unblockable: true,
    };
  }

  private triggerFeint(f: FighterState): void {
    if (!f.action || !f.action.canFeint) return;
    if (f.action.elapsed < f.action.windup * 0.85) {
      f.action = null;
      f.stamina = Math.min(f.maxStamina, f.stamina + 10);
      this.showCallout('FEINT');
      sound.playWhoosh(1.6);
    }
  }

  private triggerDash(f: FighterState): void {
    if (f.action || f.bindTimer > 0) return;
    const isShadow = f.id === 'player' && this.skills.has('dao_shadowstep');
    const cost = isShadow ? 14 : 20;
    if (f.stamina < cost) return;
    f.stamina -= cost;
    f.invulnTimer = isShadow ? 0.36 : 0.24;
    sound.playWhoosh(1.5);
    this.vfx.spawnSigilBurst(f.pos.clone().setY(0.1), 'daoist', isShadow ? 1.5 : 0.9);
    f.action = {
      type: 'dash',
      direction: f.channel,
      elapsed: 0,
      windup: 0.02,
      active: isShadow ? 0.28 : 0.22,
      recovery: 0.08,
      damage: 0,
      postureDamage: 0,
      hasHit: true,
      canParry: false,
      canFeint: false,
    };
  }

  private triggerParryOrBlock(f: FighterState, pressed: boolean): void {
    if (f.action && f.action.type === 'stagger') return;
    f.blocking = true;
    if (pressed && f.parryCooldown <= 0) {
      const hasPranayama = f.id === 'player' && this.skills.has('ved_pranayama');
      f.parryWindow = hasPranayama ? 0.3 : 0.22;
      f.parryCooldown = 0.55;
    }
  }

  private triggerTraditionArt(tradition: TraditionId): void {
    const f = this.player;
    if (f.action || this.outcome !== 'none') return;
    if (f.cooldowns[tradition] > 0 || f.stamina < 22) return;

    this.activeTradition = tradition;
    f.stamina -= 22;
    sound.playCast(tradition);
    this.vfx.spawnSigilBurst(f.pos.clone().setY(0.12), tradition, 2.0);

    if (tradition === 'kabbalah') {
      f.cooldowns.kabbalah = 5.5;
      if (this.skills.has('kab_chesed')) {
        f.wardActive = 3.2;
        this.addLog('Chesed Ward active (3.2s).');
      }
      f.action = {
        type: 'art_kabbalah',
        direction: 'high',
        tradition: 'kabbalah',
        elapsed: 0,
        windup: 0.32,
        active: 0.1,
        recovery: 0.26,
        damage: 34,
        postureDamage: 34,
        hasHit: false,
        canParry: false,
        canFeint: false,
      };
    } else if (tradition === 'vedic') {
      f.cooldowns.vedic = 5.0;
      f.action = {
        type: 'art_vedic',
        direction: f.channel,
        tradition: 'vedic',
        elapsed: 0,
        windup: 0.24,
        active: 0.16,
        recovery: 0.24,
        damage: 30,
        postureDamage: 48,
        hasHit: false,
        canParry: false,
        canFeint: false,
        unblockable: true,
      };
    } else {
      f.cooldowns.daoist = 4.5;
      f.action = {
        type: 'art_daoist',
        direction: f.channel,
        tradition: 'daoist',
        elapsed: 0,
        windup: 0.22,
        active: 0.1,
        recovery: 0.22,
        damage: 24,
        postureDamage: 24,
        hasHit: false,
        canParry: false,
        canFeint: false,
      };
    }
  }

  // --- UPDATE LOOP ---

  private loop = (now: number): void => {
    requestAnimationFrame(this.loop);
    const rawDt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;

    // Gentle ambient drift even on title screen
    this.animateEnvironment(rawDt);

    if (!this.running || this.paused) {
      animateFighterRig(this.playerRig, this.player, this.elapsedTime, this.activeTradition);
      animateFighterRig(this.rivalRig, this.rival, this.elapsedTime, 'vedic');
      this.renderer.render(this.world.scene, this.camera);
      return;
    }

    if (this.hitstop > 0) {
      this.hitstop -= rawDt;
      this.updateCamera(rawDt);
      this.renderer.render(this.world.scene, this.camera);
      return;
    }

    this.elapsedTime += rawDt;

    if (this.outcome === 'none') {
      this.updatePlayerInput(rawDt);
      this.updateRivalAI(rawDt);
      this.updateFighter(this.player, this.rival, rawDt);
      this.updateFighter(this.rival, this.player, rawDt);
      this.updateProjectiles(rawDt);
      this.resolveFighterSeparation();
    }

    this.vfx.update(rawDt);
    animateFighterRig(this.playerRig, this.player, this.elapsedTime, this.activeTradition);
    animateFighterRig(this.rivalRig, this.rival, this.elapsedTime, 'vedic');
    this.updateCamera(rawDt);
    this.updateHUD(rawDt);
    this.renderer.render(this.world.scene, this.camera);
  };

  private animateEnvironment(dt: number): void {
    const posAttr = this.world.embers.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      let y = posAttr.getY(i) + dt * (0.45 + (i % 5) * 0.12);
      if (y > 14) y = 0.2;
      posAttr.setY(i, y);
    }
    posAttr.needsUpdate = true;
    this.world.erdtreeGlow.rotation.y += dt * 0.06;
  }

  private updatePlayerInput(dt: number): void {
    const p = this.player;
    const toRival = new THREE.Vector3().subVectors(this.rival.pos, p.pos);
    toRival.y = 0;
    if (toRival.lengthSq() > 0.001) {
      p.facing = Math.atan2(toRival.x, toRival.z);
    }

    let ix = 0;
    let iz = 0;
    if (this.keys.has('KeyW')) iz += 1;
    if (this.keys.has('KeyS')) iz -= 1;
    if (this.keys.has('KeyA')) ix += 1;
    if (this.keys.has('KeyD')) ix -= 1;

    this.applyMovement(p, ix, iz, dt);
  }

  private updateRivalAI(dt: number): void {
    const r = this.rival;
    const toPlayer = new THREE.Vector3().subVectors(this.player.pos, r.pos);
    toPlayer.y = 0;
    if (toPlayer.lengthSq() > 0.001) {
      r.facing = Math.atan2(toPlayer.x, toPlayer.z);
    }

    const dist = this.getDist();
    const dec = this.ai.update(dt, r, this.player, this.world.pillars, dist);
    r.channel = dec.channel;
    r.blocking = dec.blocking;

    if (dec.triggerAction === 'light_melee') this.triggerPrimaryAttack(r);
    else if (dec.triggerAction === 'heavy_melee') this.triggerHeavyAttack(r);
    else if (dec.triggerAction === 'guard_break') this.triggerGuardBreak(r);
    else if (dec.triggerAction === 'ranged_bolt') this.triggerPrimaryAttack(r);
    else if (dec.triggerAction === 'ranged_heavy') this.triggerHeavyAttack(r);
    else if (dec.triggerAction === 'dash') this.triggerDash(r);

    this.applyMovement(r, dec.moveX, dec.moveZ, dt);
  }

  private applyMovement(f: FighterState, strafe: number, forwardInput: number, dt: number): void {
    if (f.bindTimer > 0) {
      f.vel.set(0, 0, 0);
      return;
    }

    const forward = new THREE.Vector3(Math.sin(f.facing), 0, Math.cos(f.facing));
    const right = new THREE.Vector3(Math.cos(f.facing), 0, -Math.sin(f.facing));

    if (f.action && f.action.type === 'dash') {
      const isShadow = f.id === 'player' && this.skills.has('dao_shadowstep');
      const dashSpeed = isShadow ? 18.5 : 14.5;
      const dir = new THREE.Vector3()
        .addScaledVector(forward, forwardInput)
        .addScaledVector(right, strafe);
      if (dir.lengthSq() < 0.01) dir.copy(forward);
      dir.normalize();
      f.vel.copy(dir.multiplyScalar(dashSpeed));
    } else if (f.action && f.action.type === 'art_vedic' && f.action.elapsed < f.action.windup + f.action.active) {
      f.vel.copy(forward.multiplyScalar(11.5));
    } else if (f.action) {
      f.vel.multiplyScalar(0.82);
    } else {
      const moveSpeed = f.blocking ? 3.2 : 6.4;
      const move = new THREE.Vector3()
        .addScaledVector(forward, forwardInput)
        .addScaledVector(right, strafe);
      if (move.lengthSq() > 0.01) move.normalize().multiplyScalar(moveSpeed);
      f.vel.lerp(move, Math.min(1, dt * 12));
    }

    f.pos.addScaledVector(f.vel, dt);

    // Arena perimeter clamp
    const r = Math.hypot(f.pos.x, f.pos.z);
    if (r > ARENA_RADIUS) {
      f.pos.x = (f.pos.x / r) * ARENA_RADIUS;
      f.pos.z = (f.pos.z / r) * ARENA_RADIUS;
    }

    // Pillar collision
    for (const pil of this.world.pillars) {
      if (pil.destroyed) continue;
      const dx = f.pos.x - pil.pos.x;
      const dz = f.pos.z - pil.pos.z;
      const d = Math.hypot(dx, dz);
      const minD = pil.radius + 0.55;
      if (d < minD && d > 0.001) {
        f.pos.x = pil.pos.x + (dx / d) * minD;
        f.pos.z = pil.pos.z + (dz / d) * minD;
      }
    }
  }

  private resolveFighterSeparation(): void {
    const dx = this.player.pos.x - this.rival.pos.x;
    const dz = this.player.pos.z - this.rival.pos.z;
    const d = Math.hypot(dx, dz);
    const minD = 1.35;
    if (d < minD && d > 0.001) {
      const push = (minD - d) * 0.5;
      const nx = dx / d;
      const nz = dz / d;
      this.player.pos.x += nx * push;
      this.player.pos.z += nz * push;
      this.rival.pos.x -= nx * push;
      this.rival.pos.z -= nz * push;
    }
  }

  private updateFighter(f: FighterState, target: FighterState, dt: number): void {
    f.parryWindow = Math.max(0, f.parryWindow - dt);
    f.parryCooldown = Math.max(0, f.parryCooldown - dt);
    f.invulnTimer = Math.max(0, f.invulnTimer - dt);
    f.wardActive = Math.max(0, f.wardActive - dt);
    f.bindTimer = Math.max(0, f.bindTimer - dt);
    f.hitFlash = Math.max(0, f.hitFlash - dt);

    for (const k of ['kabbalah', 'vedic', 'daoist'] as TraditionId[]) {
      f.cooldowns[k] = Math.max(0, f.cooldowns[k] - dt);
    }

    // Pathway disruptions tick down
    for (let i = f.pathways.length - 1; i >= 0; i--) {
      f.pathways[i].remaining -= dt;
      if (f.pathways[i].remaining <= 0) f.pathways.splice(i, 1);
    }

    // Stamina & Posture regen
    if (!f.action) {
      const rootSlow = this.hasPathway(f, 'root') ? 0.55 : 1.0;
      f.stamina = Math.min(f.maxStamina, f.stamina + (f.blocking ? 10 : 26) * rootSlow * dt);
      f.posture = Math.max(0, f.posture - 11 * dt);
    }

    if (!f.action) return;
    const a = f.action;
    a.elapsed += dt;

    const inActive = a.elapsed >= a.windup && a.elapsed < a.windup + a.active;
    if (inActive && !a.hasHit) {
      if (
        a.type === 'light_melee' ||
        a.type === 'heavy_melee' ||
        a.type === 'guard_break' ||
        a.type === 'art_vedic'
      ) {
        const reach = a.type === 'art_vedic' ? 5.6 : a.type === 'heavy_melee' ? 4.8 : 4.2;
        if (f.pos.distanceTo(target.pos) <= reach) {
          a.hasHit = true;
          this.resolveMeleeHit(f, target, a);
        }
      } else if (
        a.type === 'ranged_bolt' ||
        a.type === 'ranged_heavy' ||
        a.type === 'art_kabbalah' ||
        a.type === 'art_daoist'
      ) {
        a.hasHit = true;
        this.spawnProjectileForAction(f, target, a);
      }
    }

    if (a.elapsed >= a.windup + a.active + a.recovery) {
      f.action = null;
    }
  }

  private resolveMeleeHit(attacker: FighterState, defender: FighterState, a: ActiveAction): void {
    const mid = attacker.pos.clone().lerp(defender.pos, 0.5).setY(1.25);

    if (defender.invulnTimer > 0) {
      this.showCallout('EVADED');
      return;
    }

    const matchedChannel = defender.channel === a.direction;

    // 1) PARRY CHECK
    if (a.canParry && defender.parryWindow > 0 && matchedChannel) {
      sound.playParry();
      this.vfx.spawnParryFlash(mid);
      this.hitstop = 0.14;
      this.camShake = 0.45;
      attacker.posture = Math.min(attacker.maxPosture, attacker.posture + 55);
      attacker.action = {
        type: 'stagger',
        direction: attacker.channel,
        elapsed: 0,
        windup: 0,
        active: 0.95,
        recovery: 0.15,
        damage: 0,
        postureDamage: 0,
        hasHit: true,
        canParry: false,
        canFeint: false,
      };
      if (defender.id === 'player') {
        this.duelParries += 1;
        this.showCallout('PERFECT PARRY');
        this.addLog('Perfect Parry! Rival staggered — punish now!', 'parry');
        if (this.skills.has('ved_pranayama')) {
          defender.hp = Math.min(defender.maxHp, defender.hp + 16);
          defender.stamina = Math.min(defender.maxStamina, defender.stamina + 40);
          this.addLog('Pranayama Breath Counter restored +16 HP & +40 Prana.', 'parry');
        }
      }
      return;
    }

    // 2) GUARD BREAK vs BLOCK
    if (a.type === 'guard_break' && defender.blocking) {
      sound.playGuardBreak();
      this.vfx.spawnHitSparks(mid, 0xf06e44, 24, 9);
      this.hitstop = 0.1;
      this.camShake = 0.35;
      defender.blocking = false;
      defender.posture = Math.min(defender.maxPosture, defender.posture + 65);
      this.disruptPathway(defender, 'arms', 4.0);
      defender.action = {
        type: 'stagger',
        direction: defender.channel,
        elapsed: 0,
        windup: 0,
        active: 0.8,
        recovery: 0.12,
        damage: 0,
        postureDamage: 0,
        hasHit: true,
        canParry: false,
        canFeint: false,
      };
      this.showCallout('GUARD BROKEN');
      this.addLog(`${defender.id === 'rival' ? 'Rival' : 'Your'} guard shattered!`, 'warn');
      return;
    }

    // 3) DIRECTIONAL BLOCK
    if (!a.unblockable && defender.blocking && matchedChannel) {
      sound.playBlock();
      this.vfx.spawnHitSparks(mid, 0x57d6b3, 14, 6);
      const poiseMult = defender.id === 'player' && this.skills.has('ved_manipura') ? 0.7 : 1.0;
      defender.posture = Math.min(defender.maxPosture, defender.posture + a.postureDamage * 0.7 * poiseMult);
      defender.stamina = Math.max(0, defender.stamina - 10);
      if (defender.posture >= defender.maxPosture) {
        this.triggerPostureBreak(defender);
      }
      return;
    }

    // 4) CLEAN HIT
    let dmg = a.damage;
    if (this.hasPathway(attacker, 'arms')) dmg *= 0.75;
    if (attacker.id === 'player' && this.skills.has('ved_manipura')) dmg *= 1.15;
    if (defender.action?.type === 'stagger') dmg *= 1.3;

    this.applyDamage(attacker, defender, dmg, a.postureDamage, a.type === 'heavy_melee' || a.type === 'art_vedic', a.tradition ?? 'vedic');

    if (a.type === 'art_vedic') {
      this.vfx.spawnSigilBurst(defender.pos.clone().setY(0.15), 'vedic', 2.4);
      if (attacker.id === 'player' && this.skills.has('ved_kundalini')) {
        this.disruptPathway(defender, 'arms', 4.5);
        this.addLog('Kundalini Shock disrupted Rival Arms pathway!');
      }
    }
  }

  private spawnProjectileForAction(caster: FighterState, target: FighterState, a: ActiveAction): void {
    const tradition: TraditionId = a.tradition ?? 'kabbalah';
    const origin = caster.pos.clone().add(new THREE.Vector3(0, 1.35, 0));
    const toTarget = new THREE.Vector3().subVectors(target.pos.clone().setY(1.25), origin).normalize();

    const makeProj = (angleOffset: number, speed: number, heavy: boolean, piercing: boolean) => {
      const dir = toTarget.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), angleOffset);
      const mesh = createProjectileMesh(tradition, heavy);
      mesh.position.copy(origin);
      mesh.lookAt(origin.clone().add(dir));
      this.world.scene.add(mesh);

      this.projectiles.push({
        id: this.nextProjId++,
        owner: caster.id,
        tradition,
        pos: origin.clone(),
        vel: dir.multiplyScalar(speed),
        radius: heavy ? 0.65 : 0.42,
        damage: a.damage,
        postureDamage: a.postureDamage,
        piercing,
        heavy,
        life: 3.2,
        mesh,
      });
    };

    if (a.type === 'art_kabbalah') {
      const pierces = caster.id === 'player' && this.skills.has('kab_keter');
      makeProj(0, 32, true, pierces);
    } else if (a.type === 'art_daoist') {
      const fan = caster.id === 'player' && this.skills.has('dao_wuxing');
      if (fan) {
        makeProj(-0.18, 22, false, false);
        makeProj(0, 23, true, false);
        makeProj(0.18, 22, false, false);
      } else {
        makeProj(0, 22, true, false);
      }
    } else if (a.type === 'ranged_heavy') {
      makeProj(0, 20, true, false);
    } else {
      makeProj(0, 25, false, false);
    }
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      p.mesh.rotation.z += dt * 7;

      let remove = p.life <= 0 || Math.hypot(p.pos.x, p.pos.z) > ARENA_RADIUS + 4;

      // Check destructible cover pillars
      if (!remove) {
        for (const pil of this.world.pillars) {
          if (pil.destroyed) continue;
          const d = Math.hypot(p.pos.x - pil.pos.x, p.pos.z - pil.pos.z);
          if (d < pil.radius + p.radius * 0.6) {
            this.damagePillar(pil, p.heavy ? 45 : 18);
            this.vfx.spawnHitSparks(p.pos, TRADITION_META[p.tradition].colorNum, 14, 7);
            if (!p.piercing || !pil.destroyed) {
              remove = true;
            }
            break;
          }
        }
      }

      // Check target hit or Spell Deflect
      if (!remove) {
        const target = p.owner === 'player' ? this.rival : this.player;
        const caster = p.owner === 'player' ? this.player : this.rival;
        const d = Math.hypot(p.pos.x - target.pos.x, p.pos.z - target.pos.z);
        if (d < 0.72 + p.radius) {
          if (target.invulnTimer > 0) {
            // Dashed through cleanly
          } else if (target.parryWindow > 0) {
            // Ranged Spell Deflect / Taiji Reflection!
            sound.playParry();
            this.vfx.spawnParryFlash(p.pos);
            this.hitstop = 0.09;
            if (target.id === 'player') {
              this.duelParries += 1;
              if (this.skills.has('ved_pranayama')) {
                target.hp = Math.min(target.maxHp, target.hp + 16);
                target.stamina = Math.min(target.maxStamina, target.stamina + 40);
              }
            }
            if (target.id === 'player' && this.skills.has('dao_redirect')) {
              p.owner = 'player';
              p.vel.negate().multiplyScalar(1.4);
              p.damage *= 1.25;
              this.showCallout('TAIJI REFLECT!');
              this.addLog('Reflected spell back with Taiji Force Reflection!', 'parry');
              continue;
            } else {
              this.showCallout('SPELL DEFLECTED');
              remove = true;
            }
          } else {
            let dmg = p.damage;
            if (p.owner === 'player' && p.tradition === 'kabbalah' && this.skills.has('kab_keter') && target.action?.type === 'stagger') {
              dmg *= 1.25;
            }
            this.applyDamage(caster, target, dmg, p.postureDamage, p.heavy, p.tradition);

            if (p.owner === 'player' && p.tradition === 'kabbalah' && this.skills.has('kab_yesod') && p.heavy) {
              target.bindTimer = 1.6;
              this.disruptPathway(target, 'crown', 4.0);
              this.addLog('Yesod Tether bound Rival & disrupted Crown pathway!');
            }
            if (p.owner === 'player' && p.tradition === 'daoist' && this.skills.has('dao_wuxing')) {
              this.disruptPathway(target, 'root', 4.0);
            }
            remove = true;
          }
        }
      }

      if (remove) {
        this.world.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  private damagePillar(pil: Pillar, amount: number): void {
    pil.hp -= amount;
    const ratio = 1 - Math.max(0, pil.hp / pil.maxHp);
    pil.crackMat.emissiveIntensity = 0.25 + ratio * 2.4;
    sound.playHit(false);
    if (pil.hp <= 0 && !pil.destroyed) {
      pil.destroyed = true;
      pil.mesh.visible = false;
      sound.playShatter();
      this.vfx.spawnPillarShatter(pil.pos);
      this.camShake = 0.42;
      this.addLog('Sanctuary cover pillar shattered!', 'warn');
    }
  }

  private applyDamage(
    attacker: FighterState,
    defender: FighterState,
    rawDmg: number,
    postureDmg: number,
    heavy: boolean,
    tradition: TraditionId
  ): void {
    let dmg = Math.round(rawDmg);

    // Chesed Reflective Ward
    if (defender.wardActive > 0) {
      const reflected = Math.round(dmg * 0.3);
      dmg = Math.round(dmg * 0.5);
      attacker.hp = Math.max(1, attacker.hp - reflected);
      this.vfx.spawnSigilBurst(defender.pos.clone().setY(1.2), 'kabbalah', 1.4, true);
    }

    defender.hp = Math.max(0, defender.hp - dmg);
    defender.hitFlash = 0.14;

    const poiseMult = defender.id === 'player' && this.skills.has('ved_manipura') ? 0.7 : 1.0;
    defender.posture = Math.min(defender.maxPosture, defender.posture + postureDmg * poiseMult);

    sound.playHit(heavy);
    this.vfx.spawnHitSparks(
      defender.pos.clone().setY(1.25),
      TRADITION_META[tradition].colorNum,
      heavy ? 24 : 14,
      heavy ? 9.5 : 6.5
    );

    if (heavy) {
      this.hitstop = 0.085;
      this.camShake = 0.34;
      // High-consequence seed: heavy unblocked hits can disrupt a pathway
      const pathways: PathwayType[] = ['crown', 'arms', 'root'];
      this.disruptPathway(defender, pathways[Math.floor(Math.random() * pathways.length)], 3.8);
    } else {
      this.camShake = 0.14;
    }

    if (attacker.id === 'player') {
      this.duelHitsLanded += 1;
    } else {
      this.flashScreen('rgba(201, 58, 62, 0.34)');
    }

    if (defender.posture >= defender.maxPosture && defender.hp > 0) {
      this.triggerPostureBreak(defender);
    }

    if (defender.hp <= 0) {
      this.endDuel(defender.id === 'rival' ? 'victory' : 'defeat');
    }
  }

  private triggerPostureBreak(f: FighterState): void {
    f.posture = 0;
    f.blocking = false;
    sound.playGuardBreak();
    this.hitstop = 0.12;
    this.camShake = 0.4;
    f.action = {
      type: 'stagger',
      direction: f.channel,
      elapsed: 0,
      windup: 0,
      active: 1.1,
      recovery: 0.15,
      damage: 0,
      postureDamage: 0,
      hasHit: true,
      canParry: false,
      canFeint: false,
    };
    this.showCallout('POSTURE BROKEN');
    this.addLog(`${f.id === 'rival' ? 'Rival' : 'Your'} posture collapsed!`, 'warn');
  }

  private endDuel(result: 'victory' | 'defeat'): void {
    this.outcome = result;
    document.exitPointerLock?.();
    this.elOutcomeTitle.textContent = result === 'victory' ? 'SEAL SHATTERED' : 'PATHWAY SEVERED';
    this.elOutcomeStats.textContent =
      result === 'victory'
        ? `Victory · ${this.duelHitsLanded} strikes landed · ${this.duelParries} parries/deflects. Open Esoteric Trees [Tab] to test new builds.`
        : `Defeated · ${this.duelHitsLanded} strikes landed · ${this.duelParries} parries/deflects. Press [R] to rematch immediately.`;
    this.elOutcomeOverlay.classList.remove('hidden');
  }

  // --- CAMERA & HUD ---

  private updateCamera(dt: number): void {
    const p = this.player.pos;
    const r = this.rival.pos;
    const dist = Math.max(2.5, p.distanceTo(r));

    const toRival = new THREE.Vector3().subVectors(r, p).setY(0).normalize();
    const right = new THREE.Vector3(-toRival.z, 0, toRival.x);

    // Dynamic lock-on framing: tighter over-the-shoulder in melee, wider at long range
    const backDist = THREE.MathUtils.clamp(4.4 + (dist - 5) * 0.14, 4.2, 6.8);
    const height = THREE.MathUtils.clamp(2.55 + (dist - 5) * 0.05, 2.4, 3.4);
    const shoulderOffset = dist < MELEE_THRESHOLD ? 1.15 : 0.85;

    const desiredPos = p
      .clone()
      .addScaledVector(toRival, -backDist)
      .addScaledVector(right, shoulderOffset);
    desiredPos.y = height;

    if (this.camShake > 0) {
      this.camShake = Math.max(0, this.camShake - dt * 2.4);
      desiredPos.x += (Math.random() - 0.5) * this.camShake * 0.55;
      desiredPos.y += (Math.random() - 0.5) * this.camShake * 0.55;
    }

    this.camera.position.lerp(desiredPos, Math.min(1, dt * 8.5));

    const lookTarget = p.clone().lerp(r, 0.58);
    lookTarget.y = 1.45;
    this.camera.lookAt(lookTarget);
  }

  private updateHUD(dt: number): void {
    const dist = this.getDist();
    const inMelee = dist <= MELEE_THRESHOLD;

    // Rival bars
    const rHpPct = (this.rival.hp / this.rival.maxHp) * 100;
    this.elRivalHp.style.width = `${rHpPct}%`;
    this.elRivalHpGhost.style.width = `${rHpPct}%`;
    this.elRivalPosture.style.width = `${(this.rival.posture / this.rival.maxPosture) * 100}%`;
    this.elRivalBadge.textContent = `${inMelee ? 'MELEE' : 'RANGED'} · ${dist.toFixed(0)}m`;

    // Player bars
    const pHpPct = (this.player.hp / this.player.maxHp) * 100;
    this.elPlayerHp.style.width = `${pHpPct}%`;
    this.elPlayerHpGhost.style.width = `${pHpPct}%`;
    this.elPlayerHpNum.textContent = String(Math.ceil(this.player.hp));

    this.elPlayerStam.style.width = `${(this.player.stamina / this.player.maxStamina) * 100}%`;
    this.elPlayerStamNum.textContent = String(Math.floor(this.player.stamina));

    this.elPlayerPosture.style.width = `${(this.player.posture / this.player.maxPosture) * 100}%`;
    this.elPlayerPostureNum.textContent = String(Math.floor(this.player.posture));

    // Pathway pills
    this.elPlayerPathways.innerHTML = this.player.pathways
      .map((pw) => `<span class="pathway-pill">${pw.label}</span>`)
      .join('');
    this.elRivalPathways.innerHTML = this.rival.pathways
      .map((pw) => `<span class="pathway-pill">${pw.label}</span>`)
      .join('');

    // 3-Channel Melee Wheel
    this.elWheel.classList.toggle('engaged', inMelee);
    this.elRange.textContent = `${dist.toFixed(1)}m · ${inMelee ? 'MELEE CHANNELS ACTIVE' : 'RANGED CASTING'}`;

    for (const d of ['left', 'high', 'right'] as Direction[]) {
      const s = this.sectors[d];
      s.classList.toggle('active', this.player.channel === d);
      s.classList.toggle('blocking', this.player.channel === d && this.player.blocking);

      const t = this.threats[d];
      const ra = this.rival.action;
      const incoming =
        inMelee &&
        ra !== null &&
        (ra.type === 'light_melee' || ra.type === 'heavy_melee') &&
        ra.direction === d &&
        ra.elapsed < ra.windup + 0.04;
      const parryable = incoming && ra !== null && ra.windup - ra.elapsed <= 0.24;
      t.classList.toggle('incoming', incoming && !parryable);
      t.classList.toggle('parryable', parryable);
    }

    // Tradition cooldowns
    for (const k of ['kabbalah', 'vedic', 'daoist'] as TraditionId[]) {
      const cd = this.player.cooldowns[k];
      const el = this.cdEls[k];
      if (cd > 0.05) {
        el.classList.add('active');
        el.textContent = cd.toFixed(1);
      } else {
        el.classList.remove('active');
        el.textContent = '';
      }
    }

    if (this.calloutTimer > 0) {
      this.calloutTimer -= dt;
      if (this.calloutTimer <= 0) {
        this.elCallout.classList.remove('show');
      }
    }
  }

  private showCallout(text: string): void {
    this.elCallout.textContent = text;
    this.elCallout.classList.add('show');
    this.calloutTimer = 0.85;
  }

  private flashScreen(color: string): void {
    this.elHitFlash.style.background = `radial-gradient(circle, transparent 35%, ${color} 100%)`;
    this.elHitFlash.style.opacity = '1';
    setTimeout(() => {
      this.elHitFlash.style.opacity = '0';
    }, 110);
  }

  private addLog(msg: string, variant: 'normal' | 'warn' | 'parry' = 'normal'): void {
    const div = document.createElement('div');
    div.className = `log-entry ${variant === 'normal' ? '' : variant}`;
    div.textContent = msg;
    this.elLog.prepend(div);
    while (this.elLog.children.length > 5) {
      this.elLog.lastElementChild?.remove();
    }
  }
}
