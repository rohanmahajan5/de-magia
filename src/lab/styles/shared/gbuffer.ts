import * as THREE from 'three';
import { describeSurface, surfaceVertex, type SurfaceInfo } from './surface';

const FRAGMENT = /* glsl */ `
uniform sampler2D uMap; uniform bool uHasMap; uniform float uAlphaTest; uniform float uMask;
varying vec2 vUv; varying vec3 vViewNormal;
void main(){
  if (uHasMap && uAlphaTest > 0.0 && texture2D(uMap, vUv).a < uAlphaTest) discard;
  vec3 n = normalize(vViewNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  gl_FragColor = vec4(n * 0.5 + 0.5, uMask);
}
`;

/**
 * Pre-pass that renders view-space normals (rgb), a surface mask (a) and depth for the whole
 * scene: the input for screen-space outlines, depth rim light, fog and stylisation filters.
 * Mask: 0 sky, 0.25 ground, 0.5 environment, 0.75 character, 1.0 face/eyes.
 */
export class GBuffer {
  readonly target: THREE.WebGLRenderTarget;
  private materials = new Map<string, THREE.ShaderMaterial>();
  private saved: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [];
  private hidden: THREE.Object3D[] = [];
  private clear = new THREE.Color(0.5, 0.5, 1.0);

  constructor() {
    this.target = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.UnsignedByteType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    });
    this.target.depthTexture = new THREE.DepthTexture(4, 4);
    this.target.depthTexture.type = THREE.UnsignedIntType;
  }

  get normalTexture() {
    return this.target.texture;
  }
  get depthTexture() {
    return this.target.depthTexture!;
  }

  resize(w: number, h: number) {
    this.target.setSize(w, h);
  }

  private materialFor(info: SurfaceInfo): THREE.ShaderMaterial {
    const key = `${info.source.uuid}:${info.role}`;
    let m = this.materials.get(key);
    if (!m) {
      const mask =
        info.role === 'ground' ? 0.25 : info.role === 'env' ? 0.5 : info.role === 'face' || info.role === 'eye' ? 1.0 : 0.75;
      m = new THREE.ShaderMaterial({
        vertexShader: surfaceVertex(),
        fragmentShader: FRAGMENT,
        uniforms: {
          uMap: { value: info.map },
          uHasMap: { value: !!info.map },
          uAlphaTest: { value: info.alphaTest > 0 ? Math.max(info.alphaTest, 0.5) : 0 },
          uMask: { value: mask },
        },
        side: info.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      });
      this.materials.set(key, m);
    }
    return m;
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    // Swap every styled mesh to the normal material; hide helpers (sky domes, hulls, particles)
    // and alpha-blended decals, which would only add noise to edge detection.
    scene.traverse((o) => {
      if (!o.visible) return;
      const mesh = o as THREE.Mesh;
      if (o.userData.styleHelper || (o as THREE.Points).isPoints || (o as THREE.Line).isLine) {
        o.visible = false;
        this.hidden.push(o);
      } else if (mesh.isMesh) {
        const info = describeSurface(mesh);
        if (info.blended) {
          o.visible = false;
          this.hidden.push(o);
          return;
        }
        this.saved.push([mesh, mesh.material]);
        mesh.material = this.materialFor(info);
      }
    });
    const prevBg = scene.background;
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    scene.background = null;
    renderer.setClearColor(this.clear, 0);
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setClearColor(prevClear, prevAlpha);
    scene.background = prevBg;
    for (const [mesh, mat] of this.saved) mesh.material = mat;
    for (const o of this.hidden) o.visible = true;
    this.saved.length = 0;
    this.hidden.length = 0;
  }

  dispose() {
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
    this.target.depthTexture?.dispose();
    this.target.dispose();
  }
}
