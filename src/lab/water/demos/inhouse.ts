import * as THREE from 'three';
import { buildEnv, Env, fbm2, makeMist, makeRock, makeTerrain, noise2, PALETTES, smooth, softSprite, loadTex, uTime } from '../env';
import { WaterRig } from '../rig';
import { makeWater, waterPlane, WaterHandle, WaterOpts } from '../water';
import { RippleSim } from '../ripples';
import { Ctx, DemoDef, DemoInstance, disposeScene } from '../types';

// ---- shared scenery --------------------------------------------------------------------------------
export function shoreHeight(x: number, z: number) {
  // beach running along x; sea towards -z, land towards +z, with a curved bay and a sand spit
  const s = z + 6 * Math.sin(x * 0.05) + 3 * Math.sin(x * 0.13 + 1.3);
  let h = s > 0 ? s * 0.085 + smooth(6, 40, s) * (2 + 9 * fbm2(x * 0.03, z * 0.03)) : s * 0.14 - smooth(0, -30, s) * 3;
  h += (fbm2(x * 0.15, z * 0.15, 3) - 0.5) * 0.35;
  const spit = Math.exp(-((x - 22) ** 2) / 60 - ((z + 16) ** 2) / 30) * 2.6; // small islet
  return h + spit;
}

function scatterRocks(scene: THREE.Scene, env: Env, waterY: number, height: (x: number, z: number) => number, spots: [number, number, number][]) {
  spots.forEach(([x, z, r], i) => {
    const rock = makeRock(r, i * 3.7 + 1, env, waterY);
    rock.position.set(x, height(x, z) + r * 0.15, z);
    rock.rotation.y = i * 1.9;
    scene.add(rock);
  });
}

function waterGui(ctx: Ctx, w: WaterHandle, extra?: (g: Ctx['gui']) => void) {
  const u = w.uniforms; const g = ctx.gui;
  const col = { shallow: '#' + u.uShallow.value.getHexString(), deep: '#' + u.uDeep.value.getHexString() };
  g.addColor(col, 'shallow').onChange((v: string) => u.uShallow.value.set(v));
  g.addColor(col, 'deep').onChange((v: string) => u.uDeep.value.set(v));
  g.add(u.uDepthFalloff, 'value', 0.02, 2).name('depth colour falloff');
  g.add(u.uClarity, 'value', 0.02, 3).name('murkiness');
  g.add(u.uRefract, 'value', 0, 0.2).name('refraction');
  g.add(u.uFoamWidth, 'value', 0, 2).name('shore foam width');
  g.add(u.uFoamLines, 'value', 0, 5, 1).name('lapping lines');
  g.add(u.uNormalStrength, 'value', 0, 1).name('ripple strength');
  g.add(u.uNormalScale, 'value', 0.01, 0.4).name('ripple scale');
  g.add(u.uReflectivity, 'value', 0, 1).name('reflectivity');
  g.add(u.uFresnelPow, 'value', 0.5, 8).name('fresnel power');
  g.add(u.uGlint, 'value', 0, 3).name('sun glints');
  g.add(u.uToon, 'value', 0, 1, 1).name('toon banding');
  extra?.(g);
}

function finish(scene: THREE.Scene, rig: WaterRig, update: (dt: number, t: number) => void, extraDispose?: () => void): DemoInstance {
  return {
    scene, update,
    render: (r, c) => rig.render(r, scene, c),
    dispose() { disposeScene(scene); rig.dispose(); extraDispose?.(); },
  };
}

// ---- 1/2/3: shore variants ---------------------------------------------------------------------------
function shoreDemo(ctx: Ctx, opts: WaterOpts, caustics: number, geo?: THREE.BufferGeometry): DemoInstance {
  const scene = new THREE.Scene();
  const env = buildEnv(scene, PALETTES.teyvat);
  const rig = new WaterRig();
  const terrain = makeTerrain({ size: 220, segs: 220, height: shoreHeight, waterY: 0, env, caustics });
  scene.add(terrain);
  scatterRocks(scene, env, 0, shoreHeight, [[-6, -5, 1.6], [-2.5, -7.5, 0.9], [9, -9, 2.4], [14, -3, 1.1], [-18, -10, 2.0], [3, 3, 1.2], [27, -19, 1.4]]);
  const water = makeWater(env, rig, geo ?? waterPlane(1800), opts);
  scene.add(water.mesh);
  waterGui(ctx, water, (g) => {
    g.add(terrain.userData.caustics.uCausticStrength, 'value', 0, 2).name('caustics strength');
    g.add(terrain.userData.caustics.uCausticScale, 'value', 0.1, 2).name('caustics scale');
  });
  return finish(scene, rig, () => {});
}

// ---- 4: mirror lake ------------------------------------------------------------------------------------
function lakeHeight(x: number, z: number) {
  const r = Math.hypot(x, z);
  const isl = fbm2(x * 0.045 + 3, z * 0.045 + 7);
  return -0.55 + smooth(0.52, 0.75, isl) * 2.2 + smooth(55, 105, r) * 16 * (0.5 + fbm2(x * 0.02, z * 0.02)) + (noise2(x * 0.4, z * 0.4) - 0.5) * 0.12;
}
function ruin(env: Env, waterY: number) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xa9b0c9, roughness: 0.85 });
  const col = (x: number, z: number, h: number) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.85, h, 14, 6), mat);
    const p = m.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const k = 1 + (noise2(p.getY(i) * 1.3 + x, Math.atan2(p.getZ(i), p.getX(i)) * 2) - 0.5) * 0.16; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    m.geometry.computeVertexNormals();
    m.position.set(x, h / 2 - 0.8, z); m.castShadow = true; g.add(m);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.5, 2.1), mat); cap.position.set(x, h - 0.8 + 0.25, z); cap.castShadow = true; g.add(cap);
  };
  for (let i = 0; i < 6; i++) { col(-15 + i * 6, -14, i === 4 ? 5 : 11); }
  for (let i = 0; i < 5; i++) {
    if (i === 3) continue;
    // arch between neighbouring columns
    const arch = new THREE.Mesh(new THREE.TorusGeometry(3, 0.55, 8, 20, Math.PI), mat);
    arch.position.set(-12 + i * 6, 10.4, -14); arch.castShadow = true; g.add(arch);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(20, 1.1, 2), mat); lintel.position.set(-6, 14, -14); lintel.castShadow = true; g.add(lintel);
  return g;
}
function lakeDemo(ctx: Ctx): DemoInstance {
  const scene = new THREE.Scene();
  const env = buildEnv(scene, PALETTES.liurnia);
  const rig = new WaterRig();
  scene.add(makeTerrain({ size: 260, segs: 200, height: lakeHeight, waterY: 0, env, caustics: 0.15 }));
  scene.add(ruin(env, 0));
  scatterRocks(scene, env, 0, lakeHeight, [[6, 2, 1.5], [-9, 6, 1.0], [18, -8, 2.2], [-22, -4, 1.7], [2, -24, 2.6]]);
  const mist = makeMist(26, 150, 0.5, 0xdfe6ff, 0.2);
  scene.add(mist.group);
  const water = makeWater(env, rig, waterPlane(1800), {
    planar: true, shallow: 0x8fa6e6, deep: 0x2a3a82, depthFalloff: 1.1, clarity: 1.6, refract: 0.02,
    normalStrength: 0.05, normalScale: 0.09, reflectivity: 1, fresnelPow: 2.2, foamWidth: 0.1, foamLines: 0, glint: 0.5, spec: 0.3,
    wind: [0.006, 0.004],
  });
  scene.add(water.mesh);
  waterGui(ctx, water, (g) => {
    g.add(water.uniforms.uPlanar, 'value', 0, 1, 1).name('planar reflection');
    g.add(mist.group, 'visible').name('mist banks');
  });
  return finish(scene, rig, (_dt, t) => mist.update(t));
}

// ---- 5/6: river ------------------------------------------------------------------------------------------
const riverX = (z: number) => 11 * Math.sin(z * 0.055) + 4 * Math.sin(z * 0.021 + 1);
const riverY = (z: number) => -z * 0.045;
function riverHeight(x: number, z: number) {
  const d = Math.abs(x - riverX(z));
  const bank = 1.2 + 4.5 * fbm2(x * 0.04, z * 0.04) + smooth(14, 50, d) * 7;
  const bed = -1.5 + (fbm2(x * 0.3, z * 0.3, 2) - 0.5) * 0.7;
  return riverY(z) + bed + (bank - bed) * smooth(2.5, 9.5, d);
}
export function ribbon(xOf: (z: number) => number, yOf: (z: number) => number, z0: number, z1: number, half: number, across = 16): THREE.BufferGeometry {
  const rows = Math.round(Math.abs(z1 - z0));
  const pos: number[] = [], flow: number[] = [], idx: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const z = z0 + (z1 - z0) * (i / rows);
    const tx = xOf(z + 0.5) - xOf(z - 0.5), l = Math.hypot(tx, 1);
    for (let j = 0; j <= across; j++) {
      const s = (j / across) * 2 - 1;
      pos.push(xOf(z) + s * half * (1 / l), yOf(z), z - s * half * (tx / l));
      flow.push(tx / l, 1 - s * s, 1 / l);
    }
  }
  for (let i = 0; i < rows; i++) for (let j = 0; j < across; j++) {
    const a = i * (across + 1) + j, b = a + 1, c = a + across + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 3));
  g.setIndex(idx);
  return g;
}
function riverDemo(ctx: Ctx, night: boolean): DemoInstance {
  const scene = new THREE.Scene();
  const env = buildEnv(scene, night ? PALETTES.siofra : PALETTES.teyvat);
  const rig = new WaterRig();
  scene.add(makeTerrain({ size: 200, segs: 220, height: riverHeight, waterY: -100, env, caustics: 0 }));
  const spots: [number, number, number][] = [[riverX(-6) + 1.5, -6, 1.3], [riverX(4) - 2.2, 4, 0.9], [riverX(13) + 0.5, 13, 1.6], [riverX(-20) - 1, -20, 1.1], [riverX(26) + 2.5, 26, 1.2], [riverX(-34) + 2, -34, 1.5]];
  scatterRocks(scene, env, -100, (x, z) => riverHeight(x, z) + 0.9, spots);
  const water = makeWater(env, rig, ribbon(riverX, riverY, -99, 99, 11), night
    ? { flow: true, shallow: 0x5a78e0, deep: 0x1a1f7a, depthFalloff: 0.9, clarity: 1.1, normalMap: 'inhouse_normal_choppy.png', normalStrength: 0.12, normalScale: 0.1, reflectivity: 1, fresnelPow: 2.4, foamWidth: 0.3, foamLines: 0, glint: 0.7, spec: 0.5, foam: 0xcfd8ff, flowSpeed: 0.8 }
    : { flow: true, shallow: 0x4fe0d0, deep: 0x1560c8, depthFalloff: 0.8, clarity: 0.7, normalMap: 'inhouse_normal_choppy.png', normalStrength: 0.2, normalScale: 0.1, foamWidth: 0.45, foamLines: 0, flowSpeed: 1.2 });
  scene.add(water.mesh);
  waterGui(ctx, water, (g) => g.add(water.uniforms.uFlowSpeed, 'value', 0, 4).name('flow speed'));
  return finish(scene, rig, () => {});
}

// ---- 7: waterfall ---------------------------------------------------------------------------------------
const FALL_TOP = 13.2, FALL_Z = -9.4;
function fallHeight(x: number, z: number) {
  const edge = -8 + 2.2 * (fbm2(x * 0.09, 3.3) - 0.5) - Math.abs(x) * 0.05;
  const cliff = smooth(edge, edge - 2.2, z);
  const notch = (1 - smooth(3.2, 5, Math.abs(x)));
  const top = 14.2 + 3 * fbm2(x * 0.05, z * 0.05) - notch * 2.6;
  const pd = Math.hypot(x * 0.8, z - 3);
  const ground = 0.7 + 1.6 * fbm2(x * 0.06, z * 0.06) - 3.6 * (1 - smooth(5, 13.5, pd)) - 1.6 * (1 - smooth(2, 5, Math.abs(x))) * smooth(10, 16, z);
  return ground + (top - ground) * cliff;
}
function fallSheet(width: number, drop: number, reach: number, wob: number): THREE.BufferGeometry {
  const nx = 28, ny = 40;
  const g = new THREE.PlaneGeometry(1, 1, nx, ny);
  const p = g.attributes.position as THREE.BufferAttribute, uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i), v = 1 - uv.getY(i);          // v: 0 at the lip, 1 at the pool
    const t = v * 1.15 - 0.15;                          // a little run-up over the lip
    const y = t < 0 ? 0 : -drop * t * t;
    const z = t < 0 ? t * 6 : reach * t;
    p.setXYZ(i, (u - 0.5) * width * (1 + 0.12 * v), y, z + wob * Math.sin(u * 9 + v * 2) * v);
    uv.setY(i, v);
  }
  g.computeVertexNormals();
  return g;
}
function fallMaterial(env: Env, body: number, alpha: number, speed: number, thresh: number) {
  return new THREE.ShaderMaterial({
    transparent: true, side: THREE.DoubleSide, depthWrite: false,
    uniforms: { uTime, tNoise: { value: loadTex('inhouse_foam_noise.png') }, uBody: { value: new THREE.Color(body) }, uAlpha: { value: alpha }, uSpeed: { value: speed }, uThresh: { value: thresh }, uSunColor: env.skyUniforms.uSunColor },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tNoise; uniform float uTime, uAlpha, uSpeed, uThresh; uniform vec3 uBody, uSunColor; varying vec2 vUv;
      void main(){
        float fallv = sqrt(max(vUv.y,0.))*1.3;                 // accelerating fall
        vec3 a = texture2D(tNoise, vec2(vUv.x*1.4, fallv*0.55 - uTime*0.42*uSpeed)).rgb;
        vec3 b = texture2D(tNoise, vec2(vUv.x*2.6+.3, fallv*0.9 - uTime*0.63*uSpeed)).rgb;
        float streak = a.b*0.6 + b.b*0.4;
        float clump = a.r*0.5 + b.g*0.5;
        float white = smoothstep(uThresh, uThresh+0.12, streak + clump*0.25 + smoothstep(0.75,1.,vUv.y)*0.35 + smoothstep(0.12,0.,vUv.y)*0.2);
        vec3 col = mix(uBody, vec3(1.), white*0.92);
        col *= 0.9 + 0.1*uSunColor;
        // ragged edges and a few gaps so the cliff shows through
        float edge = smoothstep(0.,0.16,vUv.x)*smoothstep(1.,0.84,vUv.x);
        float al = smoothstep(0.30,0.48, edge*1.1 + (streak-0.5)*0.7) * mix(uAlpha, 1., white);
        al *= smoothstep(0.,0.05,vUv.y);
        gl_FragColor = vec4(col, al);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
function waterfallDemo(ctx: Ctx): DemoInstance {
  const scene = new THREE.Scene();
  const env = buildEnv(scene, { ...PALETTES.teyvat, sunDir: [0.5, 0.62, 0.6], rock: 0xb9b3c4 }); // sun on the cliff face
  const rig = new WaterRig();
  scene.add(makeTerrain({ size: 200, segs: 260, height: fallHeight, waterY: 0, env, caustics: 0.4 }));
  scatterRocks(scene, env, 0, fallHeight, [[-5.5, -5.5, 1.7], [5.2, -6, 1.4], [-9, 4, 1.2], [8.5, 8, 1.5], [1.5, -6.5, 0.8]]);

  const pool = makeWater(env, rig, waterPlane(400), { shallow: 0x48e8d2, deep: 0x0d5fd0, depthFalloff: 0.5, clarity: 0.45, foamWidth: 0.5 });
  pool.setEmitter(0, 0, 0, FALL_Z + 2.3, 5.5);
  scene.add(pool.mesh);
  // the stream that feeds the fall, on top of the cliff
  const upper = makeWater(env, rig, ribbon(() => 0, () => FALL_TOP, -70, FALL_Z - 0.2, 5, 8), { flow: true, shallow: 0x4fe0d0, deep: 0x1560c8, normalMap: 'inhouse_normal_choppy.png', foamLines: 0, flowSpeed: 1.6, foamWidth: 0.4 });
  scene.add(upper.mesh);

  const back = new THREE.Mesh(fallSheet(6.4, FALL_TOP, 2.0, 0.1), fallMaterial(env, 0x4fc4f2, 0.88, 1, 0.56));
  back.position.set(0, FALL_TOP, FALL_Z);
  const front = new THREE.Mesh(fallSheet(5.6, FALL_TOP, 2.5, 0.25), fallMaterial(env, 0x9be4ff, 0.0, 1.35, 0.50));
  front.position.set(0, FALL_TOP + 0.02, FALL_Z + 0.05);
  back.renderOrder = 1; front.renderOrder = 2;
  scene.add(back, front);

  // spray at the base: soft sprites that rise, spread and fade
  const sprayMat = new THREE.SpriteMaterial({ map: softSprite(), color: 0xffffff, transparent: true, depthWrite: false, opacity: 0.3 });
  const spray: { s: THREE.Sprite; ph: number; x: number; sp: number }[] = [];
  for (let i = 0; i < 46; i++) {
    const s = new THREE.Sprite(sprayMat.clone());
    s.renderOrder = 3; scene.add(s);
    spray.push({ s, ph: Math.random(), x: (Math.random() - 0.5) * 7, sp: 0.25 + Math.random() * 0.25 });
  }
  const params = { spray: true };
  ctx.gui.add(params, 'spray').onChange((v: boolean) => spray.forEach((p) => (p.s.visible = v)));
  ctx.gui.add(front, 'visible').name('front streak layer');
  const fu = (front.material as THREE.ShaderMaterial).uniforms.uSpeed;
  ctx.gui.add((back.material as THREE.ShaderMaterial).uniforms.uSpeed, 'value', 0, 3).name('fall speed').onChange((v: number) => (fu.value = v * 1.35));
  ctx.gui.add((back.material as THREE.ShaderMaterial).uniforms.uThresh, 'value', 0.3, 0.8).name('white amount (inv)');
  const f = ctx.gui.addFolder('pool water'); f.close();
  waterGui({ ...ctx, gui: f }, pool);
  return finish(scene, rig, (_dt, t) => {
    for (const p of spray) {
      const k = (t * p.sp + p.ph) % 1;
      p.s.position.set(p.x * (1 + k * 0.6), 0.3 + k * 4.2, FALL_Z + 2.4 + k * 2.2);
      const sc = 1.6 + k * 3.6; p.s.scale.set(sc, sc, 1);
      (p.s.material as THREE.SpriteMaterial).opacity = 0.26 * Math.sin(k * Math.PI) ** 1.5;
    }
  });
}

// ---- 8: interactive ripples --------------------------------------------------------------------------------
function poolHeight(x: number, z: number) {
  const r = Math.hypot(x, z);
  return -2.2 + smooth(11, 21, r + 2.5 * fbm2(x * 0.1, z * 0.1)) * 3.2 + (fbm2(x * 0.2, z * 0.2, 3) - 0.5) * 0.3;
}
function ripplesDemo(ctx: Ctx): DemoInstance {
  const scene = new THREE.Scene();
  const env = buildEnv(scene, PALETTES.teyvat);
  const rig = new WaterRig();
  const SIZE = 44;
  const sim = new RippleSim(0, 0, SIZE, 1.6);
  const terrain = makeTerrain({ size: 160, segs: 200, height: poolHeight, waterY: 0, env, caustics: 1.1 });
  const cu = terrain.userData.caustics;
  cu.uCausticTex.value = sim.caustics.texture; cu.uCausticTexOn.value = 1; cu.uCausticRect.value = sim.rect;
  scene.add(terrain);
  scatterRocks(scene, env, 0, poolHeight, [[-7, -6, 1.3], [8, 5, 1.0]]);
  const water = makeWater(env, rig, waterPlane(SIZE, 255), { shallow: 0x58efd8, deep: 0x1877d8, depthFalloff: 0.75, clarity: 0.42, foamWidth: 0.25, foamLines: 0, normalStrength: 0.05, refract: 0.1, glint: 0.8 });
  water.uniforms.tRipple.value = sim.texture; water.uniforms.uRippleOn.value = 1; water.uniforms.uRippleRect.value = sim.rect;
  scene.add(water.mesh);

  // a wading "character" stand-in that leaves a wake
  const orb = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 1.3, 6, 14), new THREE.MeshStandardMaterial({ color: 0xffd36a, roughness: 0.5 }));
  orb.castShadow = true; scene.add(orb);
  const params = { wader: true, rain: true, 'drop strength': 0.12, 'sim caustics': true };
  ctx.gui.add(params, 'wader').onChange((v: boolean) => (orb.visible = v));
  ctx.gui.add(params, 'rain');
  ctx.gui.add(params, 'drop strength', 0.02, 0.4);
  ctx.gui.add(params, 'sim caustics').onChange((v: boolean) => (cu.uCausticTexOn.value = v ? 1 : 0));
  ctx.gui.add(cu.uCausticStrength, 'value', 0, 3).name('caustics strength');
  ctx.gui.add(water.uniforms.uRippleDisp, 'value', 0, 2).name('ripple height');

  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3(), ndc = new THREE.Vector2();
  const pointer = (e: PointerEvent, strength: number) => {
    const r = ctx.canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, ctx.camera);
    if (ray.ray.intersectPlane(plane, hit) && Math.abs(hit.x) < SIZE / 2 && Math.abs(hit.z) < SIZE / 2) sim.drop(hit.x, hit.z, strength);
  };
  const onMove = (e: PointerEvent) => { if (e.buttons === 0) pointer(e, params['drop strength'] * 0.35); };
  const onDown = (e: PointerEvent) => pointer(e, params['drop strength'] * 1.5);
  ctx.canvas.addEventListener('pointermove', onMove);
  ctx.canvas.addEventListener('pointerdown', onDown);

  const tex = () => { water.uniforms.tRipple.value = sim.texture; };
  return finish(scene, rig, (dt, t) => {
    const a = t * 0.45;
    orb.position.set(Math.sin(a) * 8, 0.25, Math.sin(a * 2) * 5);
    if (params.wader) sim.drop(orb.position.x, orb.position.z, -0.1);
    if (params.rain && Math.random() < 0.5) sim.drop((Math.random() - 0.5) * SIZE * 0.9, (Math.random() - 0.5) * SIZE * 0.9, 0.1);
    sim.update(ctx.renderer, dt); tex();
  }, () => { sim.dispose(); ctx.canvas.removeEventListener('pointermove', onMove); ctx.canvas.removeEventListener('pointerdown', onDown); });
}

export const inhouseDemos: DemoDef[] = [
  {
    id: 'shore', title: 'Stylised shore (Genshin-style)', kind: 'in-house',
    blurb: 'Depth-coloured water: turquoise shallows to azure deep, refraction of the sand bed, soft shore foam with lapping lines, hard sun glints, analytic sky reflection.',
    camera: { pos: [-13, 3.4, 9], target: [6, 0, -9] },
    create: (ctx) => shoreDemo(ctx, {}, 0.45),
  },
  {
    id: 'toon', title: 'Toon / cel water', kind: 'in-house',
    blurb: 'Same shader with banded depth colour, hard-edged foam and drifting Voronoi cell foam on open water.',
    camera: { pos: [-13, 5, 9], target: [6, 0, -9] },
    create: (ctx) => shoreDemo(ctx, { toon: 1, foamWidth: 0.8, normalStrength: 0.1, glint: 0.4, shallow: 0x4cf0dc, deep: 0x1672e0 }, 0.3),
  },
  {
    id: 'caustics', title: 'Caustics in clear shallows', kind: 'in-house',
    blurb: 'Procedural caustic web (warped Voronoi, slight RGB split) projected on everything below the water line; very clear water so the bed reads.',
    camera: { pos: [-4, 2.6, 1], target: [3, -0.8, -9] },
    create: (ctx) => shoreDemo(ctx, { clarity: 0.14, depthFalloff: 0.22, refract: 0.08, foamWidth: 0.35, reflectivity: 0.6 }, 1.3),
  },
  {
    id: 'lake', title: 'Mirror lake with mist (Liurnia-style)', kind: 'in-house',
    blurb: 'Shallow still lake with a real planar reflection pass (half resolution), ripple-distorted, under luminous violet haze with drifting mist banks.',
    camera: { pos: [14, 3.2, 16], target: [-4, 4, -14] },
    create: lakeDemo,
  },
  {
    id: 'river', title: 'Flow-mapped river', kind: 'in-house',
    blurb: 'Ribbon mesh following a curve downhill; normals and foam streaks are advected along per-vertex flow (two-phase flow mapping), faster mid-stream; foam collects round rocks.',
    camera: { pos: [17, 1.4, 36], target: [7, -0.6, 6] },
    create: (ctx) => riverDemo(ctx, false),
  },
  {
    id: 'river-night', title: 'Starlit river (Siofra-style)', kind: 'in-house',
    blurb: 'The same river under a false night sky: strongly reflective shallow water picking up stars and violet nebula, cool glints.',
    camera: { pos: [17, 1.0, 36], target: [7, 0.6, 6] },
    create: (ctx) => riverDemo(ctx, true),
  },
  {
    id: 'waterfall', title: 'Waterfall and plunge pool', kind: 'in-house',
    blurb: 'Two scrolling streak sheets on a ballistic curve, ragged alpha edges, sprite spray, and a foam emitter in the pool shader that churns foam and sends out rings.',
    camera: { pos: [10, 4.5, 15], target: [0, 5.5, -8] },
    create: waterfallDemo,
  },
  {
    id: 'ripples', title: 'Interactive ripples + simulated caustics', kind: 'in-house',
    blurb: 'GPU wave simulation (256² heightfield). Move the mouse over the water or click to drop; the capsule leaves a wake. Caustics on the bed are computed from the same heightfield.',
    camera: { pos: [0, 6, 15], target: [0, -1, 0] },
    create: ripplesDemo,
  },
  {
    id: 'ocean', title: 'Gerstner swell on a coast', kind: 'in-house',
    blurb: 'Four Gerstner waves displace a 300×300 grid; crest foam from wave steepness; same depth colouring and shore foam where the swell meets the beach.',
    camera: { pos: [-20, 5, -6], target: [8, 0, -22] },
    create: (ctx) => {
      const g = new THREE.PlaneGeometry(500, 500, 300, 300); g.rotateX(-Math.PI / 2);
      return shoreDemo(ctx, { gerstner: [[1, 0.6, 0.16, 26], [0.5, 1, 0.13, 15], [-0.4, 1, 0.1, 8], [0.9, -0.3, 0.08, 4.5]], normalStrength: 0.16, foamWidth: 0.7, deep: 0x0a49b8 }, 0.3, g);
    },
  },
];
