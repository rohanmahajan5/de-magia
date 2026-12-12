import {
  clamp,
  dist2,
  gradeFromAccuracy,
  PASS_ACCURACY,
  scoreAngleLock,
  scoreFlickAngle,
  scoreHoldWindow,
  scoreTimingBeat,
  scoreTrace,
  wrapAngle,
  type Grade,
} from './scoring';
import { TRADITION_CONFIGS, type TraditionId, type Vec2 } from './traditions';

export type MethodId = 'trace' | 'nodes' | 'rhythm' | 'hold' | 'flick' | 'align';

export const METHOD_IDS: MethodId[] = ['trace', 'nodes', 'rhythm', 'hold', 'flick', 'align'];

export interface MethodMeta {
  id: MethodId;
  keyNum: string;
  name: string;
  shortName: string;
  origin: 'required' | 'custom';
  inputKind: string;
  controls: string;
  meleeFit: 'Fast & Reliable' | 'Situational' | 'Too Slow / Demanding';
  meleeReason: string;
}

export const METHOD_META: Record<MethodId, MethodMeta> = {
  trace: {
    id: 'trace',
    keyNum: '1',
    name: 'Glyph Trace',
    shortName: 'Trace',
    origin: 'required',
    inputKind: 'Mouse drag',
    controls: 'Hold LMB and trace the glowing glyph, then release.',
    meleeFit: 'Situational',
    meleeReason: 'Expressive and iconic, but 1.5–2.5 s of full cursor hijacking makes it risky mid-duel except for heavy finishers.',
  },
  nodes: {
    id: 'nodes',
    keyNum: '2',
    name: 'Node Constellation',
    shortName: 'Nodes',
    origin: 'required',
    inputKind: 'Mouse click / sweep',
    controls: 'Click (or hold LMB and sweep) nodes 1 → 5 in order.',
    meleeFit: 'Situational',
    meleeReason: 'Faster than freehand tracing when swept (1.0–1.6 s) with high reliability, though it still pulls cursor off camera/guard.',
  },
  rhythm: {
    id: 'rhythm',
    keyNum: '3',
    name: 'Key Rhythm Cadence',
    shortName: 'Rhythm',
    origin: 'required',
    inputKind: 'Keyboard timing (Q/E/R/F)',
    controls: 'Press the highlighted key (Q, E, R, F) as each pulse hits the ring.',
    meleeFit: 'Too Slow / Demanding',
    meleeReason: 'Fixed ~2.4 s cadence locks the pace and competes with WASD fingers, making dodging during casts awkward.',
  },
  hold: {
    id: 'hold',
    keyNum: '4',
    name: 'Hold & Release Window',
    shortName: 'Hold',
    origin: 'required',
    inputKind: 'Single button timing',
    controls: 'Hold LMB (or Space) and release inside the glowing sweet-spot band.',
    meleeFit: 'Fast & Reliable',
    meleeReason: 'Sub-second (~0.8–1.0 s), leaves WASD and mouse look/guard completely free, and mirrors melee heavy-charge muscle memory.',
  },
  flick: {
    id: 'flick',
    keyNum: '5',
    name: 'Directional Flick Chain',
    shortName: 'Flick',
    origin: 'custom',
    inputKind: 'Mouse gesture (3 flicks)',
    controls: 'Flick the mouse sharply in the 3 prompted directions (no clicking needed).',
    meleeFit: 'Fast & Reliable',
    meleeReason: 'Completes in ~0.5–0.9 s with high accuracy and reuses the exact directional mouse muscle memory of /lab/duel/ guard stance.',
  },
  align: {
    id: 'align',
    keyNum: '6',
    name: 'Ring Seal Alignment',
    shortName: 'Align',
    origin: 'custom',
    inputKind: 'Mouse angle + LMB lock',
    controls: 'Rotate the inner seal with the mouse to match the moving aperture, then LMB to lock (x2).',
    meleeFit: 'Situational',
    meleeReason: 'Tactile and thematic (~1.2–1.8 s), good for aimed ranged spells, but tracking a moving notch under pressure drops reliability.',
  },
};

export interface IncantResult {
  method: MethodId;
  tradition: TraditionId;
  accuracy: number;
  grade: Grade;
  success: boolean;
  castTimeMs: number;
  detail: string;
}

export type FlickDir = 'up' | 'right' | 'down' | 'left';
export const FLICK_DIRS: FlickDir[] = ['up', 'right', 'down', 'left'];
export const FLICK_ANGLE: Record<FlickDir, number> = {
  right: 0,
  down: Math.PI / 2,
  left: Math.PI,
  up: -Math.PI / 2,
};

export interface RhythmBeat {
  key: 'Q' | 'E' | 'R' | 'F';
  glyph: string;
  targetTime: number;
  status: 'pending' | 'hit' | 'miss';
  score: number;
  hitDelta: number;
}

export interface TraceState {
  kind: 'trace';
  drawing: boolean;
  points: Vec2[];
  template: Vec2[];
}

export interface NodesState {
  kind: 'nodes';
  nextIndex: number;
  dragging: boolean;
  hitScores: number[];
  mistakes: number;
  lastErrorAt: number;
}

export interface RhythmState {
  kind: 'rhythm';
  beats: RhythmBeat[];
  wrongKeyCount: number;
  lastFeedback: string;
  lastFeedbackAt: number;
}

export interface HoldState {
  kind: 'hold';
  holding: boolean;
  progress: number; // 0..1
  duration: number; // seconds to reach 1.0
  target: number; // center of sweet spot
  perfectHalf: number;
  goodHalf: number;
}

export interface FlickState {
  kind: 'flick';
  sequence: FlickDir[];
  step: number;
  hub: Vec2;
  hubInitialized: boolean;
  cursor: Vec2;
  scores: number[];
  mistakes: number;
  cooldown: number;
  lastDir: FlickDir | null;
  lastFlash: 'ok' | 'err' | null;
  lastFlashAt: number;
}

export interface AlignState {
  kind: 'align';
  stage: number; // 0 or 1
  totalStages: number;
  targetAngle: number;
  targetSpeed: number;
  cursorAngle: number;
  lockScores: number[];
  lastFlash: string;
  lastFlashAt: number;
}

export type MethodState =
  | TraceState
  | NodesState
  | RhythmState
  | HoldState
  | FlickState
  | AlignState;

export interface IncantSession {
  method: MethodId;
  tradition: TraditionId;
  elapsed: number; // wall-clock seconds since cast started
  maxTime: number; // hard timeout in seconds
  state: MethodState;
  done: boolean;
  result: IncantResult | null;
}

const RHYTHM_KEYS: ('Q' | 'E' | 'R' | 'F')[] = ['Q', 'E', 'R', 'F'];

/** Create a new active incantation session for the given method & tradition. */
export function createSession(
  method: MethodId,
  tradition: TraditionId,
  rng: () => number = Math.random,
): IncantSession {
  const cfg = TRADITION_CONFIGS[tradition];

  if (method === 'trace') {
    return {
      method,
      tradition,
      elapsed: 0,
      maxTime: 7.0,
      done: false,
      result: null,
      state: {
        kind: 'trace',
        drawing: false,
        points: [],
        template: cfg.tracePath,
      },
    };
  }

  if (method === 'nodes') {
    return {
      method,
      tradition,
      elapsed: 0,
      maxTime: 7.0,
      done: false,
      result: null,
      state: {
        kind: 'nodes',
        nextIndex: 0,
        dragging: false,
        hitScores: [],
        mistakes: 0,
        lastErrorAt: -10,
      },
    };
  }

  if (method === 'rhythm') {
    // 4-beat cadence using Q/E/R/F (never repeats back-to-back)
    const beats: RhythmBeat[] = [];
    let prev = -1;
    for (let i = 0; i < 4; i++) {
      let idx = Math.floor(rng() * RHYTHM_KEYS.length);
      if (idx === prev) idx = (idx + 1) % RHYTHM_KEYS.length;
      prev = idx;
      beats.push({
        key: RHYTHM_KEYS[idx],
        glyph: cfg.rhythmGlyphs[i],
        targetTime: 0.65 + i * 0.58,
        status: 'pending',
        score: 0,
        hitDelta: 0,
      });
    }
    return {
      method,
      tradition,
      elapsed: 0,
      maxTime: 4.0,
      done: false,
      result: null,
      state: {
        kind: 'rhythm',
        beats,
        wrongKeyCount: 0,
        lastFeedback: '',
        lastFeedbackAt: -10,
      },
    };
  }

  if (method === 'hold') {
    const target = 0.58 + rng() * 0.2; // [0.58, 0.78]
    return {
      method,
      tradition,
      elapsed: 0,
      maxTime: 4.0,
      done: false,
      result: null,
      state: {
        kind: 'hold',
        holding: false,
        progress: 0,
        duration: 1.25,
        target,
        perfectHalf: 0.048,
        goodHalf: 0.16,
      },
    };
  }

  if (method === 'flick') {
    const sequence: FlickDir[] = [];
    let prev: FlickDir | null = null;
    for (let i = 0; i < 3; i++) {
      const choices = FLICK_DIRS.filter((d) => d !== prev);
      const pick = choices[Math.floor(rng() * choices.length)];
      sequence.push(pick);
      prev = pick;
    }
    return {
      method,
      tradition,
      elapsed: 0,
      maxTime: 6.0,
      done: false,
      result: null,
      state: {
        kind: 'flick',
        sequence,
        step: 0,
        hub: { x: 0, y: 0 },
        hubInitialized: false,
        cursor: { x: 0, y: 0 },
        scores: [],
        mistakes: 0,
        cooldown: 0,
        lastDir: null,
        lastFlash: null,
        lastFlashAt: -10,
      },
    };
  }

  // method === 'align'
  const startAngle = (rng() * 2 - 1) * Math.PI;
  return {
    method: 'align',
    tradition,
    elapsed: 0,
    maxTime: 7.0,
    done: false,
    result: null,
    state: {
      kind: 'align',
      stage: 0,
      totalStages: 2,
      targetAngle: startAngle,
      targetSpeed: 0.85,
      cursorAngle: wrapAngle(startAngle + Math.PI * 0.75),
      lockScores: [],
      lastFlash: '',
      lastFlashAt: -10,
    },
  };
}

function finish(session: IncantSession, accuracy: number, detail: string): IncantResult {
  const clamped = Math.round(clamp(accuracy, 0, 100));
  const grade = gradeFromAccuracy(clamped);
  const res: IncantResult = {
    method: session.method,
    tradition: session.tradition,
    accuracy: clamped,
    grade,
    success: clamped >= PASS_ACCURACY,
    castTimeMs: Math.round(session.elapsed * 1000),
    detail,
  };
  session.done = true;
  session.result = res;
  return res;
}

/** Advance active incantation by real wall-clock dt (seconds). */
export function updateSession(session: IncantSession, dtReal: number): IncantResult | null {
  if (session.done) return session.result;
  session.elapsed += dtReal;
  const st = session.state;

  if (st.kind === 'rhythm') {
    const maxWindow = 0.26;
    for (const b of st.beats) {
      if (b.status === 'pending' && session.elapsed > b.targetTime + maxWindow) {
        b.status = 'miss';
        b.score = 0;
        st.lastFeedback = `Missed ${b.key}`;
        st.lastFeedbackAt = session.elapsed;
      }
    }
    if (st.beats.every((b) => b.status !== 'pending')) {
      const avg = st.beats.reduce((s, b) => s + b.score, 0) / st.beats.length;
      const pen = st.wrongKeyCount * 12;
      const hits = st.beats.filter((b) => b.status === 'hit').length;
      return finish(
        session,
        avg - pen,
        `${hits}/${st.beats.length} beats hit${st.wrongKeyCount ? ` · ${st.wrongKeyCount} wrong key` : ''}`,
      );
    }
  } else if (st.kind === 'hold') {
    if (st.holding) {
      st.progress += dtReal / st.duration;
      if (st.progress >= 1.0) {
        st.progress = 1.0;
        st.holding = false;
        return finish(session, 15, 'Overcharged past release window');
      }
    }
  } else if (st.kind === 'flick') {
    st.cooldown = Math.max(0, st.cooldown - dtReal);
  } else if (st.kind === 'align') {
    st.targetAngle = wrapAngle(st.targetAngle + st.targetSpeed * dtReal);
  }

  if (session.elapsed >= session.maxTime) {
    return finish(session, 0, 'Timed out');
  }
  return null;
}

/** Handle pointer down inside the overlay (normalized [-1, 1] space). */
export function handlePointerDown(session: IncantSession, x: number, y: number): IncantResult | null {
  if (session.done) return session.result;
  const st = session.state;

  if (st.kind === 'trace') {
    st.drawing = true;
    st.points = [{ x, y }];
    return null;
  }

  if (st.kind === 'nodes') {
    st.dragging = true;
    return tryHitNode(session, st, x, y, true);
  }

  if (st.kind === 'hold') {
    st.holding = true;
    return null;
  }

  if (st.kind === 'flick') {
    st.hub = { x, y };
    st.hubInitialized = true;
    st.cursor = { x, y };
    return null;
  }

  if (st.kind === 'align') {
    if (Math.hypot(x, y) > 0.05) st.cursorAngle = Math.atan2(y, x);
    const err = Math.abs(wrapAngle(st.cursorAngle - st.targetAngle));
    const sc = scoreAngleLock(err);
    st.lockScores.push(sc);
    st.lastFlash = sc >= 90 ? 'LOCKED (PERFECT)' : sc >= 50 ? 'LOCKED' : 'SLIP';
    st.lastFlashAt = session.elapsed;
    st.stage++;
    if (st.stage >= st.totalStages) {
      const avg = st.lockScores.reduce((a, b) => a + b, 0) / st.lockScores.length;
      return finish(
        session,
        avg,
        `Locks: ${st.lockScores.map((v) => `${v}%`).join(' · ')}`,
      );
    }
    // Second ring spawns ~150 deg away and rotates opposite
    st.targetAngle = wrapAngle(st.targetAngle + 2.6);
    st.targetSpeed = -1.08;
    return null;
  }

  return null;
}

/** Handle pointer move inside the overlay (normalized [-1, 1] space). */
export function handlePointerMove(session: IncantSession, x: number, y: number): IncantResult | null {
  if (session.done) return session.result;
  const st = session.state;

  if (st.kind === 'trace' && st.drawing) {
    const last = st.points[st.points.length - 1];
    if (!last || dist2(last, { x, y }) >= 0.025) {
      st.points.push({ x, y });
    }
    return null;
  }

  if (st.kind === 'nodes' && st.dragging) {
    return tryHitNode(session, st, x, y, false);
  }

  if (st.kind === 'flick') {
    if (!st.hubInitialized) {
      st.hub = { x, y };
      st.cursor = { x, y };
      st.hubInitialized = true;
      return null;
    }
    st.cursor = { x, y };
    if (st.cooldown > 0) return null;
    const dx = x - st.hub.x;
    const dy = y - st.hub.y;
    const r = Math.hypot(dx, dy);
    if (r >= 0.36) {
      const ang = Math.atan2(dy, dx);
      const dir = angleToFlickDir(ang);
      const expected = st.sequence[st.step];
      st.lastDir = dir;
      st.hub = { x, y };
      st.cooldown = 0.09;

      if (dir === expected) {
        const err = Math.abs(wrapAngle(ang - FLICK_ANGLE[expected]));
        st.scores.push(scoreFlickAngle(err));
        st.step++;
        st.lastFlash = 'ok';
        st.lastFlashAt = session.elapsed;
        if (st.step >= st.sequence.length) {
          const avg = st.scores.reduce((a, b) => a + b, 0) / st.scores.length;
          const pen = st.mistakes * 20;
          return finish(
            session,
            avg - pen,
            `3/3 flicks${st.mistakes ? ` · ${st.mistakes} wrong dir` : ''}`,
          );
        }
      } else {
        st.mistakes++;
        st.lastFlash = 'err';
        st.lastFlashAt = session.elapsed;
        if (st.mistakes >= 3) {
          return finish(session, 20, '3 wrong-direction flicks');
        }
      }
    }
    return null;
  }

  if (st.kind === 'align') {
    if (Math.hypot(x, y) > 0.05) {
      st.cursorAngle = Math.atan2(y, x);
    }
    return null;
  }

  return null;
}

/** Handle pointer up inside the overlay. */
export function handlePointerUp(session: IncantSession): IncantResult | null {
  if (session.done) return session.result;
  const st = session.state;

  if (st.kind === 'trace' && st.drawing) {
    st.drawing = false;
    const sc = scoreTrace(st.points, st.template);
    return finish(
      session,
      sc.accuracy,
      `Coverage ${Math.round(sc.coverage * 100)}% · Precision ${Math.round(sc.precision * 100)}%`,
    );
  }

  if (st.kind === 'nodes') {
    st.dragging = false;
    return null;
  }

  if (st.kind === 'hold' && st.holding) {
    st.holding = false;
    const sc = scoreHoldWindow(st.progress, st.target, st.perfectHalf, st.goodHalf);
    const deltaPct = Math.round((st.progress - st.target) * 100);
    const sign = deltaPct > 0 ? '+' : '';
    return finish(session, sc, `Release offset ${sign}${deltaPct}% from center`);
  }

  return null;
}

/** Handle key down during an active incantation. */
export function handleKeyDown(session: IncantSession, rawKey: string): IncantResult | null {
  if (session.done) return session.result;
  const key = rawKey.toUpperCase();
  const st = session.state;

  if (st.kind === 'hold' && (key === ' ' || key === 'SPACE')) {
    st.holding = true;
    return null;
  }

  if (st.kind === 'rhythm' && (key === 'Q' || key === 'E' || key === 'R' || key === 'F')) {
    const maxWindow = 0.26;
    // Find nearest pending beat
    const pending = st.beats.filter((b) => b.status === 'pending');
    if (pending.length === 0) return null;
    pending.sort((a, b) => Math.abs(a.targetTime - session.elapsed) - Math.abs(b.targetTime - session.elapsed));
    const target = pending[0];
    const absDt = Math.abs(target.targetTime - session.elapsed);

    if (key === target.key && absDt <= maxWindow) {
      target.status = 'hit';
      target.hitDelta = session.elapsed - target.targetTime;
      target.score = scoreTimingBeat(absDt);
      st.lastFeedback = target.score >= 95 ? `${key} PERFECT` : `${key} GOOD`;
      st.lastFeedbackAt = session.elapsed;
      if (st.beats.every((b) => b.status !== 'pending')) {
        const avg = st.beats.reduce((s, b) => s + b.score, 0) / st.beats.length;
        const pen = st.wrongKeyCount * 12;
        const hits = st.beats.filter((b) => b.status === 'hit').length;
        return finish(
          session,
          avg - pen,
          `${hits}/${st.beats.length} beats hit${st.wrongKeyCount ? ` · ${st.wrongKeyCount} wrong key` : ''}`,
        );
      }
    } else {
      st.wrongKeyCount++;
      st.lastFeedback = key !== target.key ? `Wrong key (${key} ≠ ${target.key})` : 'Too early';
      st.lastFeedbackAt = session.elapsed;
    }
    return null;
  }

  return null;
}

/** Handle key up during an active incantation. */
export function handleKeyUp(session: IncantSession, rawKey: string): IncantResult | null {
  if (session.done) return session.result;
  const key = rawKey.toUpperCase();
  const st = session.state;
  if (st.kind === 'hold' && st.holding && (key === ' ' || key === 'SPACE')) {
    return handlePointerUp(session);
  }
  return null;
}

function tryHitNode(
  session: IncantSession,
  st: NodesState,
  x: number,
  y: number,
  penalizeMiss: boolean,
): IncantResult | null {
  const nodes = TRADITION_CONFIGS[session.tradition].nodes;
  const hitRadius = 0.22;
  const next = nodes[st.nextIndex];
  if (!next) return null;

  const dNext = dist2({ x, y }, next);
  if (dNext <= hitRadius) {
    const radialScore = Math.round(clamp(1 - (dNext / hitRadius) * 0.4, 0.6, 1) * 100);
    st.hitScores.push(radialScore);
    st.nextIndex++;
    if (st.nextIndex >= nodes.length) {
      const avg = st.hitScores.reduce((a, b) => a + b, 0) / st.hitScores.length;
      const pen = st.mistakes * 12;
      return finish(
        session,
        avg - pen,
        `${nodes.length}/${nodes.length} nodes${st.mistakes ? ` · ${st.mistakes} misclick` : ''}`,
      );
    }
    return null;
  }

  if (penalizeMiss) {
    // Check if user clicked a later node out of order or empty space
    st.mistakes++;
    st.lastErrorAt = session.elapsed;
  }
  return null;
}

export function angleToFlickDir(rad: number): FlickDir {
  const deg = (rad * 180) / Math.PI;
  if (deg >= -45 && deg < 45) return 'right';
  if (deg >= 45 && deg < 135) return 'down';
  if (deg >= -135 && deg < -45) return 'up';
  return 'left';
}

export interface MethodStats {
  attempts: number;
  successes: number;
  totalAccuracy: number;
  totalTimeMs: number;
}

export function createEmptyStats(): Record<MethodId, MethodStats> {
  return {
    trace: { attempts: 0, successes: 0, totalAccuracy: 0, totalTimeMs: 0 },
    nodes: { attempts: 0, successes: 0, totalAccuracy: 0, totalTimeMs: 0 },
    rhythm: { attempts: 0, successes: 0, totalAccuracy: 0, totalTimeMs: 0 },
    hold: { attempts: 0, successes: 0, totalAccuracy: 0, totalTimeMs: 0 },
    flick: { attempts: 0, successes: 0, totalAccuracy: 0, totalTimeMs: 0 },
    align: { attempts: 0, successes: 0, totalAccuracy: 0, totalTimeMs: 0 },
  };
}

export function recordResult(stats: Record<MethodId, MethodStats>, res: IncantResult): void {
  const s = stats[res.method];
  s.attempts += 1;
  if (res.success) s.successes += 1;
  s.totalAccuracy += res.accuracy;
  s.totalTimeMs += res.castTimeMs;
}
