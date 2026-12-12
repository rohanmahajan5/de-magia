import * as THREE from 'three';

export interface HeightMeta {
  size: number;
  res: number;
  min: number;
  max: number;
  water?: number;
  path?: [number, number][];
}

export interface Heightfield {
  meta: HeightMeta;
  data: Float32Array;
  geometry: THREE.BufferGeometry;
  splat: THREE.Texture;
  heightAt(x: number, z: number): number;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('failed to load ' + url));
    img.src = url;
  });
}

export function sampler(data: Float32Array, res: number, size: number) {
  return (x: number, z: number) => {
    const fx = THREE.MathUtils.clamp((x / size + 0.5) * (res - 1), 0, res - 1.001);
    const fz = THREE.MathUtils.clamp((z / size + 0.5) * (res - 1), 0, res - 1.001);
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const i = iz * res + ix;
    return (
      data[i] * (1 - tx) * (1 - tz) + data[i + 1] * tx * (1 - tz) +
      data[i + res] * (1 - tx) * tz + data[i + res + 1] * tx * tz
    );
  };
}

export function gridGeometry(data: Float32Array, res: number, size: number) {
  const geo = new THREE.PlaneGeometry(size, size, res - 1, res - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, data[i]);
  geo.computeVertexNormals();
  return geo;
}

/** Loads <base>_h.png (16-bit height in R,G), <base>_splat.png and <base>.json. */
export async function loadHeightfield(base: string, splatBase = base): Promise<Heightfield> {
  const [meta, img] = await Promise.all([
    fetch(base + '.json').then((r) => r.json() as Promise<HeightMeta>),
    loadImage(base + '_h.png'),
  ]);
  const res = img.width;
  const c = document.createElement('canvas');
  c.width = c.height = res;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, res, res).data;
  const data = new Float32Array(res * res);
  for (let i = 0; i < data.length; i++) {
    data[i] = meta.min + (((px[i * 4] << 8) | px[i * 4 + 1]) / 65535) * (meta.max - meta.min);
  }
  const splat = await new THREE.TextureLoader().loadAsync(splatBase + '_splat.png');
  splat.flipY = false;
  splat.colorSpace = THREE.NoColorSpace;
  splat.wrapS = splat.wrapT = THREE.ClampToEdgeWrapping;
  splat.minFilter = THREE.LinearFilter;
  splat.generateMipmaps = false;
  return { meta, data, geometry: gridGeometry(data, res, meta.size), splat, heightAt: sampler(data, res, meta.size) };
}
