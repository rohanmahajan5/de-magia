import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MagicFx } from './fx';
import { buildStage } from './stage';
import { STYLES, type FxPalette, type RenderStyle, type StyleContext, type StyleInstance } from './styles';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const params = new URLSearchParams(location.search);
if (params.get('ui') === '0') document.body.classList.add('bare');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, Number(params.get('dpr') ?? 1.5)));
renderer.setSize(window.innerWidth, window.innerHeight, false);

const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 400);
camera.position.set(1.25, 1.3, 4.1);
if (params.get('cam')) camera.position.fromArray(params.get('cam')!.split(',').map(Number));
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.98, 0);
if (params.get('look')) controls.target.fromArray(params.get('look')!.split(',').map(Number));
controls.enableDamping = true;
controls.minDistance = 1.2;
controls.maxDistance = 18;
controls.maxPolarAngle = Math.PI * 0.53;
controls.update();

const POSES: [string, string][] = [
  ['Cast', 'Spell_Simple_Idle_Loop'],
  ['Idle', 'Idle_Loop'],
  ['Sword stance', 'Sword_Idle'],
  ['Jog', 'Jog_Fwd_Loop'],
];

async function main() {
  const stage = await buildStage('/', renderer);
  const palette: FxPalette = { core: new THREE.Color(1, 1, 1), glow: new THREE.Color(1, 1, 1), intensity: 1, additive: true };
  const fx = new MagicFx(palette, stage.hand);
  stage.scene.add(fx.group);

  const ctx: StyleContext = { renderer, scene: stage.scene, camera, env: stage.env, head: stage.head ?? undefined, hero: stage.hero, fx: palette, fxLight: fx.lightPosition };
  let instance: StyleInstance | null = null;
  let active: RenderStyle | null = null;

  const bar = document.getElementById('bar')!;
  const buttons = new Map<string, HTMLButtonElement>();
  const setStyle = (style: RenderStyle) => {
    if (style === active) return;
    instance?.dispose();
    active = style;
    instance = style.create(ctx);
    document.getElementById('style-name')!.textContent = style.label;
    document.getElementById('style-desc')!.textContent = style.description;
    document.getElementById('style-tech')!.replaceChildren(...style.techniques.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
    for (const [id, b] of buttons) b.classList.toggle('on', id === style.id);
    history.replaceState(null, '', `?${new URLSearchParams({ ...Object.fromEntries(params), style: style.id })}`);
  };
  STYLES.forEach((style, i) => {
    const b = document.createElement('button');
    b.innerHTML = `<kbd>${i + 1}</kbd>`;
    b.append(style.label);
    b.onclick = () => setStyle(style);
    bar.append(b);
    buttons.set(style.id, b);
  });
  window.addEventListener('keydown', (e) => {
    const s = STYLES[Number(e.key) - 1];
    if (s) setStyle(s);
  });

  const poses = document.getElementById('poses')!;
  const poseButtons: HTMLButtonElement[] = [];
  const setPose = (i: number) => {
    stage.play(POSES[i][1]);
    poseButtons.forEach((b, k) => b.classList.toggle('on', k === i));
  };
  POSES.forEach(([label, clip], i) => {
    if (!stage.clips.has(clip)) return;
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => setPose(i);
    poses.append(b);
    poseButtons[i] = b;
  });
  setPose(Math.max(0, POSES.findIndex(([, c]) => c === params.get('pose'))));
  setStyle(STYLES.find((s) => s.id === params.get('style')) ?? STYLES[0]);
  document.getElementById('loading')!.remove();

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    instance?.resize(size.x, size.y);
  });

  const clock = new THREE.Clock();
  const freeze = params.get('t');
  let frames = 0;
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    const time = freeze ? Number(freeze) : clock.elapsedTime;
    stage.retargeter.update(freeze ? (frames === 0 ? Number(freeze) : 0) : dt);
    stage.scene.updateMatrixWorld();
    controls.update();
    fx.update(time, camera, renderer.getDrawingBufferSize(new THREE.Vector2()).y);
    instance?.render(dt, time);
    if (++frames === 4) (window as unknown as { DONE: boolean }).DONE = true;
  });
  Object.assign(window, { gallery: { setStyle: (id: string) => setStyle(STYLES.find((s) => s.id === id)!), camera, controls, stage } });
}

main().catch((e) => {
  console.error(e);
  document.getElementById('loading')!.textContent = `Failed to load: ${e.message ?? e}`;
});
