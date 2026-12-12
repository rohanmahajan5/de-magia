// GPU ripple simulation (2D wave equation on a ping-pong heightfield) plus caustics derived from it.
// Technique after Evan Wallace's "WebGL Water" (MIT, https://github.com/evanw/webgl-water); code written here.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const N = 256;
const quadVert = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.,1.); }`;

export class RippleSim {
  private a: THREE.WebGLRenderTarget;
  private b: THREE.WebGLRenderTarget;
  caustics: THREE.WebGLRenderTarget;
  private step: FullScreenQuad;
  private stepMat: THREE.ShaderMaterial;
  private causticScene = new THREE.Scene();
  private causticCam = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  private causticMat: THREE.ShaderMaterial;
  private drops: THREE.Vector3[] = [];
  private acc = 0;
  private prevClear = new THREE.Color();

  constructor(public centerX: number, public centerZ: number, public size: number, depth = 1.5) {
    const opt = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.a = new THREE.WebGLRenderTarget(N, N, opt);
    this.b = new THREE.WebGLRenderTarget(N, N, opt);
    this.caustics = new THREE.WebGLRenderTarget(512, 512, opt);
    this.stepMat = new THREE.ShaderMaterial({
      uniforms: {
        tPrev: { value: null }, uTexel: { value: 1 / N }, uDamp: { value: 0.985 },
        uDrops: { value: Array.from({ length: 8 }, () => new THREE.Vector3(0, 0, 0)) }, uRadius: { value: 0.03 },
      },
      vertexShader: quadVert,
      fragmentShader: /* glsl */ `
        uniform sampler2D tPrev; uniform float uTexel, uDamp, uRadius; uniform vec3 uDrops[8]; varying vec2 vUv;
        void main(){
          vec4 s = texture2D(tPrev, vUv);
          float avg = (texture2D(tPrev, vUv+vec2(uTexel,0.)).r + texture2D(tPrev, vUv-vec2(uTexel,0.)).r
                     + texture2D(tPrev, vUv+vec2(0.,uTexel)).r + texture2D(tPrev, vUv-vec2(0.,uTexel)).r)*0.25;
          s.g += (avg - s.r)*2.0;
          s.g *= uDamp;
          s.r += s.g;
          s.r *= 0.998;
          for(int i=0;i<8;i++){
            // bump minus a wider, shallower bump: adds no net volume, so the mean level cannot drift
            float l = length(vUv-uDrops[i].xy)/uRadius;
            float d = max(0., 1.-l), d2 = max(0., 1.-l*.5);
            s.r += ((0.5-cos(d*3.14159)*0.5) - 0.25*(0.5-cos(d2*3.14159)*0.5))*uDrops[i].z;
          }
          // absorb at the border so waves do not bounce off an invisible wall
          vec2 e = min(vUv, 1.-vUv); s.rg *= smoothstep(0.,0.04,min(e.x,e.y));
          gl_FragColor = vec4(s.rg,0.,1.);
        }`,
    });
    this.step = new FullScreenQuad(this.stepMat);

    // Caustics: push a fine grid along the refracted light direction and compare triangle areas.
    this.causticMat = new THREE.ShaderMaterial({
      uniforms: { tH: { value: null }, uDepth: { value: depth / size } },
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true,
      vertexShader: /* glsl */ `
        uniform sampler2D tH; uniform float uDepth; varying vec2 vOld; varying vec2 vNew;
        void main(){
          float e = 1./256.;
          float hx = texture2D(tH, uv+vec2(e,0.)).r - texture2D(tH, uv-vec2(e,0.)).r;
          float hz = texture2D(tH, uv+vec2(0.,e)).r - texture2D(tH, uv-vec2(0.,e)).r;
          vec3 n = normalize(vec3(-hx*14., 1., -hz*14.));
          vec3 r = refract(vec3(0.,-1.,0.), n, 0.75);
          vOld = uv; vNew = uv + r.xz/(-r.y)*uDepth;
          gl_Position = vec4(vNew*2.-1., 0., 1.);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vOld; varying vec2 vNew;
        void main(){
          float oldA = length(dFdx(vOld))*length(dFdy(vOld));
          float newA = length(dFdx(vNew))*length(dFdy(vNew));
          gl_FragColor = vec4(vec3(oldA/max(newA,1e-7)*0.5), 1.);
        }`,
    });
    const grid = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 255, 255), this.causticMat);
    grid.frustumCulled = false;
    this.causticScene.add(grid);
  }

  get texture() { return this.a.texture; }
  get rect() { return new THREE.Vector4(this.centerX, this.centerZ, this.size, this.size); }

  /** Queue a disturbance at a world position; strength ~0.01..0.05. */
  drop(x: number, z: number, strength: number) {
    if (this.drops.length >= 8) return;
    this.drops.push(new THREE.Vector3((x - this.centerX) / this.size + 0.5, (z - this.centerZ) / this.size + 0.5, strength));
  }

  update(renderer: THREE.WebGLRenderer, dt: number) {
    this.acc = Math.min(this.acc + dt, 0.1);
    const prevRT = renderer.getRenderTarget();
    let first = true;
    while (this.acc >= 1 / 60) {
      this.acc -= 1 / 60;
      const ud = this.stepMat.uniforms.uDrops.value as THREE.Vector3[];
      ud.forEach((v, i) => (first && this.drops[i] ? v.copy(this.drops[i]) : v.set(0, 0, 0)));
      if (first) { this.drops.length = 0; first = false; }
      this.stepMat.uniforms.tPrev.value = this.a.texture;
      renderer.setRenderTarget(this.b);
      this.step.render(renderer);
      [this.a, this.b] = [this.b, this.a];
    }
    this.causticMat.uniforms.tH.value = this.a.texture;
    renderer.setRenderTarget(this.caustics);
    renderer.getClearColor(this.prevClear);
    const prevAlpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.setClearColor(this.prevClear, prevAlpha);
    renderer.render(this.causticScene, this.causticCam);
    renderer.setRenderTarget(prevRT);
  }

  dispose() { this.a.dispose(); this.b.dispose(); this.caustics.dispose(); this.step.dispose();
    this.stepMat.dispose(); this.causticMat.dispose();
    (this.causticScene.children[0] as THREE.Mesh).geometry.dispose();
  }
}
