// Render rig for the in-house water: one pre-pass of the scene without water (colour + depth, used for
// refraction, depth colouring and shoreline foam) and an optional planar reflection pass.
import * as THREE from 'three';

export class WaterRig {
  sceneRT: THREE.WebGLRenderTarget;
  reflRT: THREE.WebGLRenderTarget;
  planar = false;
  waterY = 0;
  hidden: THREE.Object3D[] = []; // water surfaces (and anything else that must not be in the pre-pass)
  uniforms = {
    tScene: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    tReflect: { value: null as THREE.Texture | null },
    uReflectMatrix: { value: new THREE.Matrix4() },
    uRes: { value: new THREE.Vector2(1, 1) },
    uNear: { value: 0.1 },
    uFar: { value: 1000 },
  };
  private mirror = new THREE.PerspectiveCamera();
  private clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private size = new THREE.Vector2();

  constructor() {
    this.sceneRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true });
    this.sceneRT.depthTexture = new THREE.DepthTexture(4, 4);
    this.reflRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    this.uniforms.tScene.value = this.sceneRT.texture;
    this.uniforms.tDepth.value = this.sceneRT.depthTexture;
    this.uniforms.tReflect.value = this.reflRT.texture;
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    renderer.getDrawingBufferSize(this.size);
    if (this.sceneRT.width !== this.size.x || this.sceneRT.height !== this.size.y) {
      this.sceneRT.setSize(this.size.x, this.size.y);
      this.reflRT.setSize(Math.ceil(this.size.x / 2), Math.ceil(this.size.y / 2));
    }
    this.uniforms.uRes.value.copy(this.size);
    this.uniforms.uNear.value = camera.near;
    this.uniforms.uFar.value = camera.far;

    const vis = this.hidden.map((o) => o.visible);
    this.hidden.forEach((o) => (o.visible = false));

    if (this.planar) {
      const h = this.waterY;
      camera.updateMatrixWorld();
      const m = this.mirror;
      m.fov = camera.fov; m.aspect = camera.aspect; m.near = camera.near; m.far = camera.far;
      m.updateProjectionMatrix();
      const pos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
      const dir = new THREE.Vector3(0, 0, -1).transformDirection(camera.matrixWorld);
      const up = new THREE.Vector3(0, 1, 0).transformDirection(camera.matrixWorld);
      m.position.set(pos.x, 2 * h - pos.y, pos.z);
      m.up.set(up.x, -up.y, up.z);
      m.lookAt(pos.x + dir.x, 2 * h - (pos.y + dir.y), pos.z + dir.z);
      m.updateMatrixWorld();
      this.uniforms.uReflectMatrix.value
        .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
        .multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
      this.clip.constant = -h + 0.02;
      const prev = renderer.clippingPlanes;
      renderer.clippingPlanes = [this.clip];
      renderer.setRenderTarget(this.reflRT);
      renderer.clear();
      renderer.render(scene, m);
      renderer.clippingPlanes = prev;
    }

    renderer.setRenderTarget(this.sceneRT);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    this.hidden.forEach((o, i) => (o.visible = vis[i]));
    renderer.render(scene, camera);
  }

  dispose() { this.sceneRT.depthTexture?.dispose(); this.sceneRT.dispose(); this.reflRT.dispose(); }
}
