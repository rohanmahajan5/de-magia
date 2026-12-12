import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = normalize(position);
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`;

/**
 * Camera-centred sky dome drawn at the far plane with a custom fragment shader.
 * The shader gets \`varying vec3 vDir\` (world direction) and must write linear HDR colour.
 */
export function makeSkyDome(fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, side: THREE.BackSide, depthWrite: false, depthTest: true });
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.userData.styleHelper = true;
  mesh.castShadow = false;
  return mesh;
}

export function disposeSky(mesh: THREE.Mesh) {
  mesh.removeFromParent();
  mesh.geometry.dispose();
  (mesh.material as THREE.Material).dispose();
}
