import * as THREE from 'three';

export interface Assets {
  noise: THREE.Texture;
  burst: THREE.Texture;
  wisp: THREE.Texture;
  sigil: Record<Tradition, THREE.Texture>;
  glyphs: Record<Tradition, THREE.Texture>;
}
export type Tradition = 'kabbalah' | 'vedic' | 'daoist';
export const TRADITIONS: Tradition[] = ['kabbalah', 'vedic', 'daoist'];

function load(loader: THREE.TextureLoader, url: string, repeat: boolean): Promise<THREE.Texture> {
  return loader.loadAsync(url).then((t) => {
    t.colorSpace = THREE.NoColorSpace; // data textures: channels are masks
    t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.anisotropy = 8;
    return t;
  });
}

/** Loads every texture in public/vfx/. `base` is the URL prefix of that folder. */
export async function loadAssets(base = '/vfx/'): Promise<Assets> {
  const l = new THREE.TextureLoader();
  const [noise, burst, wisp, sk, sv, sd, gk, gv, gd] = await Promise.all([
    load(l, base + 'noise.png', true),
    load(l, base + 'flipbook_burst.png', false),
    load(l, base + 'flipbook_wisp.png', false),
    load(l, base + 'sigil_kabbalah.png', false),
    load(l, base + 'sigil_vedic.png', false),
    load(l, base + 'sigil_daoist.png', false),
    load(l, base + 'glyphs_kabbalah.png', false),
    load(l, base + 'glyphs_vedic.png', false),
    load(l, base + 'glyphs_daoist.png', false),
  ]);
  return {
    noise, burst, wisp,
    sigil: { kabbalah: sk, vedic: sv, daoist: sd },
    glyphs: { kabbalah: gk, vedic: gv, daoist: gd },
  };
}
