// Headless rules test for /lab/fists/. Run: npx esbuild scripts/fists-sim.mjs --bundle --platform=node --format=esm --outfile=/tmp/fists-sim.mjs && node /tmp/fists-sim.mjs
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { renameUal2Clip } from '../src/lab/animsets/retarget';
import { buildClipSet, Fighter, mirror, DIRS } from '../src/lab/fists/fighter';
import { FistAI } from '../src/lab/fists/ai';
import { TUNINGS, AI_LEVELS } from '../src/lab/fists/tuning';

let clock = 0;
Object.defineProperty(globalThis, 'performance', { value: { now: () => clock }, configurable: true });
globalThis.ProgressEvent ??= class {};

const parse = (path, base) => new Promise((res, rej) => {
  const buf = fs.readFileSync(path);
  const loader = new GLTFLoader();
  if (path.endsWith('.gltf')) {
    const json = JSON.parse(buf.toString());
    for (const b of json.buffers) b.uri = 'data:application/octet-stream;base64,' + fs.readFileSync(base + b.uri).toString('base64');
    for (const i of json.images ?? []) delete i.uri, (i.bufferView = undefined);
    json.images = [];
    json.textures = [];
    for (const m of json.materials ?? []) if (m.pbrMetallicRoughness) delete m.pbrMetallicRoughness.baseColorTexture;
    loader.parse(JSON.stringify(json), '', res, rej);
  } else loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', res, rej);
});
const g1 = await parse('public/models/AnimationLibrary_Godot_Standard.gltf', 'public/models/');
const g2 = await parse('public/animsets/ual2/UAL2_Standard.glb');
const clips = [...g1.animations];
const names = new Set(clips.map((c) => c.name));
for (const c of g2.animations) if (!names.has(c.name)) clips.push(renameUal2Clip(c));
const set = buildClipSet(clips);

let T = TUNINGS[0];
function pair() {
  const a = new Fighter(SkeletonUtils.clone(g1.scene), set, T, 0xffffff);
  const b = new Fighter(SkeletonUtils.clone(g1.scene), set, T, 0xff0000);
  a.foe = b;
  b.foe = a;
  a.reset(0, -0.85, 0);
  b.reset(0, 0.85, Math.PI);
  const events = [];
  a.emit = b.emit = (e) => events.push(e);
  return { a, b, events };
}
const DT = 1 / 120;
function run(p, ms, each) {
  for (let t = 0; t < ms; t += DT * 1000) {
    clock += DT * 1000;
    each?.(t);
    p.a.update(DT);
    p.b.update(DT);
  }
}
let pass = 0;
let fail = 0;
function check(name, cond, extra = '') {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
}
// the player's input path: press, drag to a lane, release after `held` ms of charge
function throwNow(f, lane, held = 0) {
  f.pressAttack();
  f.aimAttack(lane);
  f.chargeT = held;
  f.releaseAttack();
}
const types = (ev) => ev.map((e) => e.type).filter((t) => t !== 'swing' && t !== 'blockWhiff');

for (T of TUNINGS) {
  console.log(`\n== tuning ${T.id} ==`);
  const impactMs = T.lightStartup;
  // block pressed so that the attack lands when the block window is `age` ms old
  const blockAt = (age) => impactMs - T.blockStartup - age;
  const tryBlock = (lane, age) => {
    const p = pair();
    let done = false;
    throwNow(p.a, 'left');
    run(p, 1500, (t) => {
      if (!done && t >= blockAt(age)) {
        done = true;
        p.b.pressBlock(lane);
      }
    });
    return p;
  };
  for (const lane of DIRS) {
    const p = pair();
    throwNow(p.a, lane);
    let hitAt = -1;
    run(p, 1500, (t) => { if (hitAt < 0 && p.events.some((e) => e.type === 'hit')) hitAt = t; });
    check(`light ${lane} on an idle foe lands near its startup`, Math.abs(hitAt - impactMs) < 30, `(${hitAt.toFixed(0)} ms, startup ${impactMs})`);
  }
  let p = tryBlock(mirror('left'), (T.parryMs + T.blockActive) / 2);
  check('block in the same lane mid-window stops it', types(p.events).join() === 'block', types(p.events).join());
  p = tryBlock(mirror('left'), T.parryMs / 2);
  check('block thrown just before impact is a parry', types(p.events).join() === 'parry' && p.a.hp === 100 && p.b.hp === 100, types(p.events).join());
  p = tryBlock('left', (T.parryMs + T.blockActive) / 2);
  check("block in the attacker's own-frame lane name (wrong lane) does not stop it", types(p.events).join() === 'hit', types(p.events).join());
  p = tryBlock('top', (T.parryMs + T.blockActive) / 2);
  check('block in another lane does not stop it', types(p.events).join() === 'hit', types(p.events).join());
  p = tryBlock(mirror('left'), T.blockActive + 80);
  check('block thrown too early has already closed', types(p.events).join() === 'hit', types(p.events).join());
  p = tryBlock(mirror('left'), -30);
  check('block thrown too late (still rising) does not stop it', types(p.events).join() === 'hit', types(p.events).join());

  // nothing persists
  p = tryBlock(mirror('left'), 150);
  run(p, 800);
  check('after the exchange both lanes are empty and nobody holds a guard', p.a.attack === null && p.b.blk === null && p.a.state === 'idle' && p.b.state === 'idle' && !('guard' in p.b) && !('stance' in p.b));

  // clash and trade
  p = pair();
  throwNow(p.a, 'left');
  throwNow(p.b, 'right');
  run(p, 1200);
  check('two punches down the same lane at the same time clash', types(p.events)[0] === 'clash' && p.a.hp === 100 && p.b.hp === 100, types(p.events).join());
  p = pair();
  throwNow(p.a, 'left');
  throwNow(p.b, 'left');
  run(p, 1200);
  check('simultaneous punches in different lanes trade', p.a.hp < 100 && p.b.hp < 100, types(p.events).join());
  p = pair();
  throwNow(p.a, 'top');
  run(p, T.lightStartup - 60);
  throwNow(p.b, 'top');
  run(p, 1200);
  check('a punch thrown into a lane the opponent is already striking down, too late to meet it, gets hit (no clash)', !types(p.events).includes('clash') && p.b.hp < 100, types(p.events).join());

  // charge, drag, release
  p = pair();
  p.a.pressAttack();
  run(p, 400);
  check('charging takes no lane: nothing to block or clash with yet', p.a.state === 'charge' && p.a.attack === null && p.a.impactIn() === Infinity);
  p.a.releaseAttack();
  run(p, 800);
  check('releasing with the marker still in the centre cancels', p.a.state === 'idle' && types(p.events).join() === 'feint' && p.b.hp === 100, types(p.events).join());
  p = pair();
  p.a.pressAttack();
  p.a.aimAttack('left');
  run(p, 60);
  p.a.aimAttack(null);
  p.a.releaseAttack();
  run(p, 800);
  check('dragging back to the centre before release cancels too', p.b.hp === 100 && types(p.events).join() === 'feint', types(p.events).join());
  p = pair();
  p.a.pressAttack();
  run(p, T.holdMs - 100);
  p.a.aimAttack('right');
  run(p, 150);
  p.a.releaseAttack();
  check('charge in the centre, then drag: the release throws into the dragged lane, a kick once held past holdMs', p.a.attack?.heavy === true && p.a.attack.lane === 'right');
  run(p, 2000);
  p = pair();
  p.a.pressAttack();
  p.a.aimAttack('right');
  run(p, 60);
  p.a.releaseAttack();
  run(p, 1200);
  const hook = p.events.find((e) => e.type === 'hit');
  check('a quick drag-and-release is a punch (hook on the right lane)', hook && !hook.heavy && hook.move === 'Hook', hook ? hook.move : 'no hit');
  const kickAt = (held) => {
    const q = pair();
    throwNow(q.a, 'top', held);
    let at = -1;
    run(q, 2500, (t) => { if (at < 0 && q.events.some((e) => e.type === 'hit')) at = t; });
    return { at, dmg: q.events.find((e) => e.type === 'hit')?.damage ?? 0 };
  };
  const k1 = kickAt(T.holdMs + 10);
  const k2 = kickAt(T.chargeFull + 200);
  check('a longer charge flies faster after release and hits harder', k2.at < k1.at && k2.dmg > k1.dmg && k2.at >= T.kickFlight - 20, `(${k1.at.toFixed(0)} ms ${k1.dmg} dmg vs ${k2.at.toFixed(0)} ms ${k2.dmg} dmg)`);
  p = pair();
  throwNow(p.a, 'left');
  run(p, 2000, () => {
    if (p.a.attack?.phase === 'recover' && !p.a.queuedDone) {
      p.a.queuedDone = true;
      p.a.pressAttack();
      p.a.aimAttack('right');
    }
  });
  p.a.releaseAttack();
  run(p, 2000);
  check('a charge pressed during recovery keeps charging and comes out as a kick', p.events.some((e) => e.type === 'hit' && e.heavy && e.who === p.a), types(p.events).join());

  // feint
  p = pair();
  throwNow(p.a, 'left', T.holdMs + 40);
  run(p, 150);
  const fe = p.a.pressBlock('top');
  run(p, 1200);
  check('right click during a kick wind-up feints into a block', fe && types(p.events)[0] === 'feint' && p.b.hp === 100, types(p.events).join());

  // grab
  p = pair();
  p.b.pressBlock('top');
  p.a.pressGrab();
  run(p, T.grabStartup + T.grabHold + 200);
  check('grab beats a raised block and ends in a throw', types(p.events).join() === 'grab,throw' && p.b.state === 'down', types(p.events).join());
  p = pair();
  throwNow(p.b, 'top');
  run(p, 50);
  p.a.pressGrab();
  run(p, 1200);
  check('a strike beats a grab', p.events.some((e) => e.type === 'hit' && e.who === p.b) && !p.events.some((e) => e.type === 'throw'), types(p.events).join());
  p = pair();
  p.a.pressGrab();
  let teched = false;
  run(p, T.grabStartup + T.grabHold + 200, () => { if (!teched && p.b.state === 'held' && p.b.stateT > 80) (teched = true), p.b.pressGrab(); });
  check('pressing grab early while held breaks it', types(p.events).includes('grab') && p.events.some((e) => e.type === 'grab' && e.result === 'broken') && p.b.hp === 100, types(p.events).join());
  p = pair();
  p.a.pressGrab();
  let kneed = false;
  run(p, T.grabStartup + T.grabHold, () => { if (!kneed && p.a.state === 'grab' && p.a.grabPhase === 'hold') (kneed = true), p.a.pressAttack(); });
  check('left click while holding is a knee', p.events.some((e) => e.type === 'knee') && p.b.hp === 100 - T.kneeDamage, types(p.events).join());

  // dodge and counter
  p = pair();
  throwNow(p.a, 'left');
  let dodged = false;
  let countered = false;
  run(p, 1600, (t) => {
    if (!dodged && t >= impactMs - 140) (dodged = true), p.b.dodge(new THREE.Vector3(1, 0, 0));
    if (!countered && p.b.counterReady && p.b.state === 'idle') (countered = true), throwNow(p.b, 'top');
  });
  const ctr = p.events.find((e) => e.type === 'hit' && e.who === p.b);
  check('a dodge timed into a strike slips it and opens a faster counter', types(p.events).includes('slip') && ctr?.counter && ctr.damage === Math.round(T.lightDamage * T.counterMul), types(p.events).join());

  // vedic bolt
  p = pair();
  p.a.setTradition('vedic');
  p.a.focus = 100;
  p.a.castArt('right');
  let blocked = false;
  run(p, 1500, () => {
    const b = p.a.bolts[0];
    if (!blocked && b && p.a.boltImpactIn(b) < 180) (blocked = true), p.b.pressBlock(mirror('right'));
  });
  check('the Vedic bolt is blocked in its lane like a strike', p.events.some((e) => e.type === 'bolt' && (e.result === 'block' || e.result === 'parry')), types(p.events).join());
}

// ---------- AI on the same rules ----------
T = TUNINGS[0];
console.log('\n== AI ==');
for (const lvl of AI_LEVELS) {
  // a scripted player that throws punches into random lanes; how often does the AI stop them, and in which lane?
  const p = pair();
  const ai = new FistAI(p.b, lvl);
  ai.passive = true;
  let next = 0;
  let thrown = 0;
  let kick = false;
  run(p, 120000, (t) => {
    p.a.hp = p.b.hp = 100;
    if (t >= next && p.a.state === 'idle') {
      kick = Math.random() < 0.3;
      throwNow(p.a, DIRS[Math.floor(Math.random() * 3)], kick ? T.holdMs + 100 : 0);
      thrown++;
      next = t + 1600;
    }
    ai.update(DT);
    p.a.pos.set(0, 0, -0.85);
    p.b.pos.set(0, 0, 0.85);
  });
  const c = (k) => p.events.filter((e) => e.type === k && (e.who === p.a || e.who === p.b)).length;
  const blocks = p.events.filter((e) => e.type === 'block').length;
  const parries = p.events.filter((e) => e.type === 'parry').length;
  const hits = p.events.filter((e) => e.type === 'hit' && e.who === p.a).length;
  console.log(`  ${lvl.label.padEnd(8)} vs ${thrown} random-lane strikes (30% kicks): blocked ${blocks}, parried ${parries}, hit ${hits}, slipped ${c('slip')}`);
  check(`${lvl.label} AI stops some (more at higher levels) but not all strikes through lane-timed blocks`, blocks + parries > thrown * { novice: 0.1, fighter: 0.2, master: 0.4 }[lvl.id] && hits > thrown * 0.05);
}
for (const lvl of AI_LEVELS) {
  let rounds = 0;
  let stuck = 0;
  const seen = new Set();
  const p = pair();
  const A = new FistAI(p.a, AI_LEVELS[1]);
  const B = new FistAI(p.b, lvl);
  p.a.setTradition('kabbalah');
  p.b.setTradition('vedic');
  let since = 0;
  let lastState = '';
  run(p, 300000, () => {
    A.update(DT);
    B.update(DT);
    const d = p.b.pos.clone().sub(p.a.pos);
    const dl = d.length();
    if (dl < 1.1 && dl > 1e-4 && p.a.state !== 'held' && p.b.state !== 'held') {
      d.multiplyScalar((1.1 - dl) / dl / 2);
      p.b.pos.add(d);
      p.a.pos.sub(d);
    }
    for (const f of [p.a, p.b]) if (f.pos.length() > 8) f.pos.setLength(8);
    for (const e of p.events.splice(0)) seen.add(e.type === 'grab' ? `grab:${e.result}` : e.type === 'bolt' ? `bolt:${e.result}` : e.type);
    const s = p.a.state + p.b.state;
    since = s === lastState && s !== 'idleidle' && s !== 'blockidle' && s !== 'idleblock' ? since + DT : 0;
    lastState = s;
    if (since > 4) stuck++, (since = 0);
    if (p.a.dead || p.b.dead) {
      rounds++;
      p.a.reset(0, -1.9, 0);
      p.b.reset(0, 1.9, Math.PI);
    }
  });
  console.log(`  Fighter vs ${lvl.label}: ${rounds} KOs in 300 s; events seen: ${[...seen].sort().join(' ')}`);
  check(`AI vs AI (${lvl.label}) finishes rounds and never sits in one state for 4 s`, rounds >= 3 && stuck === 0, `stuck ${stuck}`);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
