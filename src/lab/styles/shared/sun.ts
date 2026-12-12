import * as THREE from 'three';

/** A shadow-casting directional light aimed at a point; custom materials read its shadow map. */
export class Sun {
  readonly light = new THREE.DirectionalLight(0xffffff, 1);
  /** Unit vector from the scene towards the light. */
  readonly direction = new THREE.Vector3();

  constructor(private scene: THREE.Scene, direction: THREE.Vector3, focus = new THREE.Vector3(0, 1, 0), extent = 9) {
    const l = this.light;
    this.direction.copy(direction).normalize();
    l.position.copy(focus).addScaledVector(this.direction, 30);
    l.target.position.copy(focus);
    l.castShadow = true;
    l.shadow.mapSize.set(2048, 2048);
    const c = l.shadow.camera;
    c.left = -extent; c.right = extent; c.top = extent; c.bottom = -extent; c.near = 1; c.far = 70;
    l.shadow.bias = -0.0006;
    l.shadow.normalBias = 0.035;
    l.userData.styleHelper = true;
    scene.add(l, l.target);
  }

  dispose() {
    this.scene.remove(this.light, this.light.target);
    this.light.shadow.map?.dispose();
    this.light.dispose();
  }
}
