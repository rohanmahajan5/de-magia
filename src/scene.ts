import * as THREE from 'three';
import { Direction, FighterState, Pillar, TraditionId } from './types';
import { TRADITION_META } from './skills';

export interface FighterRig {
  root: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftHandOrb: THREE.Mesh;
  rightHandOrb: THREE.Mesh;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  halo: THREE.Group;
  wardShell: THREE.Mesh;
  bindRing: THREE.Mesh;
  channelBlade: THREE.Mesh;
  bodyMats: THREE.MeshToonMaterial[];
}

export function createToonGradientMap(): THREE.DataTexture {
  // 4-band crisp Genshin-like cel shading ramp
  const colors = new Uint8Array([
    72, 72, 85, 255,
    132, 132, 145, 255,
    206, 204, 210, 255,
    255, 252, 244, 255,
  ]);
  const tex = new THREE.DataTexture(colors, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

function createArenaFloorTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Weathered Elden Ring sanctuary slate stone
  const grad = ctx.createRadialGradient(size / 2, size / 2, 40, size / 2, size / 2, size / 2);
  grad.addColorStop(0, '#3a332d');
  grad.addColorStop(0.55, '#2b2625');
  grad.addColorStop(1, '#1d191b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Stone grain & tile seams
  ctx.strokeStyle = 'rgba(12, 10, 12, 0.45)';
  ctx.lineWidth = 2;
  for (let r = 80; r <= 480; r += 68) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(size / 2 + Math.cos(a) * 80, size / 2 + Math.sin(a) * 80);
    ctx.lineTo(size / 2 + Math.cos(a) * 490, size / 2 + Math.sin(a) * 490);
    ctx.stroke();
  }

  // Glowing gilded esoteric inlays (Sacred Geometry + Tree of Life + Lotus)
  ctx.strokeStyle = 'rgba(235, 192, 105, 0.48)';
  ctx.lineWidth = 3;
  [115, 240, 395, 468].forEach((r) => {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
    ctx.stroke();
  });

  // 6-point hexagram (Kabbalistic star)
  for (let offset = 0; offset < 2; offset++) {
    ctx.beginPath();
    for (let i = 0; i <= 3; i++) {
      const a = (i / 3) * Math.PI * 2 + (offset * Math.PI) / 3 - Math.PI / 2;
      const x = size / 2 + Math.cos(a) * 238;
      const y = size / 2 + Math.sin(a) * 238;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // 8-petal Vedic lotus in the center
  ctx.strokeStyle = 'rgba(240, 145, 84, 0.36)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.ellipse(
      size / 2 + Math.cos(a) * 68,
      size / 2 + Math.sin(a) * 68,
      44,
      16,
      a,
      0,
      Math.PI * 2
    );
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  return tex;
}

export interface WorldHandles {
  scene: THREE.Scene;
  pillars: Pillar[];
  embers: THREE.Points;
  erdtreeGlow: THREE.Mesh;
  toonMap: THREE.DataTexture;
}

export function buildSanctuaryWorld(): WorldHandles {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1b1518);
  scene.fog = new THREE.FogExp2(0x271d1b, 0.0175);

  const toonMap = createToonGradientMap();

  // Golden-twilight Elden Ring sky dome
  const skyGeo = new THREE.SphereGeometry(140, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x141322) },
      midColor: { value: new THREE.Color(0x3a2626) },
      horizonColor: { value: new THREE.Color(0xd99b4e) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos).y;
        vec3 col = mix(horizonColor, midColor, smoothstep(-0.05, 0.24, h));
        col = mix(col, topColor, smoothstep(0.22, 0.72, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  // Distant luminous Erdtree-inspired Golden Pillar / Celestial Spire on horizon
  const spireGeo = new THREE.ConeGeometry(16, 85, 8, 1, true);
  const spireMat = new THREE.MeshBasicMaterial({
    color: 0xf4c36a,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const erdtreeGlow = new THREE.Mesh(spireGeo, spireMat);
  erdtreeGlow.position.set(0, 34, -82);
  scene.add(erdtreeGlow);

  // Lighting: Warm golden sun key + cool twilight sky fill + subtle rim
  const hemi = new THREE.HemisphereLight(0x8b95c9, 0x3b281e, 0.95);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffcf87, 2.3);
  sun.position.set(16, 30, -24);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 90;
  sun.shadow.camera.left = -28;
  sun.shadow.camera.right = 28;
  sun.shadow.camera.top = 28;
  sun.shadow.camera.bottom = -28;
  sun.shadow.bias = -0.0008;
  scene.add(sun);

  const rim = new THREE.DirectionalLight(0x7aa4e8, 0.75);
  rim.position.set(-20, 14, 22);
  scene.add(rim);

  // Main Sanctuary Courtyard Floor (radius 22m)
  const floorTex = createArenaFloorTexture();
  const floorGeo = new THREE.CylinderGeometry(23, 24.5, 1.4, 32);
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.86,
    metalness: 0.12,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.y = -0.7;
  floor.receiveShadow = true;
  scene.add(floor);

  // Rim stone curb + monumental broken sanctuary arches around perimeter
  const stoneMat = new THREE.MeshToonMaterial({
    color: 0x564e48,
    gradientMap: toonMap,
  });
  const trimGoldMat = new THREE.MeshStandardMaterial({
    color: 0xd9ae62,
    emissive: 0x5c3c11,
    emissiveIntensity: 0.45,
    metalness: 0.65,
    roughness: 0.35,
  });

  const archCount = 12;
  for (let i = 0; i < archCount; i++) {
    const angle = (i / archCount) * Math.PI * 2;
    const dist = 23.2;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;

    const colGroup = new THREE.Group();
    colGroup.position.set(x, 0, z);
    colGroup.rotation.y = -angle + Math.PI / 2;

    const isBroken = i % 3 === 1;
    const h = isBroken ? 5.2 + (i % 2) * 1.4 : 10.5;
    const col = new THREE.Mesh(new THREE.BoxGeometry(1.4, h, 1.4), stoneMat);
    col.position.y = h / 2;
    col.castShadow = true;
    col.receiveShadow = true;
    colGroup.add(col);

    // Gilded rune ring around perimeter column
    const band = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.22, 1.52), trimGoldMat);
    band.position.y = 3.2;
    colGroup.add(band);

    // Connecting lintel arch on intact columns
    if (!isBroken) {
      const arch = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.1, 1.25), stoneMat);
      arch.position.set(2.8, 10.4, 0);
      arch.rotation.z = 0.08;
      arch.castShadow = true;
      colGroup.add(arch);
    }

    // Flickering golden brazier every 2nd column
    if (i % 2 === 0) {
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.35, 0.55, 8), stoneMat);
      bowl.position.set(0, 1.35, 1.45);
      colGroup.add(bowl);

      const flame = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.35, 0),
        new THREE.MeshBasicMaterial({ color: 0xffb84d })
      );
      flame.position.set(0, 1.9, 1.45);
      colGroup.add(flame);
    }

    scene.add(colGroup);
  }

  // 6 Destructible Tactical Cover Pillars inside the arena
  const pillars: Pillar[] = [];
  const pillarCoords: [number, number][] = [
    [-8.5, -5.5],
    [8.5, -5.5],
    [-11.5, 1.5],
    [11.5, 1.5],
    [-7.5, 8.2],
    [7.5, 8.2],
  ];

  pillarCoords.forEach(([px, pz], idx) => {
    const group = new THREE.Group();
    group.position.set(px, 0, pz);

    const pBase = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.25, 0.6, 8), stoneMat);
    pBase.position.y = 0.3;
    pBase.castShadow = true;
    pBase.receiveShadow = true;
    group.add(pBase);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.96, 4.4, 8), stoneMat);
    shaft.position.y = 2.8;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    group.add(shaft);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 0.92, 0.55, 8), stoneMat);
    cap.position.y = 5.2;
    cap.castShadow = true;
    group.add(cap);

    // Emissive rune fracture band that glows brighter as pillar takes damage
    const crackMat = new THREE.MeshStandardMaterial({
      color: 0xe5be73,
      emissive: 0xf2a93b,
      emissiveIntensity: 0.25,
      roughness: 0.4,
    });
    const runeBand = new THREE.Mesh(new THREE.TorusGeometry(0.94, 0.06, 6, 16), crackMat);
    runeBand.rotation.x = Math.PI / 2;
    runeBand.position.y = 2.6;
    group.add(runeBand);

    scene.add(group);
    pillars.push({
      id: idx,
      pos: new THREE.Vector3(px, 0, pz),
      radius: 1.05,
      height: 5.5,
      hp: 80,
      maxHp: 80,
      destroyed: false,
      mesh: group,
      crackMat,
    });
  });

  // Floating golden ash / Erdtree embers drifting upward
  const emberCount = 190;
  const emberPos = new Float32Array(emberCount * 3);
  for (let i = 0; i < emberCount; i++) {
    emberPos[i * 3] = (Math.random() - 0.5) * 46;
    emberPos[i * 3 + 1] = Math.random() * 14;
    emberPos[i * 3 + 2] = (Math.random() - 0.5) * 46;
  }
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  const emberMat = new THREE.PointsMaterial({
    color: 0xf7cf78,
    size: 0.14,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const embers = new THREE.Points(emberGeo, emberMat);
  scene.add(embers);

  return { scene, pillars, embers, erdtreeGlow, toonMap };
}

export function createFighterRig(
  isPlayer: boolean,
  toonMap: THREE.DataTexture
): FighterRig {
  const root = new THREE.Group();
  const bodyMats: THREE.MeshToonMaterial[] = [];

  const mainColor = isPlayer ? 0x26324d : 0x3b1822;
  const cloakColor = isPlayer ? 0xd9ccb4 : 0x1e161d;
  const accentColor = isPlayer ? 0xe5be73 : 0xe05a47;

  const mainMat = new THREE.MeshToonMaterial({ color: mainColor, gradientMap: toonMap });
  const cloakMat = new THREE.MeshToonMaterial({ color: cloakColor, gradientMap: toonMap });
  const accentMat = new THREE.MeshToonMaterial({ color: accentColor, gradientMap: toonMap });
  bodyMats.push(mainMat, cloakMat, accentMat);

  // Legs
  const legGeo = new THREE.CapsuleGeometry(0.14, 0.56, 6, 10);
  const leftLeg = new THREE.Mesh(legGeo, mainMat);
  leftLeg.position.set(-0.18, 0.45, 0);
  leftLeg.castShadow = true;
  root.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, mainMat);
  rightLeg.position.set(0.18, 0.45, 0);
  rightLeg.castShadow = true;
  root.add(rightLeg);

  // Torso group
  const torso = new THREE.Group();
  torso.position.y = 1.15;
  root.add(torso);

  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.74, 10), mainMat);
  chest.castShadow = true;
  torso.add(chest);

  // Stylized shoulder mantle / Genshin-meets-Elden-Ring cape
  const mantle = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.82, 10, 1, true), cloakMat);
  mantle.position.y = -0.1;
  mantle.castShadow = true;
  torso.add(mantle);

  const sash = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.055, 6, 14), accentMat);
  sash.rotation.x = Math.PI / 2;
  sash.position.y = -0.26;
  torso.add(sash);

  // Head + mystic hood / crown
  const head = new THREE.Group();
  head.position.y = 0.58;
  torso.add(head);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), cloakMat);
  skull.castShadow = true;
  head.add(skull);

  // Glowing visor / eyes
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.055, 0.14),
    new THREE.MeshBasicMaterial({ color: isPlayer ? 0xffe4a0 : 0xff6b4a })
  );
  visor.position.set(0, 0.02, 0.15);
  head.add(visor);

  // Circlet / Crown
  const crown = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 6, 16), accentMat);
  crown.rotation.x = Math.PI / 2 - 0.18;
  crown.position.y = 0.12;
  head.add(crown);

  // Arms + glowing esoteric hand foci
  const makeArm = (side: -1 | 1) => {
    const armGroup = new THREE.Group();
    armGroup.position.set(side * 0.38, 0.22, 0);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.44, 6, 8), mainMat);
    upper.position.y = -0.24;
    upper.castShadow = true;
    armGroup.add(upper);

    const gauntlet = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.09, 0.24, 8), accentMat);
    gauntlet.position.y = -0.5;
    armGroup.add(gauntlet);

    const orb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11, 0),
      new THREE.MeshBasicMaterial({ color: accentColor })
    );
    orb.position.set(0, -0.66, 0.08);
    armGroup.add(orb);

    torso.add(armGroup);
    return { armGroup, orb };
  };

  const left = makeArm(-1);
  const right = makeArm(1);

  // Floating Esoteric Halo behind back
  const halo = new THREE.Group();
  halo.position.set(0, 0.35, -0.34);
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.46, 0.022, 6, isPlayer ? 6 : 8),
    new THREE.MeshBasicMaterial({ color: accentColor })
  );
  const innerRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.28, 0.016, 6, 16),
    new THREE.MeshBasicMaterial({ color: 0xfff0c2 })
  );
  halo.add(outerRing, innerRing);
  torso.add(halo);

  // 3D Channel Aura Blade (shows Left/High/Right stance right on the character)
  const channelBlade = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 1.05, 0.22),
    new THREE.MeshBasicMaterial({
      color: accentColor,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
    })
  );
  channelBlade.position.set(0.55, 0.15, 0.45);
  torso.add(channelBlade);

  // Chesed Reflective Ward dome
  const wardShell = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.18, 1),
    new THREE.MeshBasicMaterial({
      color: 0xf2c96b,
      wireframe: true,
      transparent: true,
      opacity: 0.48,
    })
  );
  wardShell.position.y = 1.1;
  wardShell.visible = false;
  root.add(wardShell);

  // Yesod Spatial Bind ground ring
  const bindRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.95, 0.05, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0xf2c96b })
  );
  bindRing.rotation.x = Math.PI / 2;
  bindRing.position.y = 0.08;
  bindRing.visible = false;
  root.add(bindRing);

  return {
    root,
    torso,
    head,
    leftArm: left.armGroup,
    rightArm: right.armGroup,
    leftHandOrb: left.orb,
    rightHandOrb: right.orb,
    leftLeg,
    rightLeg,
    halo,
    wardShell,
    bindRing,
    channelBlade,
    bodyMats,
  };
}

export function animateFighterRig(
  rig: FighterRig,
  state: FighterState,
  time: number,
  activeTradition: TraditionId
): void {
  rig.root.position.copy(state.pos);
  rig.root.rotation.y = state.facing;

  // Halo spin
  rig.halo.rotation.z = time * (state.id === 'player' ? 0.9 : -0.75);
  const tradColor = TRADITION_META[activeTradition].colorNum;
  if (state.id === 'player') {
    (rig.leftHandOrb.material as THREE.MeshBasicMaterial).color.setHex(tradColor);
    (rig.rightHandOrb.material as THREE.MeshBasicMaterial).color.setHex(tradColor);
  }

  // Ward & Bind visibility
  rig.wardShell.visible = state.wardActive > 0;
  if (rig.wardShell.visible) {
    rig.wardShell.rotation.y = time * 1.4;
  }
  rig.bindRing.visible = state.bindTimer > 0;
  if (rig.bindRing.visible) {
    rig.bindRing.rotation.z = -time * 2.2;
  }

  // Walking stride
  const speed = Math.hypot(state.vel.x, state.vel.z);
  const stride = Math.sin(time * 10) * Math.min(1, speed / 6) * 0.5;
  rig.leftLeg.rotation.x = stride;
  rig.rightLeg.rotation.x = -stride;

  // Idle breathing
  rig.torso.position.y = 1.15 + Math.sin(time * 3.2) * 0.03;
  rig.torso.rotation.set(0, 0, 0);

  // Channel stance positioning (Left / High / Right)
  const dir: Direction = state.channel;
  const bladeMat = rig.channelBlade.material as THREE.MeshBasicMaterial;
  if (dir === 'left') {
    rig.channelBlade.position.set(-0.62, 0.12, 0.45);
    rig.channelBlade.rotation.set(0.2, 0, 0.45);
    rig.leftArm.rotation.set(-0.9, 0.25, -0.35);
    rig.rightArm.rotation.set(-0.4, -0.2, 0.2);
  } else if (dir === 'right') {
    rig.channelBlade.position.set(0.62, 0.12, 0.45);
    rig.channelBlade.rotation.set(0.2, 0, -0.45);
    rig.rightArm.rotation.set(-0.9, -0.25, 0.35);
    rig.leftArm.rotation.set(-0.4, 0.2, -0.2);
  } else {
    rig.channelBlade.position.set(0, 0.72, 0.45);
    rig.channelBlade.rotation.set(0.25, 0, Math.PI / 2);
    rig.leftArm.rotation.set(-2.2, 0.2, -0.25);
    rig.rightArm.rotation.set(-2.2, -0.2, 0.25);
  }

  // Blocking posture
  if (state.blocking) {
    rig.torso.rotation.x = 0.12;
    bladeMat.color.setHex(0x57d6b3);
    bladeMat.opacity = 0.92;
  } else {
    bladeMat.color.setHex(state.id === 'player' ? tradColor : 0xe05a47);
    bladeMat.opacity = 0.55;
  }

  // Action animations (windup, active strike, cast, stagger)
  if (state.action) {
    const a = state.action;
    const isWindup = a.elapsed < a.windup;
    const isActive = a.elapsed >= a.windup && a.elapsed < a.windup + a.active;

    if (a.type === 'stagger') {
      rig.torso.rotation.x = -0.35;
      rig.leftArm.rotation.set(-0.4, 0, -0.9);
      rig.rightArm.rotation.set(-0.4, 0, 0.9);
    } else if (a.type === 'dash') {
      rig.torso.rotation.x = 0.42;
    } else if (a.type === 'light_melee' || a.type === 'heavy_melee' || a.type === 'guard_break') {
      if (isWindup) {
        const p = a.elapsed / Math.max(0.01, a.windup);
        rig.torso.rotation.y = dir === 'left' ? -0.65 * p : dir === 'right' ? 0.65 * p : 0;
        rig.torso.rotation.x = -0.22 * p;
        // Bright red/gold telegraph on blade during windup
        if (state.id === 'rival') {
          const inParry = a.windup - a.elapsed <= 0.24;
          bladeMat.color.setHex(inParry ? 0xfff3b0 : 0xff3b30);
          bladeMat.opacity = 1.0;
        }
      } else if (isActive) {
        rig.torso.rotation.y = dir === 'left' ? 0.85 : dir === 'right' ? -0.85 : 0;
        rig.torso.rotation.x = 0.34;
        rig.leftArm.rotation.x = -1.65;
        rig.rightArm.rotation.x = -1.65;
      }
    } else if (
      a.type === 'ranged_bolt' ||
      a.type === 'ranged_heavy' ||
      a.type === 'art_kabbalah' ||
      a.type === 'art_vedic' ||
      a.type === 'art_daoist'
    ) {
      rig.torso.rotation.x = isWindup ? -0.18 : 0.22;
      rig.leftArm.rotation.set(-1.5, 0.35, 0);
      rig.rightArm.rotation.set(-1.5, -0.35, 0);
    }
  }

  // Hit flash feedback
  const flashColor = state.hitFlash > 0 ? 0xffffff : 0x000000;
  rig.bodyMats.forEach((m) => {
    m.emissive.setHex(flashColor);
    m.emissiveIntensity = state.hitFlash > 0 ? 0.65 : 0;
  });
}

export function createProjectileMesh(tradition: TraditionId, heavy: boolean): THREE.Group {
  const g = new THREE.Group();
  const color = TRADITION_META[tradition].colorNum;
  const scale = heavy ? 1.55 : 1.0;

  if (tradition === 'kabbalah') {
    // Glowing Sefirot light spear + hexagram halo
    const spear = new THREE.Mesh(
      new THREE.ConeGeometry(0.16 * scale, 1.35 * scale, 6),
      new THREE.MeshBasicMaterial({ color })
    );
    spear.rotation.x = Math.PI / 2;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.32 * scale, 0.03, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xfff3cc })
    );
    g.add(spear, ring);
  } else if (tradition === 'vedic') {
    // Solar Agni mandala orb
    const orb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.28 * scale, 1),
      new THREE.MeshBasicMaterial({ color })
    );
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.42 * scale, 0.035, 6, 8),
      new THREE.MeshBasicMaterial({ color: 0xffd28a })
    );
    g.add(orb, halo);
  } else {
    // Daoist Qi Crescent arc
    const crescent = new THREE.Mesh(
      new THREE.TorusGeometry(0.55 * scale, 0.075 * scale, 6, 16, Math.PI * 0.85),
      new THREE.MeshBasicMaterial({ color })
    );
    crescent.rotation.x = Math.PI / 2;
    crescent.rotation.z = -Math.PI * 0.42;
    g.add(crescent);
  }

  return g;
}
