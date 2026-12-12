import * as THREE from 'three';

const quadGeometry = new THREE.BufferGeometry();
quadGeometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
quadGeometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

const QUAD_VERTEX = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/** One full-screen fragment shader. `vUv` is the screen UV. */
export class FullscreenPass {
  readonly material: THREE.ShaderMaterial;
  private mesh: THREE.Mesh;

  constructor(fragmentShader: string, uniforms: Record<string, THREE.IUniform> = {}) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERTEX,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(quadGeometry, this.material);
    this.mesh.frustumCulled = false;
  }

  get uniforms() {
    return this.material.uniforms;
  }

  render(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null) {
    renderer.setRenderTarget(target);
    renderer.render(this.mesh, quadCamera);
  }

  dispose() {
    this.material.dispose();
  }
}

export interface TargetOptions {
  depth?: boolean;
  samples?: number;
  type?: THREE.TextureDataType;
  filter?: THREE.MagnificationTextureFilter;
}

/** Linear HDR colour target, optionally with a readable depth texture. */
export function makeTarget(opts: TargetOptions = {}): THREE.WebGLRenderTarget {
  const rt = new THREE.WebGLRenderTarget(4, 4, {
    type: opts.type ?? THREE.HalfFloatType,
    minFilter: opts.filter ?? THREE.LinearFilter,
    magFilter: opts.filter ?? THREE.LinearFilter,
    samples: opts.samples ?? 0,
    depthBuffer: true,
  });
  if (opts.depth) {
    rt.depthTexture = new THREE.DepthTexture(4, 4);
    rt.depthTexture.type = THREE.UnsignedIntType;
  }
  return rt;
}

/** Sets the depth/projection uniforms most depth-reading passes need. */
export function setCameraUniforms(u: Record<string, THREE.IUniform>, camera: THREE.PerspectiveCamera) {
  if (u.uNear) u.uNear.value = camera.near;
  if (u.uFar) u.uFar.value = camera.far;
  if (u.uInvProj) (u.uInvProj.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
  if (u.uInvView) (u.uInvView.value as THREE.Matrix4).copy(camera.matrixWorld);
  if (u.uCamPos) (u.uCamPos.value as THREE.Vector3).setFromMatrixPosition(camera.matrixWorld);
}
