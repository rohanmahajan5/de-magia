// Analytic exponential height fog with sun in-scatter, as a pmndrs Effect.
// Technique: Inigo Quilez, "Better fog" https://iquilezles.org/articles/fog/
import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';
import { Color, Matrix4, PerspectiveCamera, Uniform, Vector3 } from 'three';

const frag = /* glsl */ `
uniform mat4 projInv;
uniform mat4 viewInv;
uniform vec3 camPos;
uniform vec3 fogColor;
uniform vec3 sunColor;
uniform vec3 sunDir;
uniform float density;
uniform float falloff;
uniform float maxDist;

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec4 v = projInv * ndc;
  v /= v.w;
  vec3 world = (viewInv * v).xyz;
  vec3 rd = world - camPos;
  float dist = min(length(rd), maxDist);
  rd = normalize(rd);
  float ry = abs(rd.y) < 1e-4 ? 1e-4 : rd.y;
  float amount = density * exp(-camPos.y * falloff) * (1.0 - exp(-dist * ry * falloff)) / (ry * falloff);
  amount = 1.0 - exp(-max(amount, 0.0));
  float sunAmt = pow(max(dot(rd, sunDir), 0.0), 8.0);
  vec3 col = mix(fogColor, sunColor, sunAmt);
  outputColor = vec4(mix(inputColor.rgb, col, amount), inputColor.a);
}`;

export class HeightFogEffect extends Effect {
  private cam: PerspectiveCamera;
  constructor(cam: PerspectiveCamera, o: { color: Color; sunColor: Color; sunDir: Vector3; density: number; falloff: number }) {
    super('HeightFogEffect', frag, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, Uniform>([
        ['projInv', new Uniform(new Matrix4())],
        ['viewInv', new Uniform(new Matrix4())],
        ['camPos', new Uniform(new Vector3())],
        ['fogColor', new Uniform(o.color)],
        ['sunColor', new Uniform(o.sunColor)],
        ['sunDir', new Uniform(o.sunDir)],
        ['density', new Uniform(o.density)],
        ['falloff', new Uniform(o.falloff)],
        ['maxDist', new Uniform(400)],
      ]),
    });
    this.cam = cam;
  }
  update() {
    this.uniforms.get('projInv')!.value.copy(this.cam.projectionMatrixInverse);
    this.uniforms.get('viewInv')!.value.copy(this.cam.matrixWorld);
    this.uniforms.get('camPos')!.value.setFromMatrixPosition(this.cam.matrixWorld);
  }
}
