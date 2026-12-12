import * as THREE from 'three';
import { loadAssets } from '../vfx/core/assets';
import { G } from '../vfx/core/glsl';
import { EFFECTS } from '../vfx/effects';
import type { Effect, EffectDef, FxContext, FxParams, FxStyle } from '../vfx/core/types';
import type { PostPipeline } from '../vfx/core/post';

export interface FxHandle {
  holder: THREE.Group;
  stop(): void;
}

interface Slot extends FxHandle {
  fx: Effect;
  life: number;
  born: number;
  follow?: (holder: THREE.Group) => void;
}

export interface PlayOpts {
  life: number;
  place: (holder: THREE.Group) => void;
  /** Re-run `place` every frame so the effect stays attached to a moving caster. */
  follow?: boolean;
  params?: Partial<FxParams>;
  /** Max simultaneous instances of this effect; the oldest is reused beyond that. */
  pool?: number;
}

/** Plays the lab/vfx effects inside the game world: each instance sits in a holder the game positions. */
export class FxRunner {
  style: FxStyle = 'radiant';
  private ctx: FxContext;
  private defs = new Map<string, EffectDef>(EFFECTS.map((d) => [d.id, d]));
  private slots = new Map<string, Slot[]>();
  private clock = 0;

  static async create(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    post: PostPipeline | null = null
  ): Promise<FxRunner> {
    const assets = await loadAssets('/vfx/');
    G.uNoise.value = assets.noise;
    return new FxRunner({
      scene,
      camera,
      assets,
      post: post as PostPipeline,
      // Effects drive this light; it is kept out of the scene so casting never changes the light count.
      light: new THREE.PointLight(),
      dummy: null,
    });
  }

  hasActive(): boolean {
    for (const list of this.slots.values()) {
      for (const s of list) if (s.life > 0) return true;
    }
    return false;
  }

  private constructor(ctx: FxContext) {
    this.ctx = ctx;
  }

  has(id: string): boolean {
    return this.defs.has(id);
  }

  play(id: string, o: PlayOpts): FxHandle | null {
    const def = this.defs.get(id);
    if (!def) return null;
    let list = this.slots.get(id);
    if (!list) this.slots.set(id, (list = []));
    let slot = list.find((s) => s.life <= 0);
    if (!slot && list.length < (o.pool ?? 2)) {
      const fx = def.create(this.ctx);
      const holder = new THREE.Group();
      holder.add(fx.object);
      this.ctx.scene.add(holder);
      const s: Slot = { fx, holder, life: 0, born: 0, stop: () => { s.life = 0; holder.visible = false; } };
      list.push(s);
      slot = s;
    }
    if (!slot) slot = list.reduce((a, b) => (a.born < b.born ? a : b));
    const pal = def.palettes?.[this.style];
    const params = {
      ...def.defaults,
      style: this.style,
      ...(pal ? { color: pal[0], color2: pal[1] } : {}),
      ...o.params,
    } as FxParams;
    slot.holder.position.set(0, 0, 0);
    slot.holder.quaternion.identity();
    slot.holder.scale.set(1, 1, 1);
    o.place(slot.holder);
    slot.holder.visible = true;
    slot.holder.updateMatrixWorld(true);
    slot.fx.set(params);
    slot.fx.trigger();
    slot.life = o.life;
    slot.born = this.clock;
    slot.follow = o.follow ? o.place : undefined;
    return slot;
  }

  update(dt: number): void {
    this.clock += dt;
    G.uTime.value += dt;
    this.ctx.light.intensity = 0;
    for (const list of this.slots.values()) {
      for (const s of list) {
        if (s.life <= 0) continue;
        s.follow?.(s.holder);
        s.fx.update(dt, G.uTime.value);
        s.life -= dt;
        if (s.life <= 0) s.holder.visible = false;
      }
    }
  }

  /** 0 = additive light (night), 1 = alpha-blended colour that survives a bright sky. */
  setBody(v: number): void {
    G.uBody.value = v;
  }
}
