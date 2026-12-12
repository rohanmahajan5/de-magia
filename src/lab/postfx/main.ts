// Screen effects and lighting lab. Every technique can be shown alone ("solo"), toggled freely,
// or seen in a combined preset. URL parameters mirror the GUI so a view can be linked:
//   ?preset=<name> | ?solo=<fx id> | ?pipe=pmndrs|three|none&fx=a,b,c   plus  &env= &shadows= &anim= &p.<fx id>.<param>=value &cam=x,y,z &tgt=x,y,z &fov= &ui=0
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import GUI from 'three/addons/libs/lil-gui.module.min.js';
import { ANIMS, ENVS, LightState, World } from './world';
import { DEF, DEFS, PVal, Pipe, Pipeline, buildPipeline } from './fx';

type PipeSel = Pipe | 'none';
interface Preset { pipe: PipeSel; fx: Record<string, Record<string, PVal>>; light?: Partial<LightState>; note: string; towardsSun?: boolean }

const AA = { smaa: {} };
const PRESETS: Record<string, Preset> = {
  'Genshin day (high-key, saturated)': {
    pipe: 'pmndrs', note: 'Ref: Genshin daytime combat. Bright, blue-tinted soft shadows, saturation-preserving tone map, light haze, restrained bloom.',
    light: { env: 'day', shadows: 'csm' },
    fx: { n8ao: { intensity: 2.2 }, heightfog: { density: 0.003 }, bloom: { intensity: 0.9, threshold: 0.95 }, tonemap: { mode: 'NEUTRAL' }, lut: { grade: 'genshin-vivid' }, ...AA },
  },
  'Erdtree golden hour (god rays + mist)': {
    pipe: 'pmndrs', note: 'Ref: Elden Ring Erdtree vistas. Low gold sun, volumetric shafts, thick warm ground mist, amber/teal grade.',
    light: { env: 'sunset', shadows: 'pcfsoft' }, towardsSun: true,
    fx: { n8ao: { intensity: 3 }, goodrays: { density: 0.02 }, heightfog: { density: 0.002, falloff: 0.2 }, bloom: { intensity: 1.3, threshold: 0.85 }, tonemap: { mode: 'AGX' }, lut: { grade: 'erdtree-gold' }, vignette: { darkness: 0.35 }, ...AA },
  },
  'Glintstone night (blue glow)': {
    pipe: 'pmndrs', note: 'Ref: Elden Ring glintstone sorcery / Genshin night. Saturated blue night, strong bloom on magic, never black.',
    light: { env: 'night', shadows: 'pcfsoft', hemisphere: true },
    fx: { n8ao: { intensity: 2.5 }, heightfog: { density: 0.01, falloff: 0.15 }, bloom: { intensity: 2.2, threshold: 0.6, radius: 0.85 }, tonemap: { mode: 'NEUTRAL' }, lut: { grade: 'glintstone-blue' }, ...AA },
  },
  'Combat hit (shock wave + aberration)': {
    pipe: 'pmndrs', note: 'Impact feedback: periodic shock-wave distortion, chromatic aberration, bloom.',
    light: { env: 'day', shadows: 'pcfsoft', anim: 'Sword_Attack' },
    fx: { shockwave: {}, bloom: { intensity: 1.4 }, tonemap: {}, lut: {}, chromab: { offset: 0.006 }, ...AA },
  },
  'Portrait close-up (depth of field)': {
    pipe: 'pmndrs', note: 'Character-screen look: autofocus DoF on the mannequin, soft bloom, tinted AO.',
    light: { env: 'day', shadows: 'pcfsoft' },
    fx: { n8ao: {}, dof: { focusRange: 3, bokehScale: 5 }, bloom: {}, tonemap: {}, lut: {}, ...AA },
  },
  'three addons stack (GTAO + SSR + bloom)': {
    pipe: 'three', note: "Same idea built only from three.js' own passes, for comparison with the pmndrs stack.",
    light: { env: 'day', shadows: 'pcfsoft' },
    fx: { 't.gtao': {}, 't.ssr': {}, 't.bloom': {}, 't.lut': {}, 't.smaa': {} },
  },
  'Grim (counter-example, not the target)': {
    pipe: 'pmndrs', note: 'Desaturated ACES + heavy vignette + grain: the dark look the references do NOT have. Kept to compare against.',
    light: { env: 'sunset', shadows: 'pcfsoft' },
    fx: { n8ao: { tintedShadow: false, intensity: 6 }, tonemap: { mode: 'ACES_FILMIC' }, lut: { grade: 'bleach-grim (counter-example)' }, vignette: { darkness: 0.8 }, grain: {}, ...AA },
  },
  'No post-processing (lighting only)': { pipe: 'none', note: 'Plain renderer output with renderer tone mapping; isolates the lighting options.', fx: {}, light: {} },
};

const q = new URLSearchParams(location.search);
const app = document.getElementById('app')!;
const hud = document.getElementById('hud')!;

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, +(q.get('dpr') ?? 1.5)));
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1200);
camera.position.set(4.6, 2.1, 7.6);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.25, 0);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.495;
const cam = q.get('cam')?.split(',').map(Number);
// A camera given in the URL wins over the per-preset camera until the page is reloaded without it.
const tgt = q.get('tgt')?.split(',').map(Number);
const urlCam = cam?.length === 3 || tgt?.length === 3;
if (cam?.length === 3) camera.position.set(cam[0], cam[1], cam[2]);
if (tgt?.length === 3) controls.target.set(tgt[0], tgt[1], tgt[2]);
if (q.get('fov')) { camera.fov = +q.get('fov')!; }

const light: LightState = {
  env: 'day', background: true, envIntensity: 1, sun: true, sunIntensity: 1, shadows: 'pcfsoft',
  magicLights: true, hemisphere: false, sceneFog: false, anim: ANIMS[0], animSpeed: 1,
};
const defaultLight = { ...light };
const world = new World(renderer, camera, light);

const view = {
  pipeline: 'pmndrs' as PipeSel, preset: Object.keys(PRESETS)[0], solo: '(none)', bypass: false,
  rendererToneMapping: 'Neutral', exposure: 1, msaa: 0, autoRotate: false,
};
const TONE: Record<string, THREE.ToneMapping> = {
  Neutral: THREE.NeutralToneMapping, AgX: THREE.AgXToneMapping, ACES: THREE.ACESFilmicToneMapping,
  Reinhard: THREE.ReinhardToneMapping, Cineon: THREE.CineonToneMapping, Linear: THREE.LinearToneMapping, None: THREE.NoToneMapping,
};
const on: Record<string, boolean> = {};
const params: Record<string, Record<string, PVal>> = {};
const defaults: Record<string, Record<string, PVal>> = {};
for (const d of DEFS) {
  on[d.id] = false;
  defaults[d.id] = Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.v]));
  params[d.id] = { ...defaults[d.id] };
}

let pipeline: Pipeline | null = null;
let gen = 0;
let dirty = true;
let warnings: string[] = [];
let note = '';
let title = '';

function applySelection(pipe: PipeSel, fx: Record<string, Record<string, PVal>>, l?: Partial<LightState>) {
  view.pipeline = pipe;
  for (const d of DEFS) {
    on[d.id] = d.id in fx;
    params[d.id] = { ...defaults[d.id], ...(fx[d.id] ?? {}) };
  }
  if (l) {
    Object.assign(light, defaultLight, l);
    world.setAnim(light.anim);
    world.apply();
  }
  dirty = true;
  refreshGui();
}

function applyPreset(name: string) {
  const p = PRESETS[name];
  if (!p) return;
  view.preset = name; view.solo = '(none)';
  note = p.note; title = name;
  applySelection(p.pipe, p.fx, p.light);
  if (p.towardsSun) lookAtSun(); else defaultView();
}

/** God rays only read when looking towards the sun through the colonnade. */
function lookAtSun() {
  if (urlCam) return;
  camera.position.set(4.6, 1.2, 7.4);
  controls.target.set(-2.2, 2.9, -1.4);
}
function defaultView() {
  if (urlCam) return;
  camera.position.set(4.6, 2.1, 7.6);
  controls.target.set(0, 1.25, 0);
}

function applySolo(id: string) {
  const d = DEF.get(id);
  if (!d) return;
  view.solo = id;
  title = `solo: ${id}`;
  note = `Solo: ${d.label} [${d.lib}] on its own (plus tone mapping only).`;
  const fx: Record<string, Record<string, PVal>> = { [id]: {} };
  if (d.pipe === 'pmndrs') fx.tonemap = {};
  // Effects that need a particular lighting setup to be visible at all.
  const rays = id === 'goodrays' || id === 'sunshafts';
  applySelection(d.pipe, fx, rays ? { env: 'sunset' } : undefined);
  if (rays) lookAtSun(); else defaultView();
}

async function rebuild() {
  dirty = false;
  const my = ++gen;
  warnings = [];
  const w = renderer.domElement.width, h = renderer.domElement.height;
  const old = pipeline;
  pipeline = null;
  old?.dispose();
  // The pmndrs composer turns autoClear off; the plain renderer and three addon passes need it on.
  renderer.autoClear = true;
  renderer.toneMapping = view.pipeline === 'pmndrs' ? THREE.NoToneMapping : TONE[view.rendererToneMapping];
  renderer.toneMappingExposure = view.exposure;
  if (view.pipeline === 'none') return;
  const enabled = DEFS.filter((d) => d.pipe === view.pipeline && on[d.id]).map((def) => ({ def, p: params[def.id] }));
  try {
    const p = await buildPipeline(view.pipeline, enabled, { renderer, world, camera, w, h, warn: (s) => warnings.push(s) }, view.msaa);
    if (my !== gen) { p.dispose(); return; }
    pipeline = p;
  } catch (e) {
    console.error(e);
    warnings.push(`pipeline build failed: ${(e as Error).message}`);
  }
}

// ───────────── GUI ─────────────
const gui = new GUI({ title: 'Screen effects + lighting lab', width: 340 });
if (q.get('ui') === '0') gui.hide();
const folders: { id: string; folder: GUI }[] = [];
function refreshGui() {
  gui.controllersRecursive().forEach((c) => c.updateDisplay());
  for (const f of folders) f.folder.title(`${on[f.id] ? '● ' : '○ '}${DEF.get(f.id)!.label}`);
}
const touch = () => { dirty = true; refreshGui(); };

const fv = gui.addFolder('View');
fv.add(view, 'preset', Object.keys(PRESETS)).name('combined preset').onChange(applyPreset);
fv.add(view, 'solo', ['(none)', ...DEFS.map((d) => d.id)]).name('solo one effect').onChange((id: string) => (id === '(none)' ? applyPreset(view.preset) : applySolo(id)));
fv.add(view, 'pipeline', ['pmndrs', 'three', 'none']).onChange(touch);
fv.add(view, 'bypass').name('bypass post (hold B)');
fv.add(view, 'rendererToneMapping', Object.keys(TONE)).name('tone map (three/none)').onChange(touch);
fv.add(view, 'exposure', 0.2, 3).onChange(touch);
fv.add(view, 'msaa', [0, 2, 4, 8]).name('MSAA samples').onChange(touch);
fv.add(view, 'autoRotate').name('auto-rotate camera');

const fl = gui.addFolder('Lighting');
const relight = () => { world.apply(); dirty = true; };
fl.add(light as any, 'env', Object.keys(ENVS)).name('HDRI / IBL').onChange(relight);
fl.add(light, 'background').name('HDRI as background').onChange(relight);
fl.add(light, 'envIntensity', 0, 3).name('IBL intensity').onChange(relight);
fl.add(light, 'sun').onChange(relight);
fl.add(light, 'sunIntensity', 0, 3).onChange(relight);
fl.add(light, 'shadows', ['off', 'basic', 'pcfsoft', 'vsm', 'csm']).name('shadows (csm = cascaded)').onChange(relight);
fl.add(light, 'magicLights').name('magic point lights').onChange(relight);
fl.add(light, 'hemisphere').name('hemisphere fill').onChange(relight);
fl.add(light, 'sceneFog').name('three FogExp2').onChange(relight);
fl.add(light, 'anim', ANIMS).name('mannequin animation').onChange((a: string) => world.setAnim(a));
fl.add(light, 'animSpeed', 0, 2);
fl.close();

for (const [pipe, title] of [['pmndrs', 'pmndrs postprocessing pipeline'], ['three', 'three.js addons pipeline']] as const) {
  const fp = gui.addFolder(title);
  for (const d of DEFS.filter((x) => x.pipe === pipe)) {
    const f = fp.addFolder(d.label);
    folders.push({ id: d.id, folder: f });
    f.add(on, d.id).name(`enabled  [${d.lib}]`).onChange(() => { if (on[d.id]) view.pipeline = d.pipe; touch(); });
    for (const [k, s] of Object.entries(d.params)) {
      const o = params[d.id] as any;
      const c: any = 'options' in s ? f.add(o, k, s.options) : 'min' in s ? f.add(o, k, s.min, s.max, s.step) : f.add(o, k);
      // params[d.id] is replaced on preset change, so write through to the live object.
      c.onChange((v: PVal) => { params[d.id][k] = v; dirty = true; });
      const orig = c.updateDisplay.bind(c);
      c.updateDisplay = () => { c.object = params[d.id]; return orig(); };
    }
    f.close();
  }
  if (pipe === 'three') fp.close();
}

addEventListener('keydown', (e) => { if (e.key === 'b') view.bypass = true; });
addEventListener('keyup', (e) => { if (e.key === 'b') view.bypass = false; });

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  dirty = true;
}
addEventListener('resize', resize);
resize();

// ───────────── boot + loop ─────────────
const clock = new THREE.Clock();
let ms = 16, frames = 0;
const lab = ((window as any).__lab = { ready: false, frames: 0, warnings: [] as string[], applyPreset, applySolo, world, renderer, get pipeline() { return pipeline; } });

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.1);
  ms += (dt * 1000 - ms) * 0.05;
  controls.autoRotate = view.autoRotate;
  controls.update();
  world.update(dt);
  if (dirty) void rebuild();
  if (pipeline && !view.bypass) pipeline.render(dt);
  else if (view.pipeline === 'none' || view.bypass) {
    renderer.toneMapping = TONE[view.rendererToneMapping];
    renderer.setRenderTarget(null);
    renderer.render(world.scene, camera);
    if (view.pipeline === 'pmndrs') renderer.toneMapping = THREE.NoToneMapping;
  }
  lab.frames = ++frames;
  lab.warnings = warnings;
  if (frames % 10 === 0) {
    const active = DEFS.filter((d) => d.pipe === view.pipeline && on[d.id]).map((d) => d.id).join(' + ') || 'no effects';
    hud.innerHTML = `<b>${title}</b>\n${note}\npipeline: ${view.pipeline}${view.bypass ? ' (BYPASSED)' : ''} · ${active}\n` +
      `env: ${light.env} · shadows: ${light.shadows} · ${ms.toFixed(1)} ms/frame · drag to orbit, wheel to zoom, hold B to bypass` +
      warnings.map((w) => `\n<span class="warn">⚠ ${w}</span>`).join('');
  }
}

world.load((s) => (hud.textContent = s)).then(() => {
  const e = q.get('env'), sh = q.get('shadows'), an = q.get('anim');
  if (q.get('solo')) applySolo(q.get('solo')!);
  else if (['pmndrs', 'three', 'none'].includes(q.get('pipe') ?? '')) {
    note = 'Custom selection from URL.'; title = 'custom';
    applySelection(q.get('pipe') as PipeSel, Object.fromEntries((q.get('fx') ?? '').split(',').filter(Boolean).map((id) => [id, {}])), {});
  } else applyPreset(q.get('preset') && PRESETS[q.get('preset')!] ? q.get('preset')! : view.preset);
  // p.<fx id>.<param>=value overrides one effect parameter.
  for (const [k, v] of q) {
    const m = /^p\.(.+)\.(\w+)$/.exec(k);
    if (!m || !params[m[1]] || !(m[2] in params[m[1]])) continue;
    const cur = params[m[1]][m[2]];
    params[m[1]][m[2]] = typeof cur === 'number' ? +v : typeof cur === 'boolean' ? v === 'true' : v;
  }
  if (e && e in ENVS) light.env = e as LightState['env'];
  if (sh) light.shadows = sh as LightState['shadows'];
  if (an) { light.anim = an; world.setAnim(an); }
  world.apply();
  dirty = true;
  refreshGui();
  lab.ready = true;
}).catch((e) => { console.error(e); hud.textContent = `load failed: ${e.message}`; });
frame();
