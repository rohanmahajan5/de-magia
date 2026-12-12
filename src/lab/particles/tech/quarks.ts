import * as THREE from 'three';
import {
  ApplyForce, BatchedRenderer, Bezier, ColorOverLife, ConeEmitter, ConstantValue, FrameOverLife, Gradient,
  IntervalValue, Noise, OrbitOverLife, ParticleSystem, PiecewiseBezier, PointEmitter, RenderMode,
  RotationOverLife, SizeOverLife, SphereEmitter, ConstantColor,
  Vector3 as QV3, Vector4 as QV4,
} from 'three.quarks';
import {
  ANCHOR, ATLAS_URL, BURST_AT, Ctx, EffectId, Instance, Palette, STREAM_FROM, STREAM_TO, TILE, Technique,
  loadTexture,
} from '../types';
import { RETRIGGER } from '../presets';

const v3 = (c: THREE.Color) => new QV3(c.r, c.g, c.b);
const grad = (cols: [THREE.Color, number][], alpha: [number, number][]) =>
  new Gradient(cols.map(([c, t]) => [v3(c), t] as [QV3, number]), alpha);
const curve = (a: number, b: number, c: number, d: number) => new PiecewiseBezier([[new Bezier(a, b, c, d), 0]]);
/** Whole-number tile picker: quarks' IntervalValue returns fractions, which shear the atlas UVs. */
const tiles = (a: number, b: number) => {
  const g = new IntervalValue(a, b + 0.999);
  const gen = g.genValue.bind(g);
  g.genValue = (memory) => Math.floor(gen(memory));
  return g;
};
const WHITE = new ConstantColor(new QV4(1, 1, 1, 1));
const UP = new THREE.Vector3(0, 1, 0);

interface Built {
  systems: ParticleSystem[];
  oneShot?: boolean;
}

function material(additive: boolean, url = ATLAS_URL) {
  return new THREE.MeshBasicMaterial({
    map: loadTexture(url),
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

/** Aim an emitter's local +Z (quarks' cone axis) along `dir`. */
function aim(sys: ParticleSystem, at: THREE.Vector3, dir: THREE.Vector3) {
  sys.emitter.position.copy(at);
  sys.emitter.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().normalize());
}

function build(effect: EffectId, p: Palette, m: number): Built {
  const atlas = { uTileCount: 4, vTileCount: 4 };
  const white = new THREE.Color('#ffffff');
  switch (effect) {
    case 'fire': {
      const flames = new ParticleSystem({
        duration: 2, looping: true, worldSpace: true,
        shape: new ConeEmitter({ radius: 0.26, angle: 0.12 }),
        startLife: new IntervalValue(0.5, 1.0), startSpeed: new IntervalValue(1.2, 2.2),
        startSize: new IntervalValue(0.8, 1.3), startRotation: new IntervalValue(-0.5, 0.5),
        startColor: WHITE, emissionOverTime: new ConstantValue(110 * m),
        material: material(true), ...atlas, startTileIndex: tiles(TILE.flame1, TILE.flame4),
        renderMode: RenderMode.BillBoard,
        behaviors: [
          new ColorOverLife(grad([[p.core, 0], [p.mid, 0.3], [p.edge, 1]], [[0, 0], [0.5, 0.12], [0.3, 0.5], [0, 1]])),
          new SizeOverLife(curve(0.7, 1.0, 0.8, 0.25)),
          new RotationOverLife(new IntervalValue(-1, 1)),
          new Noise(new ConstantValue(1.5), new ConstantValue(0.12)),
        ],
      });
      aim(flames, ANCHOR.clone().setY(0.3), UP);
      const core = new ParticleSystem({
        duration: 2, looping: true, worldSpace: true,
        shape: new ConeEmitter({ radius: 0.12, angle: 0.05 }),
        startLife: new IntervalValue(0.3, 0.55), startSpeed: new IntervalValue(0.8, 1.4),
        startSize: new IntervalValue(0.6, 0.9), startColor: WHITE, emissionOverTime: new ConstantValue(30 * m),
        material: material(true), ...atlas, startTileIndex: new ConstantValue(TILE.glow),
        behaviors: [
          new ColorOverLife(grad([[white, 0], [p.core, 0.5], [p.mid, 1]], [[0, 0], [0.3, 0.2], [0, 1]])),
          new SizeOverLife(curve(1, 0.9, 0.6, 0.2)),
        ],
      });
      aim(core, ANCHOR.clone().setY(0.3), UP);
      const embers = new ParticleSystem({
        duration: 2, looping: true, worldSpace: true,
        shape: new ConeEmitter({ radius: 0.25, angle: 0.4 }),
        startLife: new IntervalValue(0.8, 1.8), startSpeed: new IntervalValue(1.5, 3),
        startSize: new IntervalValue(0.03, 0.07), startColor: WHITE, emissionOverTime: new ConstantValue(25 * m),
        material: material(true), ...atlas, startTileIndex: new ConstantValue(TILE.glow),
        behaviors: [
          new ColorOverLife(grad([[p.core, 0], [p.mid, 0.4], [p.edge, 1]], [[1, 0], [1, 0.6], [0, 1]])),
          new Noise(new ConstantValue(2), new ConstantValue(0.35)),
        ],
      });
      aim(embers, ANCHOR.clone().setY(0.5), UP);
      return { systems: [flames, core, embers] };
    }
    case 'smoke': {
      const tint = p.mid.clone().lerp(white, 0.6);
      const s = new ParticleSystem({
        duration: 3, looping: true, worldSpace: true,
        shape: new ConeEmitter({ radius: 0.22, angle: 0.18 }),
        startLife: new IntervalValue(2.2, 3.6), startSpeed: new IntervalValue(0.5, 1.0),
        startSize: new IntervalValue(0.6, 1.0), startRotation: new IntervalValue(0, Math.PI * 2),
        startColor: WHITE, emissionOverTime: new ConstantValue(28 * m),
        material: material(false), ...atlas, startTileIndex: tiles(TILE.smoke1, TILE.smoke4),
        behaviors: [
          new ColorOverLife(grad([[tint, 0], [new THREE.Color('#d6d2e2'), 0.4], [new THREE.Color('#a39eb6'), 1]], [[0, 0], [0.45, 0.15], [0.3, 0.6], [0, 1]])),
          new SizeOverLife(curve(0.5, 1.2, 1.8, 2.4)),
          new RotationOverLife(new IntervalValue(-0.4, 0.4)),
          new Noise(new ConstantValue(0.6), new ConstantValue(0.15)),
        ],
      });
      aim(s, ANCHOR.clone().setY(0.3), UP);
      return { systems: [s] };
    }
    case 'sparks': {
      const s = new ParticleSystem({
        duration: 1, looping: true, worldSpace: true,
        shape: new ConeEmitter({ radius: 0.03, angle: 0.5 }),
        startLife: new IntervalValue(0.35, 0.9), startSpeed: new IntervalValue(3, 8),
        startSize: new IntervalValue(0.03, 0.07), startColor: WHITE, emissionOverTime: new ConstantValue(260 * m),
        material: material(true), ...atlas, startTileIndex: new ConstantValue(TILE.glow),
        renderMode: RenderMode.StretchedBillBoard, rendererEmitterSettings: { speedFactor: 0.06, lengthFactor: 1 },
        behaviors: [
          new ColorOverLife(grad([[white, 0], [p.core, 0.15], [p.mid, 0.5], [p.edge, 1]], [[1, 0], [1, 0.5], [0, 1]])),
          new ApplyForce(new QV3(0, -1, 0), new ConstantValue(9)),
        ],
      });
      aim(s, new THREE.Vector3(0, 0.9, 0), new THREE.Vector3(0.5, 0.85, 0));
      return { systems: [s] };
    }
    case 'embers': {
      const s = new ParticleSystem({
        duration: 4, looping: true, worldSpace: true, prewarm: m === 1, // prewarm steps synchronously; too slow at high counts
        shape: new ConeEmitter({ radius: 0.9, angle: 0.3 }),
        startLife: new IntervalValue(2.5, 5), startSpeed: new IntervalValue(0.3, 1.1),
        startSize: new IntervalValue(0.035, 0.09), startColor: WHITE, emissionOverTime: new ConstantValue(130 * m),
        material: material(true), ...atlas, startTileIndex: tiles(TILE.glow, TILE.starSoft),
        behaviors: [
          new ColorOverLife(grad([[p.core, 0], [p.mid, 0.3], [p.edge, 1]], [[0, 0], [1, 0.1], [0.9, 0.6], [0, 1]])),
          new ApplyForce(new QV3(0, 1, 0), new ConstantValue(0.35)),
          new Noise(new ConstantValue(0.8), new ConstantValue(0.5)),
        ],
      });
      aim(s, ANCHOR, UP);
      return { systems: [s] };
    }
    case 'dust': {
      const s = new ParticleSystem({
        duration: 5, looping: true, worldSpace: true, prewarm: m === 1, // prewarm steps synchronously; too slow at high counts
        shape: new SphereEmitter({ radius: 1.4, thickness: 1 }),
        startLife: new IntervalValue(3, 6), startSpeed: new IntervalValue(0, 0.15),
        startSize: new IntervalValue(0.04, 0.12), startRotation: new IntervalValue(0, Math.PI * 2),
        startColor: WHITE, emissionOverTime: new ConstantValue(650 * m),
        material: material(true), ...atlas, startTileIndex: tiles(TILE.starSoft, TILE.star4),
        behaviors: [
          new ColorOverLife(grad([[p.core, 0], [p.mid, 0.5], [p.edge, 1]], [[0, 0], [1, 0.2], [0.2, 0.45], [1, 0.7], [0, 1]])),
          new OrbitOverLife(new ConstantValue(0.5), new QV3(0, 1, 0)),
          new Noise(new ConstantValue(1.3), new ConstantValue(0.25)),
        ],
      });
      s.emitter.position.set(0, 1.2, 0);
      return { systems: [s] };
    }
    case 'stream': {
      const dir = STREAM_TO.clone().sub(STREAM_FROM);
      const len = dir.length();
      const speed = 4;
      const life = len / speed;
      const ribbons = new ParticleSystem({
        duration: 1, looping: true, worldSpace: true,
        shape: new ConeEmitter({ radius: 0.09, thickness: 0.3, angle: 0.01 }),
        startLife: new ConstantValue(life), startSpeed: new ConstantValue(speed),
        startSize: new IntervalValue(0.03, 0.08), startColor: WHITE, emissionOverTime: new ConstantValue(Math.min(26 * m, 400)),
        material: material(true, '/particles/kenney/trace_01.png'),
        renderMode: RenderMode.Trail,
        rendererEmitterSettings: { startLength: new ConstantValue(34), followLocalOrigin: false },
        behaviors: [
          new ColorOverLife(grad([[p.core, 0], [p.mid, 0.4], [p.edge, 1]], [[0, 0], [1, 0.1], [1, 0.7], [0, 1]])),
          new Noise(new ConstantValue(1.2), new ConstantValue(0.35)),
        ],
      });
      aim(ribbons, STREAM_FROM, dir);
      const motes = new ParticleSystem({
        duration: 1, looping: true, worldSpace: true,
        shape: new ConeEmitter({ radius: 0.12, thickness: 1, angle: 0.03 }),
        startLife: new IntervalValue(life * 0.8, life), startSpeed: new IntervalValue(speed * 0.8, speed * 1.1),
        startSize: new IntervalValue(0.04, 0.12), startColor: WHITE, emissionOverTime: new ConstantValue(500 * m),
        material: material(true), ...atlas, startTileIndex: tiles(TILE.glow, TILE.starSoft),
        behaviors: [
          new ColorOverLife(grad([[white, 0], [p.mid, 0.4], [p.edge, 1]], [[0, 0], [1, 0.1], [0.8, 0.7], [0, 1]])),
          new Noise(new ConstantValue(2.5), new ConstantValue(0.08)),
        ],
      });
      aim(motes, STREAM_FROM, dir);
      return { systems: [ribbons, motes] };
    }
    case 'burst': {
      const burst = (count: number) => [{ time: 0, count: new ConstantValue(count), cycle: 1, interval: 0.01, probability: 1 }];
      const flash = new ParticleSystem({
        duration: 0.5, looping: false, worldSpace: true, shape: new PointEmitter(),
        startLife: new ConstantValue(0.3), startSpeed: new ConstantValue(0), startSize: new ConstantValue(3.2),
        startColor: WHITE, emissionOverTime: new ConstantValue(0), emissionBursts: burst(1),
        material: material(true, '/particles/kenney/flare_01.png'),
        behaviors: [
          new ColorOverLife(grad([[white, 0], [p.core, 0.4], [p.mid, 1]], [[1, 0], [0, 1]])),
          new SizeOverLife(curve(0.3, 1.1, 1.2, 1.3)),
        ],
      });
      const ring = new ParticleSystem({
        duration: 0.5, looping: false, worldSpace: true, shape: new PointEmitter(),
        startLife: new ConstantValue(0.45), startSpeed: new ConstantValue(0), startSize: new ConstantValue(3.0),
        startColor: WHITE, emissionOverTime: new ConstantValue(0), emissionBursts: burst(1),
        material: material(true, '/particles/kenney/circle_02.png'),
        behaviors: [
          new ColorOverLife(grad([[p.core, 0], [p.mid, 0.5], [p.edge, 1]], [[0.9, 0], [0, 1]])),
          new SizeOverLife(curve(0.1, 0.8, 0.95, 1)),
        ],
      });
      const streaks = new ParticleSystem({
        duration: 0.5, looping: false, worldSpace: true, shape: new SphereEmitter({ radius: 0.05, thickness: 1 }),
        startLife: new IntervalValue(0.3, 0.7), startSpeed: new IntervalValue(3, 10),
        startSize: new IntervalValue(0.06, 0.13), startColor: WHITE, emissionOverTime: new ConstantValue(0),
        emissionBursts: burst(Math.round(160 * m)),
        material: material(true), ...atlas, startTileIndex: new ConstantValue(TILE.glow),
        renderMode: RenderMode.StretchedBillBoard, rendererEmitterSettings: { speedFactor: 0.05, lengthFactor: 1 },
        behaviors: [
          new ColorOverLife(grad([[white, 0], [p.mid, 0.3], [p.edge, 1]], [[1, 0], [1, 0.4], [0, 1]])),
          new ApplyForce(new QV3(0, -1, 0), new ConstantValue(3)),
        ],
      });
      const stars = new ParticleSystem({
        duration: 0.5, looping: false, worldSpace: true, shape: new SphereEmitter({ radius: 0.15, thickness: 1 }),
        startLife: new IntervalValue(0.6, 1.2), startSpeed: new IntervalValue(0.6, 2.6),
        startSize: new IntervalValue(0.2, 0.5), startRotation: new IntervalValue(0, 6.28), startColor: WHITE,
        emissionOverTime: new ConstantValue(0), emissionBursts: burst(Math.round(40 * m)),
        material: material(true), ...atlas, startTileIndex: tiles(TILE.star4, TILE.star8),
        behaviors: [
          new ColorOverLife(grad([[white, 0], [p.core, 0.3], [p.mid, 1]], [[1, 0], [1, 0.5], [0, 1]])),
          new SizeOverLife(curve(1, 1, 0.6, 0)),
          new RotationOverLife(new IntervalValue(-3, 3)),
        ],
      });
      for (const s of [flash, ring, streaks, stars]) s.emitter.position.copy(BURST_AT);
      return { systems: [flash, ring, streaks, stars], oneShot: true };
    }
  }
}

function create(effect: EffectId, ctx: Ctx): Instance {
  const batch = new BatchedRenderer();
  ctx.scene.add(batch);
  const { systems, oneShot } = build(effect, ctx.palette, ctx.mult);
  for (const s of systems) {
    batch.addSystem(s);
    ctx.scene.add(s.emitter);
  }
  let last = -1e9;
  return {
    update(dt, time) {
      if (oneShot && time - last > RETRIGGER) {
        last = time;
        for (const s of systems) s.restart();
      }
      batch.update(dt);
    },
    count: () => systems.reduce((n, s) => n + s.particleNum, 0),
    trigger() {
      last = -1e9;
    },
    dispose() {
      for (const s of systems) {
        batch.deleteSystem(s);
        ctx.scene.remove(s.emitter);
        (s.material as THREE.Material).dispose();
        s.dispose();
      }
      for (const b of batch.batches) {
        b.geometry.dispose();
        (b.material as THREE.Material).dispose();
      }
      ctx.scene.remove(batch);
    },
  };
}

export const quarks: Technique = {
  id: 'quarks',
  label: 'three.quarks',
  blurb:
    'Library (MIT). Unity-Shuriken-style emitters and behaviours simulated on the CPU, drawn as instanced batches: billboards, velocity-stretched billboards, ribbon trails, atlas tiles. Each effect here is 1 to 4 layered emitters.',
  effects: ['fire', 'smoke', 'sparks', 'embers', 'dust', 'stream', 'burst'],
  mults: [1, 5, 25, 100],
  backend: 'webgl',
  create,
};
