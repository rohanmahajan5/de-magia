import * as THREE from 'three';
import { BASE, buildStage, loadGltf, loadMannequin, type DemoDef } from '../common';
import { addSoftBones, findSoftBones, SpringBone, surfacePoint, type SoftSpot, type SpringParams } from '../springbone';

type Motion = 'jog' | 'sprint' | 'dance' | 'punches' | 'idle';
const CLIP: Record<Motion, string> = { jog: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop', dance: 'Dance_Loop', punches: 'Punch_Jab', idle: 'Idle_Loop' };

const FIGHTER_URL = `${BASE}inhouse/fighter.glb`;

/**
 * Soft-tissue secondary motion (bust, glutes) as spring bones. The solver only needs helper bones with skin weights:
 * the in-house adult female fighter gets them in Blender (Breast.L/R, Glute.L/R); until that file lands, the same
 * bones are added to the adult UAL mannequin in code so the solver can be judged.
 */
export const jiggle: DemoDef = {
  id: 'jiggle',
  group: 'Secondary motion',
  title: 'Soft-body jiggle (bust, glutes)',
  tag: 'spring bones on Breast.L/R, Glute.L/R helper bones',
  blurb:
    'Chest and glute helper bones driven by a damped spring on the bone tail, so soft tissue lags behind the body and settles. Left: the UAL mannequin with the four helper bones and their skin weights added in code, as a stand-in. Right: the in-house adult female fighter from the Blender session (public/inhouse/fighter.glb, separate PR), picked up by bone name when that file is present.',
  keys: '1-5: motion · Space: hop · drag to orbit · sliders change the spring live',
  async create(ctx) {
    const { scene, camera, controls } = ctx;
    buildStage(ctx);

    // Stand-in: UAL mannequin plus helper bones placed on its surface.
    const man = await loadMannequin(0xf6e3d3, 0xe0607a);
    const chestY = man.bones.get('DEF-spine.003')!.getWorldPosition(new THREE.Vector3()).y + 0.05;
    const hipY = man.bones.get('DEF-hips')!.getWorldPosition(new THREE.Vector3()).y - 0.03;
    const fwd = new THREE.Vector3(0, 0, 1);
    const back = new THREE.Vector3(0, 0, -1);
    const spots: SoftSpot[] = [];
    for (const [side, sx] of [['L', 1], ['R', -1]] as const) {
      spots.push({ name: `Breast.${side}`, parent: 'DEF-spine.003', center: surfacePoint(man.root, sx * 0.085, chestY, fwd), out: fwd, radius: 0.1, weight: 0.9 });
      spots.push({ name: `Glute.${side}`, parent: 'DEF-hips', center: surfacePoint(man.root, sx * 0.09, hipY, back), out: back, radius: 0.12, weight: 0.8 });
    }
    addSoftBones(man.root, man.bones, spots);
    man.root.position.set(-0.8, 0, 0);
    scene.add(man.root);
    const springs = findSoftBones(man.root).map((b) => new SpringBone(b, new THREE.Vector3(0, 0.09, 0)));

    // In-house fighter (optional: lives on the Blender session's branch until it merges).
    let fighter: THREE.Object3D | null = null;
    let fighterMixer: THREE.AnimationMixer | null = null;
    let fighterSprings: SpringBone[] = [];
    let fighterNote = 'in-house fighter  public/inhouse/fighter.glb not present (it is added by the in-house art PR)';
    try {
      const head = await fetch(FIGHTER_URL, { method: 'HEAD' });
      if (head.ok && !(head.headers.get('content-type') ?? '').includes('html')) {
        const g = await loadGltf(FIGHTER_URL);
        fighter = g.scene;
        fighter.position.set(0.8, 0, 0);
        fighter.traverse((o) => {
          o.frustumCulled = false;
          if ((o as THREE.Mesh).isMesh) o.castShadow = true;
        });
        scene.add(fighter);
        fighterSprings = findSoftBones(fighter).map((b) => new SpringBone(b));
        fighterNote = `in-house fighter  ${fighterSprings.length} soft bones: ${fighterSprings.map((s) => (s.bone.userData.name as string) ?? s.bone.name).join(', ')}`;
        // The fighter is skinned to the UAL rig, so the mannequin's clips bind by bone name.
        fighterMixer = new THREE.AnimationMixer(fighter);
      }
    } catch (err) {
      fighterNote = `in-house fighter  failed to load: ${(err as Error).message}`;
    }

    const opt = { enabled: true, motion: 'jog' as Motion, tempo: 1, stiffness: 9, drag: 0.18, gravity: 2, maxAngle: 22, slowMo: false, markers: false };
    const motions: Motion[] = ['jog', 'sprint', 'dance', 'punches', 'idle'];
    let fighterAction: THREE.AnimationAction | null = null;
    const setMotion = (m: Motion): void => {
      opt.motion = m;
      man.play(CLIP[m], 0.2);
      if (fighterMixer) {
        const next = fighterMixer.clipAction(man.clips.get(CLIP[m])!);
        next.reset().fadeIn(0.2).play();
        if (fighterAction && fighterAction !== next) fighterAction.fadeOut(0.2);
        fighterAction = next;
      }
    };
    setMotion('jog');

    const g = ctx.gui;
    g.add(opt, 'enabled').name('springs on').onChange(() => [...springs, ...fighterSprings].forEach((s) => s.reset()));
    g.add(opt, 'motion', motions).listen().onChange(setMotion);
    g.add(opt, 'tempo', 0.3, 2);
    g.add(opt, 'stiffness', 1, 30);
    g.add(opt, 'drag', 0.02, 0.6);
    g.add(opt, 'gravity', 0, 10);
    g.add(opt, 'maxAngle', 3, 45).name('max swing (deg)');
    g.add(opt, 'markers').name('show helper bones');
    g.add(opt, 'slowMo').name('slow motion');

    const markerMat = new THREE.MeshBasicMaterial({ color: 0xff3d7a, depthTest: false });
    const markers = springs.map((s) => {
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.09, 8).translate(0, 0.045, 0), markerMat);
      m.renderOrder = 10;
      s.bone.add(m);
      return m;
    });

    let hopT = -1;
    ctx.onKey((code) => {
      const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(code);
      if (i >= 0) setMotion(motions[i]);
      if (code === 'Space') hopT = 0;
    });
    camera.position.set(0.6, 1.4, 2.4);
    controls.target.set(-0.2, 1.05, 0);

    return {
      update(dt) {
        if (opt.slowMo) dt *= 0.25;
        let hop = 0;
        if (hopT >= 0) {
          hopT += dt;
          hop = Math.max(0, Math.sin((hopT / 0.5) * Math.PI)) * 0.3;
          if (hopT > 0.5) hopT = -1;
        }
        markers.forEach((m) => (m.visible = opt.markers));
        man.mixer.update(dt * opt.tempo);
        man.root.position.y = hop;
        man.root.updateMatrixWorld(true);
        if (fighter) {
          fighterMixer?.update(dt * opt.tempo);
          fighter.position.y = hop;
          fighter.updateMatrixWorld(true);
        }
        if (opt.enabled) {
          const p: SpringParams = { stiffness: opt.stiffness, drag: opt.drag, gravity: opt.gravity, maxAngle: THREE.MathUtils.degToRad(opt.maxAngle) };
          // Fixed ~120 Hz substeps keep the spring independent of frame rate.
          const n = Math.max(1, Math.min(12, Math.round(dt * 120)));
          for (let i = 0; i < n; i++) [...springs, ...fighterSprings].forEach((s) => s.update(dt / n, p));
        }
        ctx.hud([
          `stand-in bones    ${springs.map((s) => s.bone.name).join(', ')}`,
          `swing (deg)       ${springs.map((s) => THREE.MathUtils.radToDeg(s.swing).toFixed(1)).join(' / ')}`,
          fighterNote,
          ...(fighterSprings.length ? [`fighter swing     ${fighterSprings.map((s) => THREE.MathUtils.radToDeg(s.swing).toFixed(1)).join(' / ')}`] : []),
        ]);
      },
      dispose() {
        markerMat.dispose();
      },
    };
  },
};
