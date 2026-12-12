import * as THREE from 'three';
import { SURFACE_FRAG } from './glsl';
import { describeSurface, styleMeshes, surfaceVertex } from './surface';

const FRAG = /* glsl */ `
${SURFACE_FRAG}
uniform vec3 uLineTint; uniform float uLineDarken;
void main(){
  vec4 b = baseColor();
  // Coloured line: a darker, more saturated version of the surface it wraps, as in anime linework.
  float l = dot(b.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 c = mix(vec3(l), b.rgb, 1.5) * uLineDarken * uLineTint;
  gl_FragColor = vec4(max(c, 0.0), 1.0);
}`;

export interface HullOptions {
  /** View-space width in metres at 2.5 m; scales with distance. */
  width: number;
  darken: number;
  tint: THREE.ColorRepresentation;
}

/**
 * Inverted-hull outlines: every opaque character mesh gets a back-face copy pushed out along
 * its normals. Works with skinning and morph targets because the copy shares both.
 */
export class HullOutlines {
  private hulls: THREE.Mesh[] = [];
  private materials: THREE.Material[] = [];

  constructor(root: THREE.Object3D, opts: HullOptions) {
    const cache = new Map<string, THREE.ShaderMaterial>();
    for (const mesh of styleMeshes(root)) {
      const info = describeSurface(mesh);
      if (!info.isCharacter || info.blended || info.role === 'eye') continue;
      const authored = (info.source.userData?.outlineWidth as number | undefined) ?? 0.1;
      const width = opts.width * (authored > 0 ? Math.min(authored / 0.1, 1.6) : 0.8);
      let mat = cache.get(info.source.uuid);
      if (!mat) {
        mat = new THREE.ShaderMaterial({
          vertexShader: surfaceVertex(),
          fragmentShader: FRAG,
          defines: { HULL: 1 },
          uniforms: {
            uMap: { value: info.map }, uHasMap: { value: !!info.map }, uColor: { value: info.color }, uAlphaTest: { value: info.alphaTest }, uMapBias: { value: 0 },
            uNormalMap: { value: null }, uHasNormal: { value: false }, uNormalScale: { value: 1 },
            uHullWidth: { value: width }, uLineDarken: { value: opts.darken }, uLineTint: { value: new THREE.Color(opts.tint) },
          },
          side: THREE.BackSide,
        });
        cache.set(info.source.uuid, mat);
        this.materials.push(mat);
      }
      const skinned = mesh as THREE.SkinnedMesh;
      let hull: THREE.Mesh;
      if (skinned.isSkinnedMesh) {
        const h = new THREE.SkinnedMesh(mesh.geometry, mat);
        h.bind(skinned.skeleton, skinned.bindMatrix);
        hull = h;
      } else hull = new THREE.Mesh(mesh.geometry, mat);
      hull.morphTargetInfluences = mesh.morphTargetInfluences;
      hull.morphTargetDictionary = mesh.morphTargetDictionary;
      hull.position.copy(mesh.position);
      hull.quaternion.copy(mesh.quaternion);
      hull.scale.copy(mesh.scale);
      hull.frustumCulled = false;
      hull.userData.styleHelper = true;
      mesh.parent!.add(hull);
      this.hulls.push(hull);
    }
  }

  dispose() {
    for (const h of this.hulls) h.removeFromParent();
    for (const m of this.materials) m.dispose();
    this.hulls.length = 0;
  }
}
