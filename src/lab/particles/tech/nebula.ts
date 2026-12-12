import * as THREE from 'three';
import System, {
  Alpha, Color, CurlNoise, Emitter, Force, Life, PointZone, Position, RadialVelocity, Radius, RandomDrift, Rate,
  Scale, Span, SphereZone, SpriteRenderer, Texture, Vector3D, Vortex, Attraction,
} from 'three-nebula';
import { ANCHOR, BURST_AT, Ctx, EffectId, Instance, Palette, STREAM_FROM, STREAM_TO, Technique, loadTexture } from '../types';
import { RETRIGGER } from '../presets';

// three-nebula's defaults (speeds, forces, radii) assume a scene where one
// unit is about a centimetre, so the whole system lives in a 0.01-scale group
// and everything below is authored in centimetres.
const CM = 100;
const K = '/particles/kenney/';
// nebula copies its colour straight into material.color (linear working space),
// so hand it the linear components rather than the sRGB hex.
const hex = (c: THREE.Color) =>
  '#' + [c.r, c.g, c.b].map((v) => Math.round(THREE.MathUtils.clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
const tex = (file: string, additive = true) =>
  new Texture(THREE, loadTexture(K + file), {
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: false,
    transparent: true,
  });
const up = new Vector3D(0, 1, 0);

interface Built {
  emitters: Emitter[];
  oneShot?: boolean;
}

function build(effect: EffectId, p: Palette, m: number): Built {
  const at = (v: THREE.Vector3) => ({ x: v.x * CM, y: v.y * CM, z: v.z * CM });
  const e = () => new Emitter();
  switch (effect) {
    case 'fire': {
      const flames = e()
        .setRate(new Rate(new Span(3 * m, 5 * m), 0.04))
        .setInitializers([
          new Position(new SphereZone(0, 0, 0, 22)), new Life(0.5, 1.0), new Radius(70, 110),
          tex('flame_02.png'), new RadialVelocity(new Span(220, 360), up, 8),
        ])
        .setBehaviours([
          new Alpha(0.45, 0), new Scale(1, 0.3), new Color(hex(p.mid), hex(p.edge)),
          new RandomDrift(12, 4, 12, 0.05),
        ])
        .setPosition(at(ANCHOR.clone().setY(0.3)));
      const core = e()
        .setRate(new Rate(new Span(1 * m, 2 * m), 0.05))
        .setInitializers([
          new Position(new SphereZone(0, 0, 0, 10)), new Life(0.3, 0.5), new Radius(45, 65),
          tex('circle_05.png'), new RadialVelocity(new Span(60, 110), up, 5),
        ])
        .setBehaviours([new Alpha(0.5, 0), new Scale(1, 0.4), new Color(hex(p.core), hex(p.mid))])
        .setPosition(at(ANCHOR.clone().setY(0.3)));
      return { emitters: [flames, core] };
    }
    case 'smoke': {
      const tint = p.mid.clone().lerp(new THREE.Color('#ffffff'), 0.6);
      const s = e()
        .setRate(new Rate(new Span(1 * m, 2 * m), 0.06))
        .setInitializers([
          new Position(new SphereZone(0, 0, 0, 20)), new Life(2.2, 3.6), new Radius(60, 90),
          tex('smoke_05.png', false), new RadialVelocity(new Span(50, 100), up, 10),
        ])
        .setBehaviours([
          new Alpha(0.45, 0), new Scale(0.6, 2.4), new Color(hex(tint), '#a39eb6'), new RandomDrift(6, 2, 6, 0.1),
        ])
        .setPosition(at(ANCHOR.clone().setY(0.3)));
      return { emitters: [s] };
    }
    case 'sparks': {
      const s = e()
        .setRate(new Rate(new Span(8 * m, 12 * m), 0.04))
        .setInitializers([
          new Position(new PointZone(0, 0, 0)), new Life(0.35, 0.9), new Radius(5, 10), tex('circle_05.png'),
          new RadialVelocity(new Span(300, 800), new Vector3D(0.5, 0.85, 0), 28),
        ])
        .setBehaviours([new Alpha(1, 0), new Color(hex(p.core), hex(p.edge)), new Force(0, -9, 0)])
        .setPosition({ x: 0, y: 90, z: 0 });
      return { emitters: [s] };
    }
    case 'embers': {
      const s = e()
        .setRate(new Rate(new Span(4 * m, 7 * m), 0.04))
        .setInitializers([
          new Position(new SphereZone(0, 0, 0, 90)), new Life(2.5, 5), new Radius(5, 11), tex('circle_05.png'),
          new RadialVelocity(new Span(30, 110), up, 20),
        ])
        .setBehaviours([
          new Alpha(1, 0), new Color(hex(p.core), hex(p.edge)), new RandomDrift(30, 10, 30, 0.05),
          new Force(0, 0.4, 0),
        ])
        .setPosition(at(ANCHOR));
      return { emitters: [s] };
    }
    case 'dust': {
      const s = e()
        .setRate(new Rate(new Span(20 * m, 30 * m), 0.04))
        .setInitializers([
          new Position(new SphereZone(0, 0, 0, 150)), new Life(3, 6), new Radius(5, 14), tex('star_06.png'),
          new RadialVelocity(new Span(0, 15), up, 180),
        ])
        .setBehaviours([
          new Alpha(1, 0), new Color(hex(p.core), hex(p.mid)), new CurlNoise(0.012, 40),
          new Vortex(new Vector3D(0, 0, 0), up, 40, 0, 1),
        ])
        .setPosition({ x: 0, y: 120, z: 0 });
      return { emitters: [s] };
    }
    case 'stream': {
      const dir = STREAM_TO.clone().sub(STREAM_FROM).normalize();
      const to = STREAM_TO.clone().multiplyScalar(CM);
      const mid = STREAM_FROM.clone().add(STREAM_TO).multiplyScalar(CM / 2);
      const s = e()
        .setRate(new Rate(new Span(18 * m, 24 * m), 0.03))
        .setInitializers([
          new Position(new SphereZone(0, 0, 0, 8)), new Life(0.8, 1.0), new Radius(6, 14), tex('circle_05.png'),
          new RadialVelocity(new Span(330, 400), new Vector3D(dir.x, dir.y, dir.z), 6),
        ])
        .setBehaviours([
          new Alpha(1, 0), new Color(hex(p.core), hex(p.edge)), new Scale(1, 0.4),
          // behaviours work in system space, not relative to the emitter
          new Vortex(new Vector3D(mid.x, mid.y, mid.z), new Vector3D(dir.x, dir.y, dir.z), 150, 0, 1),
          new Attraction(new Vector3D(to.x, to.y, to.z), 12, 500),
        ])
        .setPosition(at(STREAM_FROM));
      return { emitters: [s] };
    }
    case 'burst': {
      const n = Math.round(60 * m);
      const flash = e()
        .setRate(new Rate(1, 0.01))
        .setInitializers([new Position(new PointZone(0, 0, 0)), new Life(0.3), new Radius(170), tex('flare_01.png')])
        .setBehaviours([new Alpha(1, 0), new Scale(0.4, 1.3), new Color(hex(p.core), hex(p.edge))])
        .setPosition(at(BURST_AT));
      const ring = e()
        .setRate(new Rate(1, 0.01))
        .setInitializers([new Position(new PointZone(0, 0, 0)), new Life(0.45), new Radius(150), tex('circle_02.png')])
        .setBehaviours([new Alpha(0.9, 0), new Scale(0.15, 1.1), new Color(hex(p.core), hex(p.edge))])
        .setPosition(at(BURST_AT));
      const stars = e()
        .setRate(new Rate(n, 0.01))
        .setInitializers([
          new Position(new SphereZone(0, 0, 0, 10)), new Life(0.5, 1.1), new Radius(10, 26), tex('star_06.png'),
          new RadialVelocity(new Span(80, 600), up, 180),
        ])
        .setBehaviours([new Alpha(1, 0), new Scale(1, 0.2), new Color(hex(p.core), hex(p.edge)), new Force(0, -3, 0)])
        .setPosition(at(BURST_AT));
      return { emitters: [flash, ring, stars], oneShot: true };
    }
  }
}

function create(effect: EffectId, ctx: Ctx): Instance {
  const group = new THREE.Group();
  group.scale.setScalar(1 / CM);
  ctx.scene.add(group);
  const system = new System();
  system.addRenderer(new SpriteRenderer(group, THREE));
  const { emitters, oneShot } = build(effect, ctx.palette, ctx.mult);
  // stream damping off so particles keep their speed to the target
  for (const em of emitters) {
    em.damping = effect === 'stream' ? 0 : em.damping;
    system.addEmitter(em);
    if (!oneShot) em.emit();
  }
  let last = -1e9;
  return {
    update(dt, time) {
      if (oneShot && time - last > RETRIGGER) {
        last = time;
        for (const em of emitters) em.emit('once');
      }
      if (dt > 0) system.update(dt);
    },
    count: () => system.getCount(),
    trigger() {
      last = -1e9;
    },
    dispose() {
      system.destroy();
      ctx.scene.remove(group);
    },
  };
}

export const nebula: Technique = {
  id: 'nebula',
  label: 'three-nebula',
  blurb:
    'Library (MIT). Emitter + initializers + behaviours simulated on the CPU; drawn here with its SpriteRenderer, which makes one THREE.Sprite (one draw call) per particle. Has a JSON format and a desktop editor.',
  effects: ['fire', 'smoke', 'sparks', 'embers', 'dust', 'stream', 'burst'],
  mults: [1, 5, 25],
  backend: 'webgl',
  create,
};
