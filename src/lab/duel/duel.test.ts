// Deterministic scripted verification suite for the 3-lane duel model & magic imbues.
// Run with: npx esbuild src/lab/duel/duel.test.ts --bundle --platform=node --format=esm --packages=external | node --input-type=module
import * as THREE from 'three';

const assert = {
  ok(cond: unknown, msg = 'assertion failed'): void {
    if (!cond) throw new Error(msg);
  },
  equal<T>(actual: T, expected: T, msg?: string): void {
    if (actual !== expected) throw new Error(msg ?? `expected ${String(expected)}, got ${String(actual)}`);
  },
};
import { DuelAI } from './ai';
import { buildDummyClipSet, DIRS, Fighter, mirror, type Dir, type DuelEvent } from './fighter';
import { IMBUE_HOLD_MS, TRADITIONS } from './traditions';
import { AI_LEVELS, TUNINGS, type Tuning } from './tuning';

const DT = 1 / 60;

function makePair(tuning: Tuning = TUNINGS[0], dist = 2.0) {
  const clips = buildDummyClipSet();
  const a = new Fighter(new THREE.Group(), new THREE.Group(), clips, tuning, 0xffffff);
  const b = new Fighter(new THREE.Group(), new THREE.Group(), clips, tuning, 0xff0000);
  a.foe = b;
  b.foe = a;
  a.reset(0, -dist / 2, 0);
  b.reset(0, dist / 2, Math.PI);
  const events: DuelEvent[] = [];
  a.emit = b.emit = (e) => events.push(e);
  return { a, b, events };
}

function stepMs(ms: number, a: Fighter, b: Fighter, ai?: DuelAI): void {
  const steps = Math.ceil(ms / (DT * 1000));
  const h = ms / 1000 / steps;
  for (let i = 0; i < steps; i++) {
    ai?.update(h);
    a.update(h);
    b.update(h);
  }
}

const results: string[] = [];
function test(name: string, fn: () => void): void {
  fn();
  results.push(`PASS: ${name}`);
}

// 1. Transient lane occupancy (no standing guard)
test('Transient lanes: empty at idle, occupied only during flight/block, empty on recover', () => {
  const { a, b } = makePair();
  assert.equal(a.activeAttackLane(), null);
  assert.equal(a.activeBlockLane(), null);
  assert.equal(b.activeAttackLane(), null);
  assert.equal(b.activeBlockLane(), null);

  // Light attack occupies 'left' during windup/strike, empties on recover
  a.pressAttack('left');
  stepMs(50, a, b);
  a.releaseAttack();
  assert.equal(a.activeAttackLane(), 'left');
  stepMs(500, a, b); // past impact -> recover
  assert.equal(a.activeAttackLane(), null);

  // Discrete block occupies 'top' only for blockActiveMs, then empties in recover
  b.reset(0, 1.0, Math.PI);
  assert.equal(b.throwBlock('top'), 'block');
  assert.equal(b.activeBlockLane(), 'top');
  stepMs(b.T.blockActiveMs + 20, a, b);
  assert.equal(b.activeBlockLane(), null);
  stepMs(b.T.blockRecoverMs + 20, a, b);
  assert.equal(b.state, 'idle');
});

// 2. Timed Block: right lane+time stops attack; wrong lane or too early lets hit through
test('Timed block: stops same-lane attack in window; wrong lane & expired block fail', () => {
  // Same lane, inside blockActiveMs (before parryWindow)
  {
    const { a, b, events } = makePair();
    a.startAttack('left', false); // 500ms startup -> shared left = b's right
    stepMs(180, a, b); // impactIn ~320ms (> 260ms parryWindow, < 380ms blockActiveMs)
    assert.equal(b.throwBlock('right'), 'block');
    stepMs(400, a, b);
    assert.ok(events.some((e) => e.type === 'block'), 'expected block event');
    assert.equal(b.hp, 100, 'blocked light should deal 0 damage');
  }
  // Wrong lane -> hit lands
  {
    const { a, b, events } = makePair();
    a.startAttack('left', false);
    stepMs(180, a, b);
    b.throwBlock('top'); // wrong lane (needed 'right')
    stepMs(400, a, b);
    assert.ok(events.some((e) => e.type === 'hit'), 'wrong-lane block must let hit through');
    assert.ok(b.hp < 100);
  }
  // Too early -> block expires before impact, hit lands
  {
    const { a, b, events } = makePair();
    a.startAttack('top', true); // 800ms heavy
    b.throwBlock('top'); // active for 380ms -> expires long before 800ms impact
    stepMs(900, a, b);
    assert.ok(events.some((e) => e.type === 'hit'), 'expired block must let hit through');
    assert.ok(b.hp < 100);
  }
});

// 3. Timed Parry: matching lane inside parryWindow staggers attacker & grants mana/stamina
test('Timed parry: matching lane inside parryWindow parries, staggers attacker, restores mana', () => {
  const { a, b, events } = makePair();
  b.mana = 40;
  a.startAttack('right', true); // 800ms heavy -> shared right = b's left
  stepMs(600, a, b); // impactIn ~200ms <= 260ms parryWindow
  const res = b.throwBlock('left');
  assert.equal(res, 'parry', 'expected immediate timed parry');
  assert.ok(events.some((e) => e.type === 'parry'), 'expected parry event');
  assert.equal(a.state, 'stagger', 'parried attacker must be staggered');
  assert.equal(b.hp, 100, 'parry must take 0 damage');
  assert.ok(b.mana >= 65, 'parry must award +25 mana');

  // Counter tuning automatic riposte deals counterDamage
  const c = makePair(TUNINGS[2]); // Counter tuning
  c.a.startAttack('top', false);
  stepMs(200, c.a, c.b); // impactIn ~240ms <= 400ms parryWindow
  assert.equal(c.b.throwBlock('top'), 'parry');
  stepMs(250, c.a, c.b);
  assert.equal(c.a.hp, 100 - TUNINGS[2].counterDamage, 'Counter tuning riposte must deal counterDamage');
});

// 4. Same-lane Clash vs different-lane exchange
test('Same-lane clash: overlapping attacks in same shared lane clash with 0 damage', () => {
  const { a, b, events } = makePair();
  a.startAttack('left', false); // shared left
  stepMs(100, a, b);
  b.startAttack('right', false); // mirror('left') = 'right' -> same shared lane!
  stepMs(450, a, b);
  assert.ok(events.some((e) => e.type === 'clash'), 'expected same-lane clash');
  assert.equal(a.hp, 100);
  assert.equal(b.hp, 100);
  assert.equal(a.activeAttackLane(), null);
  assert.equal(b.activeAttackLane(), null);
});

// 5. Feint: cancel heavy windup, empty lane, refund half mana if imbued, follow with opposite-lane light
test('Feint: cancels heavy windup, empties lane, refunds half mana, chains into open-lane light', () => {
  const { a, b, events } = makePair();
  a.tradition = 'kabbalah';
  a.armImbue();
  a.pressAttack('top');
  stepMs(240, a, b); // past holdMs (190ms) -> heavy windup
  assert.equal(a.attack?.heavy, true);
  assert.ok(a.mana < 70 && a.mana >= 65, `expected mana ~65 after 35 cost + regen, got ${a.mana}`);
  assert.equal(a.feint(), true, 'feint must succeed during heavy windup');
  assert.equal(a.state, 'idle');
  assert.equal(a.activeAttackLane(), null);
  assert.ok(a.mana >= 82, 'feinting imbued heavy must refund half mana');
  assert.ok(events.some((e) => e.type === 'feint'));

  // Follow-up light in another lane lands cleanly
  a.pressAttack('left');
  stepMs(40, a, b);
  a.releaseAttack();
  stepMs(550, a, b);
  assert.ok(b.hp < 100, 'follow-up light after feint should land');
});

// 6. Guard Break: breaks active block, techs on simultaneous or CGB window, fails vs attack
test('Guard break: breaks block -> stagger, techs on CGB, fails into active attack', () => {
  // Break active block
  {
    const { a, b, events } = makePair(TUNINGS[0], 1.8);
    b.throwBlock('top');
    assert.equal(a.guardBreak(), true);
    stepMs(420, a, b);
    assert.ok(events.some((e) => e.type === 'gb' && e.result === 'break'), 'GB must break active block');
    assert.equal(b.state, 'stagger', 'broken defender must stagger');
  }
  // Counter Guard Break (tech) within cgbWindowMs
  {
    const { a, b, events } = makePair(TUNINGS[0], 1.8);
    a.guardBreak();
    stepMs(400, a, b); // b is now broken with gbVulnerableT > 0
    assert.ok(b.gbVulnerableT > 0);
    assert.equal(b.guardBreak(), true, 'CGB during vulnerability window must succeed');
    assert.ok(events.some((e) => e.type === 'gb' && e.result === 'tech'), 'expected GB tech');
    assert.equal(b.state, 'bounce');
  }
  // GB into active attack -> fail
  {
    const { a, b, events } = makePair(TUNINGS[0], 1.8);
    b.startAttack('top', true);
    a.guardBreak();
    stepMs(420, a, b);
    assert.ok(events.some((e) => e.type === 'gb' && e.result === 'fail'), 'GB into active attack must fail');
  }
});

// 7. Magic Imbues: Kabbalah (root/slow), Vedic (extended reach + burn), Daoist (stagger + follow dash)
test('Magic imbues: Kabbalah root/slow, Vedic extended reach & burn, Daoist stagger & jade dash', () => {
  // Holding imbue key arms imbue; insufficient mana cannot imbue
  {
    const { a, b } = makePair();
    a.mana = 10;
    a.setImbueHold(true);
    stepMs(IMBUE_HOLD_MS + 50, a, b);
    assert.equal(a.isImbued, false, 'should not imbue with insufficient mana');
    a.mana = 100;
    stepMs(IMBUE_HOLD_MS + 50, a, b);
    assert.equal(a.isImbued, true, 'holding imbue key with mana must arm imbue');
  }

  // Kabbalah: roots (prevents dodge/movement) and slows
  {
    const { a, b } = makePair();
    a.tradition = 'kabbalah';
    a.armImbue();
    a.startAttack('top', false);
    stepMs(550, a, b);
    assert.ok(b.rootT > 0.5, 'Kabbalah hit must root target');
    assert.ok(b.slowT > 1.5, 'Kabbalah hit must slow target');
    assert.equal(b.dodge(new THREE.Vector3(1, 0, 0)), false, 'rooted target cannot dodge');
  }

  // Vedic: extended reach (3.5m connects where normal whiffs!) + burn DoT
  {
    const normal = makePair(TUNINGS[0], 3.5);
    normal.a.startAttack('top', false);
    stepMs(550, normal.a, normal.b);
    assert.equal(normal.b.hp, 100, 'normal attack at 3.5m must whiff');

    const vedic = makePair(TUNINGS[0], 3.5);
    vedic.a.tradition = 'vedic';
    vedic.a.armImbue();
    vedic.a.startAttack('top', false);
    stepMs(550, vedic.a, vedic.b);
    assert.ok(vedic.b.hp < 100, 'Vedic imbued attack must connect at 3.5m');
    assert.ok(vedic.b.burnT > 2.5, 'Vedic hit must apply burn DoT');
    const hpAfterHit = vedic.b.hp;
    stepMs(1200, vedic.a, vedic.b);
    assert.ok(vedic.b.hp < hpAfterHit - 3, 'Vedic burn must tick damage over time');
  }

  // Daoist: staggers target + triggers automatic jade follow-up dash
  {
    const { a, b, events } = makePair();
    a.tradition = 'daoist';
    a.armImbue();
    a.startAttack('right', false);
    stepMs(540, a, b);
    assert.equal(b.state, 'stagger', 'Daoist hit must stagger target');
    assert.ok(events.some((e) => e.type === 'dodge' && e.who === a && e.jadeDash === true), 'Daoist hit must trigger jade follow-up dash');
  }

  // Parrying an imbued attack negates status and grants +30 mana
  {
    const { a, b, events } = makePair();
    a.tradition = 'kabbalah';
    a.armImbue();
    b.mana = 20;
    a.startAttack('top', true);
    stepMs(600, a, b);
    assert.equal(b.throwBlock('top'), 'parry');
    assert.equal(b.rootT, 0, 'parried Kabbalah strike must not root');
    assert.ok(b.mana >= 50, 'parrying imbued strike must award +30 mana');
    assert.ok(events.some((e) => e.type === 'parry' && e.counterImbue === true));
  }
});

// 8. AI direction reading & mixing
test('DuelAI: mixes attack directions across bouts and adapts away from player-blocked lane', () => {
  const { a: player, b: foe, events } = makePair(TUNINGS[0], 2.1);
  foe.tradition = 'vedic';
  const ai = new DuelAI(foe, AI_LEVELS[2]); // Master

  // Simulate 25 seconds where player repeatedly blocks 'left' (which counters foe's 'right')
  const foeSwingDirs: Dir[] = [];
  foe.emit = (e) => {
    events.push(e);
    if (e.type === 'swing' && e.who === foe) foeSwingDirs.push(e.dir);
  };
  for (let sec = 0; sec < 25; sec++) {
    player.hp = 100;
    foe.hp = 100;
    if (player.state === 'idle') player.throwBlock('left');
    stepMs(1000, player, foe, ai);
  }

  const uniqueDirs = new Set(foeSwingDirs);
  assert.ok(foeSwingDirs.length >= 6, `expected AI to swing at least 6 times, got ${foeSwingDirs.length}`);
  assert.ok(uniqueDirs.size >= 2, `expected AI to mix across multiple lanes, got ${[...uniqueDirs].join(',')}`);
  const rightCount = foeSwingDirs.filter((d) => d === 'right').length;
  const openCount = foeSwingDirs.length - rightCount;
  assert.ok(openCount > rightCount, `expected AI to attack open lanes (${openCount}) more than player-blocked lane (${rightCount})`);
  assert.ok(
    events.some((e) => e.type === 'feint' && e.who === foe) || events.some((e) => e.type === 'gb' && e.who === foe),
    'expected AI to use feints or guard breaks',
  );
  assert.ok(
    events.some((e) => e.type === 'imbue' && e.who === foe),
    'expected AI to use magic imbues',
  );
  // Sanity: verify TRADITIONS constant matches all 3
  assert.equal(Object.keys(TRADITIONS).length, 3);
  assert.equal(DIRS.length, 3);
  assert.equal(mirror('left'), 'right');
});

// 9. Hold-drag-release charged attack power scaling
test('Hold-drag-release: short hold throws light, long hold throws charged heavy with scaled damage', () => {
  // Short hold (< holdMs) -> light
  {
    const { a, b, events } = makePair();
    assert.equal(a.throwChargedAttack('left', 90), true);
    assert.equal(a.attack?.heavy, false, 'short hold must throw a light');
    assert.equal(a.activeAttackLane(), 'left');
    stepMs(600, a, b);
    const hit = events.find((e) => e.type === 'hit' && e.who === a);
    assert.ok(hit && hit.type === 'hit' && hit.damage === a.T.lightDamage, 'light must deal lightDamage');
  }
  // Max hold (holdMs + maxChargeMs) -> fully charged heavy deals > uncharged heavy
  {
    const { a: a1, b: b1, events: ev1 } = makePair();
    a1.throwChargedAttack('top', a1.T.holdMs + 20);
    assert.equal(a1.attack?.heavy, true, 'hold >= holdMs must throw a heavy');
    stepMs(950, a1, b1);
    const h1 = ev1.find((e) => e.type === 'hit' && e.who === a1);

    const { a: a2, b: b2, events: ev2 } = makePair();
    a2.throwChargedAttack('top', a2.T.holdMs + a2.T.maxChargeMs);
    stepMs(950, a2, b2);
    const h2 = ev2.find((e) => e.type === 'hit' && e.who === a2);

    assert.ok(h1 && h1.type === 'hit' && h2 && h2.type === 'hit', 'both heavies must land');
    if (h1 && h1.type === 'hit' && h2 && h2.type === 'hit') {
      assert.ok(h2.damage > h1.damage, `full charge (${h2.damage}) must exceed base heavy (${h1.damage})`);
    }
  }
});

for (const r of results) console.log(r);
console.log(`\nALL ${results.length} TESTS PASSED`);
