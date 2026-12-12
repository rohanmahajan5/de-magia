import { Stage, EnvId } from './stage';
import { EFFECTS, EffectId, Instance, PALETTES, Technique } from './types';
import { stateless } from './tech/stateless';
import { gpgpu } from './tech/gpgpu';
import { quarks } from './tech/quarks';
import { nebula } from './tech/nebula';
import { tsl } from './tech/tsl';
import { flipbook } from './tech/flipbook';

const TECHNIQUES: Technique[] = [quarks, nebula, stateless, gpgpu, tsl, flipbook];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const host = $('viewport');
const stages: Partial<Record<'webgl' | 'webgpu', Stage>> = {};
let stage: Stage | undefined;
let instance: Instance | undefined;
let generation = 0;

const params = new URLSearchParams(location.hash.slice(1));
const state = {
  tech: params.get('tech') ?? TECHNIQUES[0].id,
  fx: (params.get('fx') ?? 'fire') as EffectId,
  pal: params.get('pal') ?? 'pyro',
  mult: Number(params.get('mult') ?? 1),
  env: (params.get('env') ?? 'day') as EnvId,
  bloom: params.get('bloom') === '1',
  man: params.get('man') !== '0',
  /** freeze the effect this many seconds after it is built (for screenshots) */
  pauseAt: Number(params.get('pauseAt') ?? 0),
};
const technique = () => TECHNIQUES.find((t) => t.id === state.tech) ?? TECHNIQUES[0];

function buttons<T extends string | number>(
  el: HTMLElement,
  items: { id: T; label: string; disabled?: boolean; title?: string }[],
  current: T,
  onPick: (id: T) => void,
) {
  el.replaceChildren(
    ...items.map((it) => {
      const b = document.createElement('button');
      b.textContent = it.label;
      b.disabled = !!it.disabled;
      if (it.title) b.title = it.title;
      if (it.id === current) b.classList.add('on');
      b.onclick = () => onPick(it.id);
      return b;
    }),
  );
}

function renderUi() {
  const t = technique();
  if (!t.effects.includes(state.fx)) state.fx = t.effects[0];
  if (!t.mults.includes(state.mult)) state.mult = t.mults[0];
  buttons($('techs'), TECHNIQUES.map((x) => ({ id: x.id, label: x.label })), t.id, (id) => set({ tech: id }));
  buttons(
    $('effects'),
    EFFECTS.map((e) => ({ id: e.id, label: e.label, disabled: !t.effects.includes(e.id), title: t.effects.includes(e.id) ? '' : 'not built with this technique' })),
    state.fx,
    (id) => set({ fx: id }),
  );
  buttons($('palettes'), PALETTES.map((p) => ({ id: p.id, label: p.label })), state.pal, (id) => set({ pal: id }));
  buttons($('mults'), t.mults.map((m) => ({ id: m, label: `×${m}` })), state.mult, (id) => set({ mult: id }));
  buttons($('envs'), [{ id: 'day' as EnvId, label: 'Bright day' }, { id: 'dusk' as EnvId, label: 'Teal night' }], state.env, (id) => set({ env: id }));
  buttons(
    $('toggles'),
    [
      { id: 'bloom', label: `Bloom ${state.bloom ? 'on' : 'off'}`, disabled: t.backend !== 'webgl' },
      { id: 'man', label: `Mannequin ${state.man ? 'on' : 'off'}` },
      { id: 'fire', label: 'Re-fire' },
    ],
    '',
    (id) => {
      if (id === 'bloom') set({ bloom: !state.bloom });
      else if (id === 'man') set({ man: !state.man });
      else instance?.trigger?.();
    },
  );
  $('blurb').textContent = t.blurb;
  const h = new URLSearchParams({
    tech: state.tech, fx: state.fx, pal: state.pal, mult: String(state.mult), env: state.env,
    bloom: state.bloom ? '1' : '0', man: state.man ? '1' : '0',
  });
  history.replaceState(null, '', '#' + h.toString());
}

function set(patch: Partial<typeof state>) {
  const rebuild = ['tech', 'fx', 'pal', 'mult'].some((k) => k in patch);
  Object.assign(state, patch);
  renderUi();
  void apply(rebuild);
}

function resize() {
  stage?.resize(host.clientWidth, host.clientHeight);
}
window.addEventListener('resize', resize);

async function apply(rebuild: boolean) {
  const t = technique();
  const gen = ++generation;
  if (rebuild || !stage) {
    instance?.dispose();
    instance = undefined;
    $('note').textContent = 'building…';
    try {
      const next = (stages[t.backend] ??= await Stage.create(t.backend, host));
      if (gen !== generation) return;
      if (stage && stage !== next) next.copyViewFrom(stage);
      stage = next;
      for (const s of Object.values(stages)) s.canvas.style.display = s === stage ? 'block' : 'none';
      resize();
      const made = await t.create(state.fx, {
        scene: stage.scene, camera: stage.camera, renderer: stage.renderer,
        palette: PALETTES.find((p) => p.id === state.pal) ?? PALETTES[0], mult: state.mult,
      });
      if (gen !== generation) {
        made.dispose();
        return;
      }
      instance = made;
      fxTime = 0;
      $('note').textContent = made.note ?? '';
    } catch (e) {
      console.error(e);
      $('note').textContent = 'failed: ' + (e as Error).message;
    }
  }
  if (!stage) return;
  stage.setEnv(state.env);
  stage.bloom = state.bloom;
  stage.setMannequin(state.man);
}

let prev = performance.now();
let time = 0;
let fxTime = 0;
let frames = 0;
let acc = 0;
let simAcc = 0;
const stats = { fps: 0, frameMs: 0, simMs: 0, particles: 0, calls: 0, backend: '' };
(window as any).__lab = { stats, state };

function frame(now: number) {
  requestAnimationFrame(frame);
  const real = (now - prev) / 1000;
  let dt = Math.min(real, 0.1);
  prev = now;
  if (instance) {
    if (state.pauseAt > 0 && fxTime + dt >= state.pauseAt) dt = Math.max(0, state.pauseAt - fxTime);
    fxTime += dt;
  }
  time += dt;
  if (!stage) return;
  const t0 = performance.now();
  instance?.update(dt, time);
  simAcc += performance.now() - t0;
  stage.render(dt);
  frames++;
  acc += real;
  if (acc >= 0.5) {
    stats.fps = frames / acc;
    stats.frameMs = (acc / frames) * 1000;
    stats.simMs = simAcc / frames;
    stats.particles = instance?.count() ?? 0;
    stats.calls = stage.drawCalls();
    stats.backend = stage.backendLabel;
    $('stats').textContent =
      `${stats.fps.toFixed(0)} fps · ${stats.frameMs.toFixed(1)} ms frame · ${stats.simMs.toFixed(2)} ms CPU update\n` +
      `${stats.particles.toLocaleString()} particles · ${stats.calls} draw calls · ${stats.backend}`;
    frames = 0;
    acc = 0;
    simAcc = 0;
  }
}

renderUi();
void apply(true);
requestAnimationFrame(frame);
