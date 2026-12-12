import * as THREE from 'three';
import { fogify, fogUniforms, NOISE_GLSL, FOG_GLSL, U } from './shared';

// Placeholder landscape: only here to give the sky something to light, fog and shadow.
// Terrain, vegetation, rocks and water proper belong to the sibling world-art labs.

function hash(ix: number, iz: number): number {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function vnoise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  let fx = x - ix, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
function fbm(x: number, z: number, oct = 5): number {
  let a = 0.5, s = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x, z); x = x * 2.03 + 13.1; z = z * 2.03 + 7.7; a *= 0.5; }
  return s;
}
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function heightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  let h = (fbm(x * 0.0035 + 40, z * 0.0035 + 40) - 0.47) * 90;
  h += (fbm(x * 0.02, z * 0.02, 3) - 0.5) * 6;
  h += smooth(500, 1150, r) * (60 + fbm(x * 0.0022 + 9, z * 0.0022 + 3) * 330);
  const plateau = 1 - smooth(25, 110, r);
  return h * (1 - plateau) + 7 * plateau;
}

export function createLandscape() {
  const group = new THREE.Group();
  const SIZE = 2600, SEG = 320;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const grassA = new THREE.Color('#7fc24a'), grassB = new THREE.Color('#4f9a3c'), rock = new THREE.Color('#8f8f9c'),
    sand = new THREE.Color('#d9cfa0'), snow = new THREE.Color('#f2f4fa'), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    c.copy(grassA).lerp(grassB, vnoise(x * 0.03, z * 0.03));
    c.lerp(rock, smooth(0.86, 0.7, nor.getY(i)));
    c.lerp(sand, smooth(2.5, 0.3, y));
    c.lerp(snow, smooth(210, 260, y + vnoise(x * 0.02, z * 0.02) * 40));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const terrain = new THREE.Mesh(geo, fogify(new THREE.MeshLambertMaterial({ vertexColors: true })));
  terrain.receiveShadow = true;
  group.add(terrain);

  // water: flat sky-tinted plane with a sun glint
  const waterU = { ...fogUniforms(), uSkyA: { value: new THREE.Color() }, uSkyB: { value: new THREE.Color() }, uLightColor: U.uLightColor, uTime: U.uTime };
  const water = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: waterU,
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `varying vec3 vW; uniform vec3 uSkyA, uSkyB, uLightColor; uniform float uTime;
      ${NOISE_GLSL}${FOG_GLSL}
      void main(){ vec3 v = normalize(cameraPosition - vW);
        vec2 p = vW.xz*.15; vec3 n = normalize(vec3(vnoise(p+uTime*.4)-.5, 6., vnoise(p*1.3-uTime*.3+9.)-.5));
        float fr = pow(1.-max(dot(v,n),0.),4.);
        vec3 col = mix(uSkyA*.55, uSkyB, fr);
        col += uLightColor * pow(max(dot(reflect(-uLightDir, n), v),0.), 180.) * 2.5;
        col *= mix(vec3(.45,.5,.68), vec3(1.), labCloudShadow(vW));
        gl_FragColor = vec4(labFog(col, cameraPosition, vW), 1.); }`,
  }));
  water.position.y = 0;
  group.add(water);

  const dummy = new THREE.Object3D();
  // karst pillars for depth cues
  const pillarGeo = new THREE.CylinderGeometry(0.55, 1, 1, 9, 6);
  const pp = pillarGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pp.count; i++) {
    const k = 1 + (vnoise(pp.getX(i) * 3 + pp.getY(i) * 5, pp.getZ(i) * 3) - 0.5) * 0.5;
    pp.setX(i, pp.getX(i) * k); pp.setZ(i, pp.getZ(i) * k);
  }
  pillarGeo.translate(0, 0.5, 0); pillarGeo.computeVertexNormals();
  const pillars = new THREE.InstancedMesh(pillarGeo, fogify(new THREE.MeshLambertMaterial({ color: '#8d93a8', flatShading: true })), 26);
  for (let i = 0; i < 26; i++) {
    const a = hash(i, 5) * Math.PI * 2, r = 230 + hash(i, 9) * 800;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const hgt = 90 + hash(i, 2) * 190;
    dummy.position.set(x, heightAt(x, z) - 6, z);
    dummy.scale.set(22 + hash(i, 3) * 30, hgt, 22 + hash(i, 4) * 30);
    dummy.rotation.set(0, hash(i, 6) * 6, 0);
    dummy.updateMatrix(); pillars.setMatrixAt(i, dummy.matrix);
  }
  pillars.castShadow = true; pillars.receiveShadow = true;
  group.add(pillars);

  // trees
  const N = 900;
  const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 2.4, 7).translate(0, 2.0, 0), fogify(new THREE.MeshLambertMaterial({ color: '#3f8f45', flatShading: true })), N);
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.2, 1, 5).translate(0, 0.5, 0), fogify(new THREE.MeshLambertMaterial({ color: '#6b4a34' })), N);
  let n = 0;
  const tint = new THREE.Color();
  for (let i = 0; n < N && i < 20000; i++) {
    const x = (hash(i, 11) - 0.5) * 1500, z = (hash(i, 12) - 0.5) * 1500;
    const y = heightAt(x, z);
    if (y < 2 || y > 150 || Math.hypot(x, z) < 45 || vnoise(x * 0.012 + 5, z * 0.012) < 0.5) continue;
    const s = 3.5 + hash(i, 13) * 4;
    dummy.position.set(x, y - 0.3, z); dummy.scale.set(s, s * (1 + hash(i, 14) * 0.5), s); dummy.rotation.set(0, hash(i, 15) * 6, 0);
    dummy.updateMatrix(); crown.setMatrixAt(n, dummy.matrix); trunk.setMatrixAt(n, dummy.matrix);
    crown.setColorAt(n, tint.setHSL(0.27 + hash(i, 16) * 0.1, 0.5, 0.33 + hash(i, 17) * 0.12));
    n++;
  }
  crown.count = trunk.count = n;
  crown.castShadow = trunk.castShadow = true;
  group.add(crown, trunk);

  // standing stones around the camera start, to catch shadows and shafts
  const stoneMat = fogify(new THREE.MeshLambertMaterial({ color: '#b9b4a8', flatShading: true }));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.3, r = 26 + (i % 3) * 3;
    const h = 5 + hash(i, 21) * 7;
    const m = new THREE.Mesh(new THREE.BoxGeometry(2.2, h, 1.6), stoneMat);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    m.position.set(x, heightAt(x, z) + h / 2 - 0.5, z);
    m.rotation.set((hash(i, 22) - 0.5) * 0.2, a, (hash(i, 23) - 0.5) * 0.2);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }
  return { group, waterU };
}
