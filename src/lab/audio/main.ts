import * as THREE from 'three';
import { CATEGORIES, ITEMS, REFERENCES, SOURCES, type Category, type Item } from './catalog';
import { Engine, type Backend, type ReverbPreset, type Voice } from './engine';
import { Stage, type ListenerMode } from './stage';
import { Synths } from './synth';

const $ = <T extends HTMLElement>(sel: string): T => document.querySelector(sel) as T;
const el = (tag: string, cls = '', text = ''): HTMLElement => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

const engine = new Engine();
const stage = new Stage($('#canvas-host'), engine);
const synths = new Synths(engine);

const PULSE: Record<Category, number> = { sword: 0xffffff, fist: 0xffb347, spell: 0x9b7bff, foot: 0xffffff, amb: 0x5fd0a0, music: 0xffd166, spatial: 0xffffff };
/** Seconds from animation start to the moment the sound should land. */
const ANIM_LEAD: Record<string, number> = { Sword_Attack: 0.3, Punch_Jab: 0.15, Punch_Cross: 0.25, Spell_Simple_Shoot: 0.05 };
const FOOT: Record<string, string> = { grass: 'ft-grass', stone: 'ft-stone', wood: 'ft-wood', snow: 'ft-snow', carpet: 'ft-carpet' };
const byId = (id: string): Item => ITEMS.find((i) => i.id === id)!;

let cat: Category = 'sword';
let selected: Item = ITEMS[0];
const loops = new Map<string, Voice>();
const loopGain = new Map<string, number>();
let music: { id: string; voice: Voice } | null = null;
let walkSurface = 'grass';
let aura: Voice | null = null;
let river: { voice: Voice; obj: THREE.Object3D } | null = null;
let duelTimer: number | null = null;
let listenerMode: ListenerMode = 'camera';
let view: 'orbit' | 'top' | 'ear' = 'orbit';
const setView = (v: typeof view): void => {
  view = v;
  stage.setView(v);
};

// ---------------------------------------------------------------- triggering

function allFiles(item: Item): string[] {
  return [...(item.files ?? []), ...(item.layers?.flatMap((l) => l.files) ?? [])];
}

function stopMusic(): void {
  music?.voice.stop(2);
  music = null;
  synths.stopMusic();
}

async function trigger(item: Item, singleFile?: string): Promise<void> {
  await engine.unlock();
  const positional = cat === 'spatial' || stage.motion !== 'idle';
  const at = positional ? stage.actor : undefined;
  const lead = item.anim ? (ANIM_LEAD[item.anim] ?? 0) : 0;
  switch (item.kind) {
    case 'oneshot': {
      if (item.cat !== 'foot' && item.anim) stage.play(item.anim, true);
      void engine.playFiles(singleFile ? [singleFile] : item.files!, { delay: singleFile ? 0 : lead, at });
      window.setTimeout(() => stage.pulse(PULSE[item.cat]), lead * 1000);
      break;
    }
    case 'layered': {
      if (item.anim) stage.play(item.anim, true);
      void engine.playLayers(item.layers!, { delay: lead, at });
      for (const l of item.layers!) window.setTimeout(() => stage.pulse(PULSE[item.cat], undefined, 1 + (l.gain ?? 1)), (lead + (l.delay ?? 0)) * 1000);
      break;
    }
    case 'synth': {
      if (item.anim) stage.play(item.anim, true);
      const hit = synths.play(item.synth!);
      stage.pulse(PULSE.spell);
      if (hit > 0) window.setTimeout(() => stage.pulse(0xffffff, new THREE.Vector3(0, 0, 2.5).applyEuler(stage.actor.rotation).add(stage.actor.position), 2.4), hit * 1000);
      break;
    }
    case 'loop': {
      const cur = loops.get(item.id);
      if (cur) {
        cur.stop(0.8);
        loops.delete(item.id);
      } else loops.set(item.id, await engine.playFiles(item.files!, { bus: 'amb', loop: true, rate: 1, gain: loopGain.get(item.id) ?? 0.8 }));
      break;
    }
    case 'music': {
      const same = music?.id === item.id;
      stopMusic();
      if (!same) music = { id: item.id, voice: await engine.playFiles(item.files!, { bus: 'music', loop: true, gain: 1 }) };
      break;
    }
    case 'genmusic': {
      const same = synths.playing === item.synth;
      stopMusic();
      if (!same) synths.startMusic(item.synth!);
      break;
    }
    case 'scenario':
      startScenario(item);
      break;
  }
  renderList();
  renderDetail();
}

function isPlaying(item: Item): boolean {
  return loops.has(item.id) || music?.id === item.id || (item.kind === 'genmusic' && synths.playing === item.synth) || (item.kind === 'scenario' && activeScenario === item.id);
}

// ---------------------------------------------------------------- walking + 3D scenarios

let activeScenario: string | null = null;

stage.onStep = () => {
  const item = byId(FOOT[walkSurface]);
  void engine.playFiles(item.files!, { at: stage.actor, gain: stage.speed > 2.4 ? 1 : 0.8 });
  stage.pulse(0xffffff, undefined, 0.7);
};

function clearScenario(): void {
  activeScenario = null;
  if (duelTimer !== null) clearInterval(duelTimer);
  duelTimer = null;
  stage.setMotion('idle');
}

function startScenario(item: Item): void {
  if (activeScenario === item.id) {
    clearScenario();
    return;
  }
  clearScenario();
  activeScenario = item.id;
  if (item.id === 'sx-duel') {
    setListener('camera');
    stage.actor.position.set(0, 0, -6);
    setView('ear');
    const swing = (): void => {
      const layers = byId(Math.random() < 0.5 ? 'sw-layer-parry' : 'sw-layer-light').layers!;
      stage.play('Sword_Attack', true);
      void engine.playLayers(layers, { delay: ANIM_LEAD.Sword_Attack, at: stage.actor });
      window.setTimeout(() => stage.pulse(0xffffff), 380);
    };
    swing();
    duelTimer = window.setInterval(swing, 1700);
  } else {
    setListener('marker');
    stage.setMotion(item.motion!);
    setView(item.motion === 'approach' ? 'orbit' : 'top');
    if (item.motion === 'approach') {
      stage.camera.position.set(9, 6, 4);
      stage.controls.target.set(0, 0.5, -7);
    }
  }
}

function setListener(mode: ListenerMode): void {
  listenerMode = mode;
  stage.setListenerMode(mode);
}

async function toggleAura(): Promise<void> {
  await engine.unlock();
  if (aura) {
    aura.stop();
    aura = null;
  } else aura = await engine.playFiles(['amb/whoosh_sketchman3'], { at: stage.actor, loop: true, gain: 1 });
  renderDetail();
}

async function toggleRiver(): Promise<void> {
  await engine.unlock();
  if (river) {
    river.voice.stop();
    stage.scene.remove(river.obj);
    river = null;
  } else {
    const obj = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.06, 32), new THREE.MeshStandardMaterial({ color: 0x4fb3ff, roughness: 0.15 }));
    obj.position.set(-7, 0.03, -4);
    stage.scene.add(obj);
    river = { obj, voice: await engine.playFiles(['amb/river_thimras'], { at: obj, loop: true, gain: 1 }) };
  }
  renderDetail();
}

function refreshPositional(): void {
  stage.scene.traverse((o) => {
    if (o instanceof THREE.PositionalAudio) engine.applyPanner(o);
  });
}

function stopAll(): void {
  loops.forEach((v) => v.stop(0.3));
  loops.clear();
  stopMusic();
  if (aura) void toggleAura();
  if (river) void toggleRiver();
  clearScenario();
  setListener('camera');
  setView('orbit');
  renderList();
  renderDetail();
}

// ---------------------------------------------------------------- UI

function selectCat(c: Category): void {
  if (cat === 'spatial' && c !== 'spatial') {
    clearScenario();
    setListener('camera');
    setView('orbit');
  }
  if (cat === 'foot' && c !== 'foot') {
    stage.setMotion('idle');
    setView('orbit');
  }
  if (c !== 'foot') stage.setSurface(c === 'spatial' ? walkSurface : 'grass');
  cat = c;
  selected = ITEMS.find((i) => i.cat === c)!;
  if (c === 'foot') startWalk(selected);
  ITEMS.filter((i) => i.cat === c && i.kind !== 'music' && i.kind !== 'loop').forEach((i) => allFiles(i).forEach((f) => void engine.load(f).catch(() => {})));
  $('#hud').style.display = c === 'spatial' ? 'block' : 'none';
  location.hash = c;
  renderCats();
  renderList();
  renderDetail();
}

function startWalk(item: Item): void {
  walkSurface = item.surface!;
  stage.setSurface(walkSurface);
  stage.radius = 3;
  if (stage.motion !== 'circle') {
    stage.setMotion('circle');
    stage.camera.position.set(0, 4.5, 8.5);
    stage.controls.target.set(0, 0.8, 0);
  }
}

function renderCats(): void {
  const nav = $('#cats');
  nav.replaceChildren(
    ...CATEGORIES.map((c) => {
      const b = el('button', c.id === cat ? 'on' : '');
      b.append(el('b', '', c.label), el('span', '', c.hint));
      b.onclick = () => selectCat(c.id);
      return b;
    }),
  );
}

function renderList(): void {
  const list = $('#list');
  const items = ITEMS.filter((i) => i.cat === cat);
  const groupOf = (i: Item): string => i.element ?? i.mood?.split(' · ')[0] ?? (i.kind === 'layered' ? 'Designed (layered)' : i.cat === 'amb' ? 'Beds' : 'Samples');
  const nodes: HTMLElement[] = [];
  const groups = [...new Set(items.map(groupOf))];
  for (const g of groups) {
    if (groups.length > 1) nodes.push(el('h4', '', g));
    for (const item of items.filter((i) => groupOf(i) === g)) {
      const b = el('button', `item${item === selected ? ' sel' : ''}${isPlaying(item) ? ' playing' : ''}`);
      b.append(el('span', 'name', item.label));
      if (item.kind === 'synth' || item.kind === 'genmusic') b.append(el('span', 'tag', 'synth'));
      if (item.kind === 'layered') b.append(el('span', 'tag', 'layered'));
      b.append(el('span', `badge ${item.verdict}`, item.verdict));
      b.onclick = () => {
        selected = item;
        if (item.cat === 'foot') {
          startWalk(item);
          renderList();
          renderDetail();
        } else void trigger(item);
      };
      nodes.push(b);
    }
  }
  list.replaceChildren(...nodes);
}

function slider(label: string, min: number, max: number, step: number, value: number, onInput: (v: number) => void, fmt = (v: number): string => String(v)): HTMLElement {
  const row = el('div', 'row');
  const out = el('span', '', fmt(value));
  const input = document.createElement('input');
  Object.assign(input, { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) });
  input.oninput = () => {
    out.textContent = fmt(+input.value);
    onInput(+input.value);
  };
  row.append(el('label', '', label), input, out);
  return row;
}

function choice<T extends string>(label: string, options: [T, string][], value: T, onChange: (v: T) => void): HTMLElement {
  const row = el('div', 'row');
  const sel = document.createElement('select');
  for (const [v, text] of options) sel.add(new Option(text, v, false, v === value));
  sel.onchange = () => onChange(sel.value as T);
  row.append(el('label', '', label), sel);
  return row;
}

function renderDetail(): void {
  const d = $('#detail');
  const item = selected;
  const nodes: HTMLElement[] = [];
  const head = el('div', 'row');
  head.append(el('span', `badge ${item.verdict}`, item.verdict));
  if (item.mood) head.append(el('span', 'tag', item.mood));
  if (item.element) head.append(el('span', 'tag', item.element));
  nodes.push(el('h2', '', item.label), head, el('p', '', item.note));

  const playRow = el('div', 'row');
  const toggles = ['loop', 'music', 'genmusic', 'scenario'].includes(item.kind);
  const play = el('button', 'primary', toggles ? (isPlaying(item) ? '■ Stop' : '▶ Start') : item.cat === 'foot' ? '▶ Single step' : '▶ Play');
  play.onclick = () => {
    if (item.cat === 'foot') {
      void engine.unlock().then(() => engine.playFiles(item.files!, {}));
      stage.pulse(0xffffff, undefined, 0.7);
    } else void trigger(item);
  };
  playRow.append(play);
  if (!toggles) {
    const hint = el('span');
    hint.append(el('kbd', '', 'Space'), ' replays');
    playRow.append(hint);
  }
  nodes.push(playRow);

  if (item.stats) nodes.push(el('h3', '', 'Measured (tempo · brightness · key)'), el('p', '', item.stats));

  if (item.kind === 'loop') nodes.push(slider('Bed level', 0, 1, 0.01, loopGain.get(item.id) ?? 0.8, (v) => {
    loopGain.set(item.id, v);
    loops.get(item.id)?.setGain(v);
  }));

  if (item.cat === 'foot') {
    nodes.push(el('h3', '', 'Walk cycle sync'));
    nodes.push(el('p', '', 'The mannequin walks a 3 m circle. Steps fire when a foot bone of the animation touches down, positioned at the mannequin, so they also pan as it passes the camera.'));
    nodes.push(choice('Gait', [['1.5', 'Walk'], ['3.4', 'Jog']], stage.speed > 2.4 ? '3.4' : '1.5', (v) => {
      stage.speed = +v;
      stage.setMotion('idle');
      stage.setMotion('circle');
    }));
  }

  if (item.files && item.files.length > 0 && item.kind !== 'loop' && item.kind !== 'music') {
    nodes.push(el('h3', '', `Variants (${item.files.length})`));
    const v = el('div', 'variants');
    for (const f of item.files) {
      const b = el('button', '', f.split('/')[1]);
      b.onclick = () => void trigger(item, f);
      v.append(b);
    }
    nodes.push(v);
  }
  if (item.layers) {
    nodes.push(el('h3', '', 'Layers'));
    const t = document.createElement('table');
    t.innerHTML = '<tr><th>Layer</th><th>Delay</th><th>Gain</th><th>Pitch</th></tr>';
    for (const l of item.layers) {
      const tr = t.insertRow();
      tr.insertCell().textContent = `${l.files[0].split('/')[1].replace(/_\d+$/, '')} ×${l.files.length}`;
      tr.insertCell().textContent = `${Math.round((l.delay ?? 0) * 1000)} ms`;
      tr.insertCell().textContent = String(l.gain ?? 1);
      tr.insertCell().textContent = `×${l.rate ?? 1}`;
    }
    nodes.push(t);
  }

  if (item.cat === 'spatial') {
    nodes.push(el('h3', '', '3D controls'));
    nodes.push(choice('Listener', [['marker', 'Head marker at centre'], ['camera', 'Camera (orbit to move ears)']], listenerMode, (v) => setListener(v)));
    nodes.push(choice('Panning', [['HRTF', 'HRTF (binaural)'], ['equalpower', 'Equal-power (stereo)']], engine.panning, (v) => {
      engine.panning = v;
      refreshPositional();
    }));
    nodes.push(choice('Distance model', [['inverse', 'Inverse'], ['linear', 'Linear'], ['exponential', 'Exponential']], engine.distanceModel, (v) => {
      engine.distanceModel = v;
      refreshPositional();
    }));
    nodes.push(slider('Ref distance', 0.5, 8, 0.5, engine.refDistance, (v) => {
      engine.refDistance = v;
      refreshPositional();
    }, (v) => `${v} m`));
    nodes.push(slider('Roll-off', 0, 4, 0.1, engine.rolloff, (v) => {
      engine.rolloff = v;
      refreshPositional();
    }));
    nodes.push(slider('Radius', 1, 15, 0.5, stage.radius, (v) => (stage.radius = v), (v) => `${v} m`));
    nodes.push(slider('Speed', 0.8, 6, 0.1, stage.speed, (v) => (stage.speed = v), (v) => `${v} m/s`));
    nodes.push(choice('Step surface', Object.keys(FOOT).map((s) => [s, s] as [string, string]), walkSurface, (v) => {
      walkSurface = v;
      stage.setSurface(v);
    }));
    nodes.push(choice('Camera', [['top', 'Top-down'], ['orbit', 'Orbit'], ['ear', 'Behind listener']], view, (v) => setView(v)));
    const em = el('div', 'row');
    const a = el('button', aura ? 'on' : '', 'Spell-aura loop on mannequin');
    a.onclick = () => void toggleAura();
    const r = el('button', river ? 'on' : '', 'Fixed river emitter');
    r.onclick = () => void toggleRiver();
    em.append(a, r);
    nodes.push(el('h3', '', 'Extra emitters'), em);
  }

  nodes.push(el('h3', '', 'Source · licence'));
  for (const key of item.sources) {
    const s = SOURCES[key];
    const p = el('p');
    const a = document.createElement('a');
    a.href = s.url;
    a.target = '_blank';
    a.textContent = s.name;
    p.append(a, ` — ${s.author} · ${s.licence}`);
    nodes.push(p);
  }

  if (item.cat === 'music') {
    nodes.push(el('h3', '', 'Against the references'));
    const t = document.createElement('table');
    t.innerHTML = '<tr><th>Track</th><th>bpm · centroid · key</th></tr>';
    for (const r of REFERENCES) {
      const tr = t.insertRow();
      const a = document.createElement('a');
      a.href = r.url;
      a.target = '_blank';
      a.textContent = `${r.game}: ${r.title}`;
      tr.insertCell().append(a);
      tr.insertCell().textContent = r.stats;
    }
    if (item.stats) {
      const tr = t.insertRow();
      tr.className = 'ours';
      tr.insertCell().textContent = `This: ${item.label}`;
      tr.insertCell().textContent = item.stats;
    }
    nodes.push(t, el('p', '', 'Same analysis script on every row (tempo, mean spectral centroid, estimated key). Reference tracks are not shipped.'));
  }
  d.replaceChildren(...nodes);
}

// ---------------------------------------------------------------- scope + HUD

const scope = $<HTMLCanvasElement>('#scope');
const g2 = scope.getContext('2d')!;
const freq = new Uint8Array(1024);
const freq2 = new Uint8Array(1024);
const wave = new Uint8Array(2048);
let peakHold = 0;

function drawScope(): void {
  const w = (scope.width = scope.clientWidth);
  const h = scope.height;
  const [a, b] = engine.analysers();
  a.getByteFrequencyData(freq);
  if (b) {
    b.getByteFrequencyData(freq2);
    for (let i = 0; i < freq.length; i++) freq[i] = Math.max(freq[i], freq2[i]);
  }
  a.getByteTimeDomainData(wave);
  g2.fillStyle = '#16233a';
  g2.fillRect(0, 0, w, h);
  const bars = 96;
  const nyq = a.context.sampleRate / 2;
  const bw = (w * 0.62) / bars;
  for (let i = 0; i < bars; i++) {
    const f0 = 30 * Math.pow(16000 / 30, i / bars);
    const f1 = 30 * Math.pow(16000 / 30, (i + 1) / bars);
    const i0 = Math.floor((f0 / nyq) * freq.length);
    const i1 = Math.max(i0 + 1, Math.ceil((f1 / nyq) * freq.length));
    let m = 0;
    for (let k = i0; k < i1 && k < freq.length; k++) m = Math.max(m, freq[k]);
    const bh = (m / 255) * (h - 16);
    g2.fillStyle = `hsl(${200 - (i / bars) * 160} 85% 62%)`;
    g2.fillRect(i * bw, h - bh, bw - 1, bh);
  }
  g2.fillStyle = '#8fa3c2';
  g2.font = '10px ui-monospace, monospace';
  for (const f of [100, 1000, 10000]) g2.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, (Math.log(f / 30) / Math.log(16000 / 30)) * w * 0.62, 10);
  const x0 = w * 0.65;
  g2.strokeStyle = '#ffd166';
  g2.lineWidth = 1.5;
  g2.beginPath();
  let peak = 0;
  for (let i = 0; i < wave.length; i += 4) {
    const v = (wave[i] - 128) / 128;
    peak = Math.max(peak, Math.abs(v));
    const x = x0 + (i / wave.length) * (w - x0 - 8);
    const y = h / 2 - v * (h / 2 - 6);
    if (i === 0) g2.moveTo(x, y);
    else g2.lineTo(x, y);
  }
  g2.stroke();
  peakHold = Math.max(peak, peakHold * 0.96);
  g2.fillStyle = '#8fa3c2';
  g2.fillText(`peak ${peakHold < 0.001 ? '−∞' : (20 * Math.log10(peakHold)).toFixed(1)} dBFS`, x0, 10);
}

const hud = $('#hud');
stage.onFrame = () => {
  drawScope();
  if (cat === 'spatial') {
    const p = stage.pan();
    const listenerPos = engine.listener.getWorldPosition(new THREE.Vector3());
    const dist = listenerPos.distanceTo(stage.actor.position.clone().setY(listenerPos.y));
    hud.innerHTML = `<b>Emitter → listener</b><div>distance ${dist.toFixed(1)} m</div><div class="pan"><i style="left:${50 + p * 50}%"></i></div><div class="lr"><span>LEFT</span><span>RIGHT</span></div>`;
  }
  $('#now').textContent = engine.lastPlayed.slice(-4).map((l) => `${l.backend === 'howler' ? 'howler  ' : 'webaudio'}  ${l.file}  ×${l.rate.toFixed(2)}`).join('\n');
};

// ---------------------------------------------------------------- wiring

$('#gate').onclick = () => {
  void engine.unlock();
  $('#gate').remove();
};
$<HTMLSelectElement>('#backend').onchange = (e) => (engine.backend = (e.target as HTMLSelectElement).value as Backend);
$<HTMLSelectElement>('#reverb').onchange = (e) => engine.setReverb((e.target as HTMLSelectElement).value as ReverbPreset);
$<HTMLInputElement>('#variation').onchange = (e) => (engine.variation = (e.target as HTMLInputElement).checked);
for (const bus of ['sfx', 'amb', 'music'] as const) $<HTMLInputElement>(`#vol-${bus}`).oninput = (e) => (engine.buses[bus].gain.value = +(e.target as HTMLInputElement).value);
$('#stop-all').onclick = stopAll;
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || ['SELECT', 'BUTTON', 'INPUT', 'A'].includes((e.target as HTMLElement).tagName)) return;
  e.preventDefault();
  if (selected.cat === 'foot') void engine.playFiles(selected.files!, {});
  else void trigger(selected);
});

const start = location.hash.slice(1) as Category;
selectCat(CATEGORIES.some((c) => c.id === start) ? start : 'sword');
Object.assign(window, { lab: { engine, stage, synths, trigger, byId, selectCat } });
