/// <reference types="vite/client" />
import {
  createEmptyStats,
  createSession,
  handleKeyDown,
  handleKeyUp,
  handlePointerDown,
  handlePointerMove,
  handlePointerUp,
  METHOD_IDS,
  METHOD_META,
  recordResult,
  updateSession,
  type IncantResult,
  type IncantSession,
  type MethodId,
} from './methods';
import { IncantOverlay } from './overlay';
import { IncantScene } from './scene';
import { TRADITION_CONFIGS, TRADITION_IDS, type TraditionId } from './traditions';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const scene = new IncantScene($('view'), $('floaters'));
const overlay = new IncantOverlay($('incant-canvas') as HTMLCanvasElement);

let tradition: TraditionId = 'kabbalah';
let method: MethodId = 'trace';
let activeSession: IncantSession | null = null;
const stats = createEmptyStats();
let lastResult: IncantResult | null = null;
let lastDamage = 0;

function applyTraditionTheme(): void {
  const cfg = TRADITION_CONFIGS[tradition];
  document.documentElement.style.setProperty('--accent', cfg.primary);
  document.documentElement.style.setProperty('--accent-glow', cfg.glow);
  scene.setTraditionVisuals(tradition);

  const btns = $('trad-btns').querySelectorAll<HTMLButtonElement>('.trad-btn');
  btns.forEach((b) => b.classList.toggle('active', b.dataset.id === tradition));
  $('trad-desc').textContent = `${cfg.role} — ${cfg.styleTag}`;
  updateHint();
}

function renderTraditionButtons(): void {
  const root = $('trad-btns');
  root.innerHTML = '';
  for (const id of TRADITION_IDS) {
    const cfg = TRADITION_CONFIGS[id];
    const btn = document.createElement('button');
    btn.className = 'trad-btn';
    btn.dataset.id = id;
    btn.innerHTML = `<span class="native">${cfg.native}</span><span class="tname">${cfg.name}</span>`;
    btn.addEventListener('click', () => selectTradition(id));
    root.appendChild(btn);
  }
}

function renderMethodList(): void {
  const root = $('method-list');
  root.innerHTML = '';
  for (const id of METHOD_IDS) {
    const meta = METHOD_META[id];
    const s = stats[id];
    const avgAcc = s.attempts > 0 ? `${Math.round(s.totalAccuracy / s.attempts)}%` : '—';
    const avgTime = s.attempts > 0 ? `${(s.totalTimeMs / s.attempts / 1000).toFixed(2)}s` : '—';

    const btn = document.createElement('button');
    btn.className = `method-btn${id === method ? ' active' : ''}`;
    btn.dataset.id = id;
    btn.innerHTML = `
      <div class="m-top">
        <span class="m-name"><kbd>${meta.keyNum}</kbd> ${meta.name}</span>
        <span class="m-badge">${meta.origin === 'custom' ? 'Custom' : meta.shortName}</span>
      </div>
      <div class="m-sub">
        <span>${meta.inputKind}</span>
        <span>${s.attempts > 0 ? `${avgAcc} · ${avgTime}` : '0 casts'}</span>
      </div>
    `;
    btn.addEventListener('click', () => selectMethod(id));
    root.appendChild(btn);
  }
  renderVerdictTable();
}

function renderVerdictTable(): void {
  const body = $('verdict-body');
  body.innerHTML = '';
  for (const id of METHOD_IDS) {
    const meta = METHOD_META[id];
    const s = stats[id];
    const avgAcc = s.attempts > 0 ? `${Math.round(s.totalAccuracy / s.attempts)}%` : '—';
    const avgTime = s.attempts > 0 ? `${(s.totalTimeMs / s.attempts / 1000).toFixed(2)}s` : '—';
    const fitClass =
      meta.meleeFit === 'Fast & Reliable'
        ? 'fit-high'
        : meta.meleeFit === 'Situational'
          ? 'fit-mid'
          : 'fit-low';

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${meta.shortName}</strong></td>
      <td>${s.successes}/${s.attempts}</td>
      <td>${avgAcc}</td>
      <td>${avgTime}</td>
      <td class="${fitClass}">${meta.meleeFit}</td>
    `;
    body.appendChild(tr);
  }
}

function updateHint(): void {
  const meta = METHOD_META[method];
  const cfg = TRADITION_CONFIGS[tradition];
  if (activeSession) {
    $('active-hint').textContent = `${meta.controls}  (Esc to cancel)`;
  } else {
    $('active-hint').textContent = `${cfg.spellName} via ${meta.name}: ${meta.controls}`;
  }
}

function selectTradition(id: TraditionId): void {
  if (activeSession) cancelCast();
  tradition = id;
  applyTraditionTheme();
}

function selectMethod(id: MethodId): void {
  if (activeSession) cancelCast();
  method = id;
  renderMethodList();
  updateHint();
}

function beginCast(rng?: () => number): IncantSession {
  activeSession = createSession(method, tradition, rng);
  $('verdict-drawer').classList.remove('open');
  document.body.classList.add('casting');
  scene.setCasting(true);
  overlay.resize();
  updateHint();
  return activeSession;
}

function cancelCast(): void {
  activeSession = null;
  document.body.classList.remove('casting');
  scene.setCasting(false);
  updateHint();
}

function completeCast(res: IncantResult): void {
  activeSession = null;
  document.body.classList.remove('casting');
  lastResult = res;
  recordResult(stats, res);
  lastDamage = scene.triggerCastResult(res);

  $('res-acc').textContent = `${res.accuracy}%`;
  $('res-time').textContent = `${(res.castTimeMs / 1000).toFixed(2)}s`;
  $('res-grade').textContent = res.success ? `${res.grade} (${lastDamage})` : 'FIZZLE';
  $('res-grade').style.color = res.success ? TRADITION_CONFIGS[res.tradition].primary : '#ff7a7a';
  $('readout-detail').textContent = res.detail;

  renderMethodList();
  updateHint();
}

// ───────────────────────── Input wiring (Mouse & Keyboard only; no IJKL) ─────────────────────────
const incantCanvas = $('incant-canvas') as HTMLCanvasElement;

incantCanvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !activeSession) return;
  e.preventDefault();
  incantCanvas.setPointerCapture(e.pointerId);
  const p = overlay.toNorm(e.clientX, e.clientY);
  const res = handlePointerDown(activeSession, p.x, p.y);
  if (res) completeCast(res);
});

incantCanvas.addEventListener('pointermove', (e) => {
  if (!activeSession) return;
  const p = overlay.toNorm(e.clientX, e.clientY);
  const res = handlePointerMove(activeSession, p.x, p.y);
  if (res) completeCast(res);
});

incantCanvas.addEventListener('pointerup', (e) => {
  if (!activeSession) return;
  if (incantCanvas.hasPointerCapture(e.pointerId)) {
    incantCanvas.releasePointerCapture(e.pointerId);
  }
  const res = handlePointerUp(activeSession);
  if (res) completeCast(res);
});

window.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

window.addEventListener('mousedown', (e) => {
  // Right-click anywhere starts an incantation when idle
  if (e.button === 2 && !activeSession) {
    e.preventDefault();
    beginCast();
  }
});

$('cast-btn').addEventListener('click', () => {
  if (!activeSession) beginCast();
});

$('verdict-btn').addEventListener('click', () => {
  $('verdict-drawer').classList.toggle('open');
});

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;

  if (e.key === 'Escape' && activeSession) {
    e.preventDefault();
    cancelCast();
    return;
  }

  if (e.key === 'Tab') {
    e.preventDefault();
    const idx = TRADITION_IDS.indexOf(tradition);
    selectTradition(TRADITION_IDS[(idx + 1) % TRADITION_IDS.length]);
    return;
  }

  if (e.key.toLowerCase() === 'v' && !activeSession) {
    $('verdict-drawer').classList.toggle('open');
    return;
  }

  if (!activeSession && e.key >= '1' && e.key <= '6') {
    const idx = Number(e.key) - 1;
    if (METHOD_IDS[idx]) selectMethod(METHOD_IDS[idx]);
    return;
  }

  if (e.code === 'Space') {
    e.preventDefault();
    if (!activeSession) {
      const sess = beginCast();
      // For Hold & Release, pressing Space immediately begins charging
      if (sess.state.kind === 'hold') {
        handleKeyDown(sess, 'SPACE');
      }
      return;
    }
    const res = handleKeyDown(activeSession, 'SPACE');
    if (res) completeCast(res);
    return;
  }

  if (activeSession) {
    const res = handleKeyDown(activeSession, e.key);
    if (res) completeCast(res);
  }
});

window.addEventListener('keyup', (e) => {
  if (activeSession && e.code === 'Space') {
    const res = handleKeyUp(activeSession, 'SPACE');
    if (res) completeCast(res);
  }
});

window.addEventListener('resize', () => {
  scene.resize();
  overlay.resize();
});

// ───────────────────────── Main Loop ─────────────────────────
let lastTs = performance.now();
let frames = 0;
let fpsAcc = 0;

function tick(nowMs: number): void {
  const dtWall = Math.max(0.001, (nowMs - lastTs) / 1000);
  lastTs = nowMs;

  stepAll(dtWall, true);

  frames++;
  fpsAcc += dtWall;
  if (fpsAcc >= 0.5) {
    $('status').textContent = `${Math.round(frames / fpsAcc)} fps · ${scene.timeScale.toFixed(2)}× time`;
    frames = 0;
    fpsAcc = 0;
  }
  requestAnimationFrame(tick);
}

function stepAll(dtWall: number, draw: boolean): void {
  if (activeSession) {
    const res = updateSession(activeSession, dtWall);
    if (res) completeCast(res);
  }

  const dtScene = Math.min(0.05, dtWall);
  scene.step(dtScene, draw);
  overlay.render(activeSession, scene.realTime);

  // Sync HUD indicators
  $('time-pill').textContent = activeSession
    ? `${scene.timeScale.toFixed(2)}× SLOW-MO`
    : `${scene.timeScale.toFixed(2)}× TIME`;
  $('dummy-label').textContent =
    scene.dummyDown > 0
      ? 'Target Dummy · RESPAWNING'
      : `Target Dummy · ${Math.ceil(scene.dummyHp)} / ${scene.dummyMaxHp}`;
  $('hp-fill').style.width = `${(scene.dummyHp / scene.dummyMaxHp) * 100}%`;
}

// ───────────────────────── Scripted Test Hook ─────────────────────────
declare global {
  interface Window {
    __incant?: {
      selectTradition: (t: TraditionId) => void;
      selectMethod: (m: MethodId) => void;
      beginCast: (seed?: number) => IncantSession;
      cancelCast: () => void;
      step: (dtReal: number, draw?: boolean) => void;
      pointerDown: (x: number, y: number) => IncantResult | null;
      pointerMove: (x: number, y: number) => IncantResult | null;
      pointerUp: () => IncantResult | null;
      keyDown: (k: string) => IncantResult | null;
      keyUp: (k: string) => IncantResult | null;
      toggleVerdict: (open?: boolean) => void;
      getState: () => {
        tradition: TraditionId;
        method: MethodId;
        casting: boolean;
        timeScale: number;
        simTime: number;
        dummyHp: number;
        lastResult: IncantResult | null;
        lastDamage: number;
        stats: typeof stats;
      };
    };
  }
}

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

window.__incant = {
  selectTradition,
  selectMethod,
  beginCast: (seed?: number) => beginCast(seed !== undefined ? seededRng(seed) : undefined),
  cancelCast,
  step: (dtReal: number, draw = true) => stepAll(dtReal, draw),
  pointerDown: (x, y) => {
    if (!activeSession) return null;
    const res = handlePointerDown(activeSession, x, y);
    if (res) completeCast(res);
    return res;
  },
  pointerMove: (x, y) => {
    if (!activeSession) return null;
    const res = handlePointerMove(activeSession, x, y);
    if (res) completeCast(res);
    return res;
  },
  pointerUp: () => {
    if (!activeSession) return null;
    const res = handlePointerUp(activeSession);
    if (res) completeCast(res);
    return res;
  },
  keyDown: (k) => {
    if (!activeSession) return null;
    const res = handleKeyDown(activeSession, k);
    if (res) completeCast(res);
    return res;
  },
  keyUp: (k) => {
    if (!activeSession) return null;
    const res = handleKeyUp(activeSession, k);
    if (res) completeCast(res);
    return res;
  },
  toggleVerdict: (open?: boolean) => {
    const el = $('verdict-drawer');
    if (open === undefined) el.classList.toggle('open');
    else el.classList.toggle('open', open);
  },
  getState: () => ({
    tradition,
    method,
    casting: activeSession !== null,
    timeScale: scene.timeScale,
    simTime: scene.simTime,
    dummyHp: scene.dummyHp,
    lastResult,
    lastDamage,
    stats,
  }),
};

// ───────────────────────── Boot ─────────────────────────
renderTraditionButtons();
applyTraditionTheme();
renderMethodList();

scene
  .load()
  .then(() => {
    $('status').textContent = 'Ready';
    lastTs = performance.now();
    requestAnimationFrame(tick);
  })
  .catch((err) => {
    $('status').textContent = `Load error: ${err instanceof Error ? err.message : String(err)}`;
    console.error(err);
  });
