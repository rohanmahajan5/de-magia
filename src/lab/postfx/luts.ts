// Procedural colour-grading LUTs (own work, no assets). Each grade is a function on
// display-space sRGB baked into a 32^3 3D texture usable by both pmndrs LUT3DEffect and three's LUTPass.
import { LookupTexture } from 'postprocessing';
import { LinearFilter, LinearSRGBColorSpace, UnsignedByteType } from 'three';

type Grade = (c: [number, number, number]) => [number, number, number];

const luma = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const sat = (c: number[], s: number): [number, number, number] => {
  const l = luma(c);
  return [mix(l, c[0], s), mix(l, c[1], s), mix(l, c[2], s)];
};
const sCurve = (x: number, k: number) => mix(x, x * x * (3 - 2 * x), k);
// Tint shadows and highlights separately (split toning).
const split = (c: number[], sh: number[], hi: number[], amt: number): [number, number, number] => {
  const l = luma(c);
  const ws = (1 - l) * (1 - l) * amt;
  const wh = l * l * amt;
  return [0, 1, 2].map((i) => c[i] + (sh[i] - 0.5) * ws + (hi[i] - 0.5) * wh) as [number, number, number];
};

export const GRADES: Record<string, Grade> = {
  // High-key anime look: lifted blue-ish shadows, boosted saturation, no crushed blacks.
  'genshin-vivid': (c) => {
    let o = sat(c, 1.28);
    o = split(o, [0.42, 0.5, 0.66], [0.56, 0.52, 0.44], 0.22);
    return o.map((v) => mix(0.035, 1, Math.pow(Math.max(v, 0), 0.92))) as [number, number, number];
  },
  // Erdtree golden hour: amber highlights against teal/blue shadows, gentle contrast.
  'erdtree-gold': (c) => {
    let o = split(c, [0.4, 0.52, 0.62], [0.68, 0.56, 0.3], 0.4);
    o = sat(o, 1.12);
    return o.map((v) => sCurve(Math.min(Math.max(v, 0), 1), 0.35)) as [number, number, number];
  },
  // Glintstone night: deep saturated blues, cyan lift, magenta-leaning highlights.
  'glintstone-blue': (c) => {
    let o = split(c, [0.36, 0.46, 0.74], [0.5, 0.56, 0.66], 0.42);
    o = sat(o, 1.2);
    return o.map((v) => mix(0.02, 1, sCurve(Math.min(Math.max(v, 0), 1), 0.25))) as [number, number, number];
  },
  // The "grim" grade kept only as a counter-example of what the references do NOT look like.
  'bleach-grim (counter-example)': (c) => sat(c, 0.45).map((v) => sCurve(Math.min(Math.max(v, 0), 1), 0.9)) as [number, number, number],
};

const cache = new Map<string, LookupTexture>();

export function makeLUT(name: string): LookupTexture {
  const hit = cache.get(name);
  if (hit) return hit;
  const size = 32;
  const data = new Uint8Array(size * size * size * 4);
  const g = GRADES[name] ?? ((c) => c);
  let i = 0;
  for (let b = 0; b < size; b++)
    for (let gg = 0; gg < size; gg++)
      for (let r = 0; r < size; r++) {
        const o = g([r / (size - 1), gg / (size - 1), b / (size - 1)]);
        data[i++] = Math.round(Math.min(Math.max(o[0], 0), 1) * 255);
        data[i++] = Math.round(Math.min(Math.max(o[1], 0), 1) * 255);
        data[i++] = Math.round(Math.min(Math.max(o[2], 0), 1) * 255);
        data[i++] = 255;
      }
  const tex = new LookupTexture(data as unknown as Float32Array, size);
  tex.type = UnsignedByteType;
  tex.minFilter = tex.magFilter = LinearFilter;
  // Values are display-referred sRGB, but must be sampled raw (no GPU sRGB decode): the effects handle conversion.
  tex.colorSpace = LinearSRGBColorSpace;
  tex.name = name;
  tex.needsUpdate = true;
  cache.set(name, tex);
  return tex;
}
