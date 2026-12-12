// Runtime-baked billboard impostors: a tree is rendered from N directions into an atlas once, then drawn as
// one instanced quad per tree that picks (and cross-fades between) the two nearest baked views.
import * as THREE from 'three';
import { GLSL_COMMON, commonUniforms, groundHeight, shared } from './env';

export interface Impostor { atlas: THREE.WebGLRenderTarget; frames: number; size: number; height: number; centreY: number; }

export function bakeImpostor(renderer: THREE.WebGLRenderer, env: { scene: THREE.Scene }, tree: THREE.Object3D, frames = 12, cell = 256): Impostor {
  const box = new THREE.Box3().setFromObject(tree);
  const size = Math.max(box.max.y - box.min.y, box.max.x - box.min.x, box.max.z - box.min.z) * 1.08;
  const centreY = (box.max.y + box.min.y) / 2;
  const atlas = new THREE.WebGLRenderTarget(cell * frames, cell, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const cam = new THREE.OrthographicCamera(-size / 2, size / 2, size / 2, -size / 2, 0.1, size * 4);
  const scene = new THREE.Scene(); // lights are irrelevant: lab materials light themselves from shared uniforms
  const parent = tree.parent; scene.add(tree);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(40, 80, 30); scene.add(sun);
  const prevClear = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha();
  const prevAuto = renderer.autoClear; const prevFog = shared.uFogDensity.value; shared.uFogDensity.value = 0;
  renderer.setRenderTarget(atlas); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.autoClear = false;
  for (let i = 0; i < frames; i++) {
    const a = (i / frames) * Math.PI * 2;
    cam.position.set(Math.sin(a) * size * 2, centreY + size * 0.25, Math.cos(a) * size * 2);
    cam.lookAt(0, centreY, 0); cam.updateMatrixWorld();
    atlas.viewport.set(i * cell, 0, cell, cell); atlas.scissor.set(i * cell, 0, cell, cell); atlas.scissorTest = true;
    renderer.setRenderTarget(atlas); renderer.render(scene, cam);
  }
  atlas.scissorTest = false; atlas.viewport.set(0, 0, cell * frames, cell);
  renderer.setRenderTarget(null); renderer.setClearColor(prevClear, prevA); renderer.autoClear = prevAuto; shared.uFogDensity.value = prevFog;
  scene.remove(tree); if (parent) parent.add(tree);
  return { atlas, frames, size, height: box.max.y - box.min.y, centreY };
}

export function impostorField(imp: Impostor, places: { x: number; z: number; s: number; yaw: number }[]): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv);
  const data = new Float32Array(places.length * 4), yaw = new Float32Array(places.length);
  places.forEach((p, i) => { data.set([p.x, groundHeight(p.x, p.z), p.z, p.s], i * 4); yaw[i] = p.yaw; });
  g.setAttribute('aPlace', new THREE.InstancedBufferAttribute(data, 4));
  g.setAttribute('aYaw', new THREE.InstancedBufferAttribute(yaw, 1));
  g.instanceCount = places.length;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    alphaToCoverage: true,
    uniforms: { ...commonUniforms(), uAtlas: { value: imp.atlas.texture }, uFrames: { value: imp.frames }, uSize: { value: imp.size }, uCentreY: { value: imp.centreY } },
    vertexShader: /* glsl */ `
      ${GLSL_COMMON}
      attribute vec4 aPlace; attribute float aYaw; uniform float uFrames, uSize, uCentreY;
      varying vec2 vUv; varying float vF0; varying float vF1; varying float vMix; varying vec3 vW; varying vec3 vRoot;
      void main(){
        vec3 root = aPlace.xyz; vec3 toCam = cameraPosition - root;
        float ang = atan(toCam.x, toCam.z) - aYaw;            // which side of the tree we see
        float f = fract(ang / 6.28318530718) * uFrames;
        vF0 = floor(f); vF1 = mod(vF0 + 1.0, uFrames); vMix = fract(f);
        vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x));
        float g = gust(root.xz);
        vec3 wp = root + vec3(0.0, uCentreY * aPlace.w, 0.0) + right * position.x * uSize * aPlace.w + vec3(0.0, position.y * uSize * aPlace.w, 0.0);
        wp += vec3(uWindDir.x, 0.0, uWindDir.y) * g * uWindStrength * 0.3 * (position.y + 0.5) * aPlace.w; // shear the card with the gust
        vUv = uv; vW = wp; vRoot = root;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${GLSL_COMMON}
      uniform sampler2D uAtlas; uniform float uFrames;
      varying vec2 vUv; varying float vF0; varying float vF1; varying float vMix; varying vec3 vW; varying vec3 vRoot;
      void main(){
        vec4 a = texture2D(uAtlas, vec2((vUv.x + vF0) / uFrames, vUv.y));
        vec4 b = texture2D(uAtlas, vec2((vUv.x + vF1) / uFrames, vUv.y));
        vec4 c = mix(a, b, vMix);
        if (c.a < 0.5) discard;
        if (uShadowPass > 0.5) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
        vec3 col = c.rgb / max(c.a, 0.001);
        col = applyFog(col, distance(cameraPosition, vW));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false; m.userData.ownsMaterial = true; m.userData.atlas = imp.atlas;
  return m;
}
