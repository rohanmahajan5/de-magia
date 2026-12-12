import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import GUI from 'three/addons/libs/lil-gui.module.min.js';
import { U, dirFromAngles } from './shared';
import { createSkyDome } from './skyDome';
import { createLandscape, heightAt } from './landscape';
import { createVolumetricClouds } from './volClouds';
import { createCloudCards, createCloudMeshes } from './assetClouds';
import { createRain, createFlakes, createLightning } from './weather';
import { createShaftCards, createComposite } from './shafts';
import { DEFAULTS, MOODS, SOLOS, CYCLE, type Params } from './presets';

const P: Params = { ...DEFAULTS };
const query = new URLSearchParams(location.search);

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, Number(query.get('pr') ?? 1.5)));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, 1, 0.3, 12000);
camera.position.set(-18, heightAt(-18, 84) + 9, 84);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 34, -60);
controls.enableDamping = true;

const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4) });
const composite = createComposite();

// --- lights
const sun = new THREE.DirectionalLight();
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -160, right: 160, top: 160, bottom: -160, near: 10, far: 1600 });
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.6;
const hemi = new THREE.HemisphereLight();
scene.add(sun, sun.target, hemi);

// --- exhibits
const dome = createSkyDome();
const preetham = new Sky();
preetham.scale.setScalar(9000);
(preetham.material as THREE.ShaderMaterial).depthWrite = false;
preetham.renderOrder = -100;
const land = createLandscape();
const vol = createVolumetricClouds();
const cards = createCloudCards();
const meshes = createCloudMeshes();
const rain = createRain();
const flakes = createFlakes();
const lightning = createLightning();
const shaftCards = createShaftCards();
scene.add(dome.mesh, preetham, land.group, vol.mesh, cards.group, meshes.group, rain.mesh, flakes.mesh, lightning.mesh, shaftCards.mesh);

// --- HDRIs (Poly Haven, CC0)
const HDRI: Record<string, string> = {
  'hdri-day': 'kloofendal_48d_partly_cloudy_puresky_2k.hdr',
  'hdri-sunset': 'belfast_sunset_puresky_2k.hdr',
  'hdri-night': 'rogland_clear_night_2k.hdr',
};
const hdriCache: Record<string, { tex: THREE.DataTexture; elev: number; azim: number } | 'loading'> = {};
function getHdri(key: string) {
  const hit = hdriCache[key];
  if (hit) return hit === 'loading' ? null : hit;
  hdriCache[key] = 'loading';
  new RGBELoader().setDataType(THREE.FloatType).load(`/sky/hdri/${HDRI[key]}`, (tex) => {
    tex.mapping = THREE.EquirectangularReflectionMapping;
    // brightest texel = sun (or moon): aim the directional light there
    const d = tex.image.data as Float32Array, w = tex.image.width, h = tex.image.height;
    let best = -1, bi = 0;
    for (let i = 0; i < w * h; i++) { const l = d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]; if (l > best) { best = l; bi = i; } }
    const u = ((bi % w) + 0.5) / w, v = (Math.floor(bi / w) + 0.5) / h;
    const elev = (0.5 - v) * 180, phi = (u - 0.5) * Math.PI * 2;
    const dir = new THREE.Vector3(Math.cos(phi), 0, Math.sin(phi));
    const azim = THREE.MathUtils.radToDeg(Math.atan2(dir.x, -dir.z));
    hdriCache[key] = { tex, elev, azim };
    if (!urlSun) aimLightAtHdri();
  });
  return null;
}

/** Point the sun at the HDRI's brightest texel, unless the URL pinned the sun angles. */
const urlSun = /(^|,)sun(Elev|Azim):/.test(query.get('p') ?? '');
function aimLightAtHdri() {
  const h = P.skyType.startsWith('hdri') ? getHdri(P.skyType) : null;
  if (!h) return;
  P.sunElev = Math.max(h.elev, 3); P.sunAzim = h.azim;
  gui?.controllersRecursive().forEach((c) => c.updateDisplay());
}

// --- presets
const state = { mood: Object.keys(MOODS)[0], solo: '(none)', flySpeed: 30, paused: false };
function applyPreset(p: Partial<Params>) {
  Object.assign(P, DEFAULTS, p);
  aimLightAtHdri();
  gui?.controllersRecursive().forEach((c) => c.updateDisplay());
}
function setMood(name: string) { state.mood = name; state.solo = '(none)'; applyPreset(MOODS[name]); title(name); }
function setSolo(name: string) { if (name === '(none)') return setMood(state.mood); state.solo = name; applyPreset(SOLOS[name]); title('Solo: ' + name); }
function title(t: string) { document.getElementById('title')!.textContent = t; }

// --- GUI
const gui = new GUI({ title: 'Sky / atmosphere / weather lab', width: 330 });
gui.add(state, 'mood', Object.keys(MOODS)).name('Mood').onChange(setMood);
gui.add(state, 'solo', ['(none)', ...Object.keys(SOLOS)]).name('Solo exhibit').onChange(setSolo);
{
  let f = gui.addFolder('Sky');
  f.add(P, 'skyType', ['stylised', 'preetham', 'hdri-day', 'hdri-sunset', 'hdri-night']).name('technique').onChange(aimLightAtHdri);
  f.add(P, 'cycle').name('day cycle on');
  f.add(P, 'time', 0, 24, 0.01).name('time of day (h)');
  for (const k of ['zenith', 'mid', 'horizon', 'sunTint'] as const) f.addColor(P, k);
  f.add(P, 'horizonWidth', 0.05, 0.8); f.add(P, 'sunTintAmt', 0, 1.5);
  f.add(P, 'stars', 0, 2); f.add(P, 'nebula', 0, 2); f.addColor(P, 'nebulaA'); f.addColor(P, 'nebulaB');
  f.add(P, 'rainbow', 0, 2); f.add(P, 'exposure', 0.2, 3);
  f = gui.addFolder('Sun, moon, light').close();
  f.add(P, 'sunElev', -30, 90); f.add(P, 'sunAzim', -180, 180); f.add(P, 'sunSize', 0.3, 8); f.add(P, 'sunIntensity', 0, 60); f.add(P, 'sunGlow', 0, 3); f.addColor(P, 'sunColor');
  f.add(P, 'moonElev', -60, 90); f.add(P, 'moonAzim', -180, 360); f.add(P, 'moonSize', 0.5, 16); f.add(P, 'moonPhase', 0, 1); f.add(P, 'moonGlow', 0, 2);
  f.addColor(P, 'lightColor'); f.add(P, 'lightIntensity', 0, 5); f.addColor(P, 'ambSky'); f.addColor(P, 'ambGround'); f.add(P, 'ambIntensity', 0, 3);
  f = gui.addFolder('Clouds');
  f.add(P, 'cloudType', ['none', 'layer2d', 'volumetric', 'cards', 'meshes']).name('technique');
  f.add(P, 'cover', 0, 1); f.add(P, 'cloudToon', 0, 1).name('toon banding'); f.add(P, 'cloudSoft', 0.02, 0.6).name('2D edge softness'); f.add(P, 'cloudScale', 0.3, 3).name('2D scale');
  f.add(P, 'cirrus', 0, 1); f.add(P, 'volDensity', 0.2, 3); f.add(P, 'volSteps', 12, 96, 1); f.add(P, 'cloudShadows', 0, 1).name('ground shadows');
  f.addColor(P, 'cloudLit'); f.addColor(P, 'cloudShade');
  f = gui.addFolder('Fog / aerial perspective');
  f.add(P, 'fogType', ['none', 'exp2', 'height']).name('technique');
  f.add(P, 'fogDist', 0, 0.004, 0.00001).name('distance density'); f.add(P, 'fogHeight', 0, 0.15, 0.0005).name('height density');
  f.add(P, 'fogFalloff', 0.003, 0.1, 0.0005).name('height falloff'); f.add(P, 'fogBase', -20, 120).name('base height'); f.add(P, 'fogMax', 0.3, 1).name('max opacity');
  f.add(P, 'fogSunPow', 1, 32).name('sun lobe'); f.addColor(P, 'fogColor'); f.addColor(P, 'fogSunColor');
  f = gui.addFolder('Light shafts');
  f.add(P, 'godrays', 0, 2).name('screen-space rays'); f.add(P, 'shaftCards', 0, 1.5).name('beam cards'); f.addColor(P, 'shaftColor');
  f = gui.addFolder('Weather + wind');
  f.add(P, 'rain', 0, 1); f.add(P, 'lightning', 0, 4).name('lightning rate');
  f.add(P, 'flakes', 0, 1).name('flakes amount'); f.add(P, 'flakeType', ['sakura', 'leaves', 'snow', 'motes']);
  f.add(P, 'windSpeed', 0, 25); f.add(P, 'windDir', 0, 360); f.add(P, 'gust', 0, 1);
  f = gui.addFolder('Camera').close();
  f.add(state, 'flySpeed', 5, 300); f.add(state, 'paused').name('pause time');
}

// --- free camera
const keys = new Set<string>();
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyH') { gui.show(gui._hidden); document.getElementById('hud')!.style.display = gui._hidden ? 'none' : ''; }
  if (e.code === 'KeyL') lightning.strike(camera);
});
addEventListener('keyup', (e) => keys.delete(e.code));
const tmp = new THREE.Vector3(), fwd = new THREE.Vector3(), right = new THREE.Vector3();
function fly(dt: number) {
  camera.getWorldDirection(fwd); right.crossVectors(fwd, camera.up).normalize();
  tmp.set(0, 0, 0);
  if (keys.has('KeyW')) tmp.add(fwd); if (keys.has('KeyS')) tmp.sub(fwd);
  if (keys.has('KeyD')) tmp.add(right); if (keys.has('KeyA')) tmp.sub(right);
  if (keys.has('KeyE')) tmp.y += 1; if (keys.has('KeyQ')) tmp.y -= 1;
  if (tmp.lengthSq() === 0) return;
  tmp.normalize().multiplyScalar(state.flySpeed * dt * (keys.has('ShiftLeft') ? 5 : 1));
  camera.position.add(tmp); controls.target.add(tmp);
}

// --- per-frame: params -> uniforms
const cA = new THREE.Color(), cB = new THREE.Color();
const lerpKeys = ['zenith', 'mid', 'horizon', 'ground', 'sunTint', 'sunColor', 'lightColor', 'ambSky', 'ambGround', 'cloudLit', 'cloudShade', 'fogColor', 'fogSunColor',
  'sunTintAmt', 'lightIntensity', 'ambIntensity', 'stars', 'nebula', 'sunGlow'] as const;
function applyCycle() {
  const t = ((P.time % 24) + 24) % 24;
  let i = 0; while (i < CYCLE.length - 2 && CYCLE[i + 1][0] <= t) i++;
  const [t0, a] = CYCLE[i], [t1, b] = CYCLE[i + 1];
  const k = THREE.MathUtils.smoothstep((t - t0) / (t1 - t0), 0, 1);
  const out = P as unknown as Record<string, number | string>;
  for (const key of lerpKeys) {
    const va = (a[key] ?? DEFAULTS[key]) as number | string, vb = (b[key] ?? DEFAULTS[key]) as number | string;
    out[key] = typeof va === 'number' ? va + ((vb as number) - va) * k : '#' + cA.set(va).lerp(cB.set(vb as string), k).getHexString();
  }
  P.sunElev = 64 * Math.sin(((t - 6) / 12) * Math.PI);
  P.sunAzim = ((t - 12) * 15 + 180 + 360) % 360 - 180;
  P.moonElev = 55 * Math.sin(((t - 18) / 12) * Math.PI);
  P.moonAzim = P.sunAzim + 200;
}

const windV = new THREE.Vector3();
const cloudDrift = new THREE.Vector2();
const sunScreen = new THREE.Vector3();
let lastGuiRefresh = 0;
function update(dt: number, now: number) {
  if (P.cycle) {
    applyCycle();
    if (now - lastGuiRefresh > 0.4) { lastGuiRefresh = now; gui.controllersRecursive().forEach((c) => c.updateDisplay()); }
  }
  const stylised = P.skyType === 'stylised', isHdri = P.skyType.startsWith('hdri');
  dirFromAngles(P.sunElev, P.sunAzim, U.uSunDir.value);
  dirFromAngles(P.moonElev, P.moonAzim, U.uMoonDir.value);
  const useSun = P.sunElev > -2 || P.moonElev < 2;
  const bodyElev = useSun ? P.sunElev : P.moonElev;
  U.uLightDir.value.copy(useSun ? U.uSunDir.value : U.uMoonDir.value);
  if (U.uLightDir.value.y < 0.05) { U.uLightDir.value.y = 0.05; U.uLightDir.value.normalize(); }
  const lightFade = THREE.MathUtils.smoothstep(bodyElev, -3, 7);
  sun.color.set(P.lightColor); sun.intensity = P.lightIntensity * lightFade;
  U.uLightColor.value.copy(sun.color).multiplyScalar(sun.intensity);
  sun.target.position.set(Math.round(camera.position.x / 20) * 20, 0, Math.round(camera.position.z / 20) * 20);
  sun.position.copy(sun.target.position).addScaledVector(U.uLightDir.value, 700);
  hemi.color.set(P.ambSky); hemi.groundColor.set(P.ambGround); hemi.intensity = P.ambIntensity * (isHdri ? 0.35 : 1);

  // wind
  const wr = THREE.MathUtils.degToRad(P.windDir);
  windV.set(Math.sin(wr), 0, -Math.cos(wr)).multiplyScalar(P.windSpeed);
  cloudDrift.x -= windV.x * dt * 0.0012; cloudDrift.y -= windV.z * dt * 0.0012;
  U.uCloudOffset.value.copy(cloudDrift);
  U.uCloudField.value.set(P.cover, P.cloudScale, P.cloudSoft, P.cloudHeight);
  U.uCloudShadow.value = P.cloudType === 'none' ? 0 : P.cloudShadows * lightFade;

  // sky
  dome.mesh.visible = stylised; preetham.visible = P.skyType === 'preetham';
  dome.mesh.position.copy(camera.position); dome.mesh.scale.setScalar(5000);
  const d = dome.uniforms;
  d.uZenith.value.set(P.zenith); d.uMid.value.set(P.mid); d.uHorizon.value.set(P.horizon); d.uGround.value.set(P.ground);
  d.uHorizonWidth.value = P.horizonWidth; d.uSunTint.value.set(P.sunTint); d.uSunTintAmt.value = P.sunTintAmt;
  d.uSunColor.value.set(P.sunColor); d.uSunSize.value = THREE.MathUtils.degToRad(P.sunSize); d.uSunIntensity.value = P.sunIntensity; d.uSunGlow.value = P.sunGlow;
  d.uMoonColor.value.set(P.moonColor); d.uMoonSize.value = THREE.MathUtils.degToRad(P.moonSize); d.uMoonPhase.value = P.moonPhase; d.uMoonGlow.value = P.moonGlow;
  d.uStars.value = P.stars; d.uTwinkle.value = P.twinkle; d.uNebula.value = P.nebula; d.uNebulaA.value.set(P.nebulaA); d.uNebulaB.value.set(P.nebulaB);
  d.uRainbow.value = P.rainbow; d.uCloudOn.value = P.cloudType === 'layer2d' ? 1 : 0;
  d.uCloudLit.value.set(P.cloudLit); d.uCloudShade.value.set(P.cloudShade); d.uCloudToon.value = P.cloudToon; d.uCirrus.value = P.cirrus;
  d.uCamXZ.value.set(camera.position.x, camera.position.z);
  if (preetham.visible) {
    const pu = (preetham.material as THREE.ShaderMaterial).uniforms;
    pu.sunPosition.value.copy(U.uSunDir.value); pu.turbidity.value = 4; pu.rayleigh.value = 1.6; pu.mieCoefficient.value = 0.005; pu.mieDirectionalG.value = 0.8;
    preetham.position.copy(camera.position);
  }
  const h = isHdri ? getHdri(P.skyType) : null;
  scene.background = h ? h.tex : null; scene.environment = h ? h.tex : null;
  

  // fog
  U.uFogMode.value = P.fogType === 'none' ? 0 : P.fogType === 'exp2' ? 1 : 2;
  U.uFogColor.value.set(P.fogColor); U.uFogSunColor.value.set(P.fogSunColor).lerp(U.uFogColor.value, 1 - lightFade * (useSun ? 1 : 0.6));
  U.uFogParams.value.set(P.fogDist, P.fogHeight, P.fogFalloff, P.fogBase); U.uFogParams2.value.set(P.fogMax, P.fogSunPow);
  land.waterU.uSkyA.value.set(P.mid); land.waterU.uSkyB.value.set(P.horizon);

  // clouds
  vol.mesh.visible = P.cloudType === 'volumetric'; cards.group.visible = P.cloudType === 'cards'; meshes.group.visible = P.cloudType === 'meshes';
  vol.mesh.position.copy(camera.position); vol.mesh.scale.setScalar(4800);
  const v = vol.uniforms;
  v.uCover.value = P.cover; v.uDensity.value = P.volDensity; v.uSteps.value = P.volSteps; v.uToon.value = P.cloudToon;
  v.uBase.value = P.cloudHeight * 0.62; v.uTop.value = P.cloudHeight * 1.5;
  v.uWind.value.set(cloudDrift.x * 0.6, now * 0.004, cloudDrift.y * 0.6);
  for (const cu of [v, cards.uniforms, meshes.uniforms]) {
    cu.uLit.value.set(P.cloudLit); cu.uShade.value.set(P.cloudShade); cu.uHaze.value.set(P.horizon); cu.uSunColor.value.set(P.sunColor).multiplyScalar(lightFade);
    cu.uAerial.value = P.fogType === 'none' ? 0.00005 : 0.00012 + P.fogDist * 0.25;
  }
  cards.uniforms.uCover.value = P.cover; cards.uniforms.uToon.value = P.cloudToon; meshes.uniforms.uToon.value = P.cloudToon;
  cards.group.position.x = meshes.group.position.x = -cloudDrift.x * 900; cards.group.position.z = meshes.group.position.z = -cloudDrift.y * 900;

  // shafts
  shaftCards.mesh.visible = P.shaftCards > 0;
  shaftCards.uniforms.uIntensity.value = P.shaftCards * lightFade; shaftCards.uniforms.uColor.value.set(P.shaftColor);
  sunScreen.copy(camera.position).addScaledVector(useSun ? U.uSunDir.value : U.uMoonDir.value, 1000).project(camera);
  const facing = camera.getWorldDirection(tmp).dot(useSun ? U.uSunDir.value : U.uMoonDir.value);
  composite.uniforms.uSunUv.value.set(sunScreen.x * 0.5 + 0.5, sunScreen.y * 0.5 + 0.5);
  composite.uniforms.uRays.value = P.godrays * THREE.MathUtils.smoothstep(facing, 0.1, 0.55) * THREE.MathUtils.smoothstep(bodyElev, -6, 3);
  composite.uniforms.uRayColor.value.set(P.shaftColor); composite.uniforms.uExposure.value = P.exposure;

  // weather
  rain.mesh.visible = P.rain > 0; rain.uniforms.uAmount.value = P.rain; rain.uniforms.uWind.value.copy(windV).multiplyScalar(1.2);
  rain.uniforms.uColor.value.set(P.horizon).lerp(cA.set('#ffffff'), 0.5);
  flakes.mesh.visible = P.flakes > 0;
  const ft = ['sakura', 'leaves', 'snow', 'motes'].indexOf(P.flakeType);
  const fu = flakes.uniforms;
  fu.uAmount.value = P.flakes; fu.uType.value = ft; fu.uGust.value = P.gust; fu.uWind.value.copy(windV).multiplyScalar(0.55);
  const pal = [['#ffd0e0', '#ff8fb5'], ['#ffe680', '#d89a28'], ['#ffffff', '#ffffff'], ['#fff0a0', '#ffb060']][ft];
  fu.uColA.value.set(pal[0]); fu.uColB.value.set(pal[1]);
  if (ft === 3 && !useSun) { fu.uColA.value.set('#a8d8ff'); fu.uColB.value.set('#c8a8ff'); }
  fu.uLight.value.set(P.ambSky).multiplyScalar(P.ambIntensity * 0.75).add(cA.copy(sun.color).multiplyScalar(sun.intensity * 0.35));
  const wantBlend = ft === 3 ? THREE.AdditiveBlending : THREE.NormalBlending;
  if (flakes.mat.blending !== wantBlend) { flakes.mat.blending = wantBlend; flakes.mat.needsUpdate = true; }
  lightning.update(dt, P.lightning, camera);
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  const pr = renderer.getPixelRatio();
  rt.setSize(Math.floor(w * pr), Math.floor(h * pr));
  camera.aspect = w / h; camera.updateProjectionMatrix();
  composite.uniforms.uAspect.value = w / h;
}
addEventListener('resize', resize);
resize();

// --- URL state (for sharing a view / screenshots): ?mood=..&solo=..&cam=x,y,z,tx,ty,tz&ui=0&time=..&p=key:value,key:value
if (query.get('mood') && MOODS[query.get('mood')!]) setMood(query.get('mood')!); else setMood(state.mood);
if (query.get('solo') && SOLOS[query.get('solo')!]) setSolo(query.get('solo')!);
if (query.get('cam')) { const c = query.get('cam')!.split(',').map(Number); camera.position.set(c[0], c[1], c[2]); controls.target.set(c[3], c[4], c[5]); }
if (query.get('p')) for (const kv of query.get('p')!.split(',')) { const [k, val] = kv.split(':'); (P as unknown as Record<string, unknown>)[k] = isNaN(Number(val)) ? val : Number(val); }
if (query.get('ui') === '0') { gui.hide(); document.getElementById('hud')!.style.display = 'none'; }
gui.controllersRecursive().forEach((c) => c.updateDisplay());

const clock = new THREE.Clock();
let simTime = Number(query.get('t0') ?? 0);
let frames = 0;
let assetsPending = true; // cloud textures / GLB / HDRI still loading: keep drawing even when frozen
THREE.DefaultLoadingManager.onLoad = () => { assetsPending = false; };
const freezeAt = Number(query.get('freeze') ?? 0); // stop after N frames (screenshots on slow software GL)
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (!state.paused) simTime += dt;
  U.uTime.value = simTime;
  fly(dt); controls.update();
  update(state.paused ? 0 : dt, simTime);
  renderer.setRenderTarget(rt); renderer.render(scene, camera);
  composite.uniforms.tScene.value = rt.texture; composite.uniforms.tDepth.value = rt.depthTexture;
  renderer.setRenderTarget(null); renderer.render(composite.scene, composite.camera);
  if (!P.skyType.startsWith('hdri') || scene.background) frames++;
  if (!freezeAt || frames < freezeAt || assetsPending) requestAnimationFrame(frame);
}
frame();

Object.assign(window, { lab: { P, setMood, setSolo, camera, controls, state, lightning, get frames() { return frames; } } });
