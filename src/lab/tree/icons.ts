/** Line icons on a 48x48 grid, drawn with the tradition colour. */
const c = (x: number, y: number, r: number, f = false) => `<circle cx="${x}" cy="${y}" r="${r}"${f ? ' class="f"' : ''}/>`;
const p = (d: string, f = false) => `<path d="${d}"${f ? ' class="f"' : ''}/>`;
const star = (cx: number, cy: number, r: number, n: number, skip = 1) => {
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i * skip * 2 * Math.PI) / n;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return `<polygon points="${pts.join(' ')}"/>`;
};
const rays = (cx: number, cy: number, r1: number, r2: number, n: number) => {
  let d = '';
  for (let i = 0; i < n; i++) {
    const a = (i * 2 * Math.PI) / n;
    d += `M${(cx + r1 * Math.cos(a)).toFixed(1)} ${(cy + r1 * Math.sin(a)).toFixed(1)}L${(cx + r2 * Math.cos(a)).toFixed(1)} ${(cy + r2 * Math.sin(a)).toFixed(1)}`;
  }
  return p(d);
};
const t = (s: string, size = 26, y = 33) => `<text x="24" y="${y}" font-size="${size}" text-anchor="middle" class="f">${s}</text>`;

const I: Record<string, string> = {
  // Kabbalah
  letter: t('א'),
  letters2: t('בג', 20, 31),
  sum: t('Σ', 24, 32) + c(24, 24, 16),
  orbit: c(24, 24, 5, true) + '<ellipse cx="24" cy="24" rx="17" ry="8"/><ellipse cx="24" cy="24" rx="8" ry="17"/>',
  freeze: rays(24, 24, 3, 17, 6) + star(24, 24, 9, 6),
  seal: c(24, 24, 16) + c(24, 24, 11) + star(24, 24, 11, 4),
  hexagram: c(24, 24, 17) + star(24, 24, 15, 3) + `<g transform="rotate(180 24 24)">${star(24, 24, 15, 3)}</g>`,
  quill: p('M12 38L30 12c4-4 8-2 6 3L16 36zM12 38l-2 4M20 30l8-2'),
  shatter: p('M24 6l4 12 12-4-8 10 8 10-12-4-4 12-4-12-12 4 8-10-8-10 12 4z') + p('M24 18v12M18 24h12'),
  golem: p('M16 20h16v14H16zM19 12h10v8H19zM10 22h6v10h-6zM32 22h6v10h-6zM18 34v8M30 34v8') + p('M22 16h1M26 16h1'),
  eye: p('M6 24c6-9 30-9 36 0-6 9-30 9-36 0z') + c(24, 24, 5, true),
  wall: p('M8 10v28M40 10v28') + p('M8 14h32M8 24h32M8 34h32'),
  moon: p('M30 8a16 16 0 1 0 8 26A13 13 0 0 1 30 8z', true),
  focus: c(24, 24, 15) + c(24, 24, 7) + c(24, 24, 2, true) + p('M24 4v8M24 36v8M4 24h8M36 24h8'),
  vanish: '<circle cx="24" cy="24" r="16" stroke-dasharray="3 5"/>' + c(24, 24, 6),
  // Vedic
  arrow: p('M8 40L36 12M36 12h-10M36 12v10M8 40l2-8M8 40l8-2') + p('M36 12c4-6 6-2 4 2', false),
  bolt: p('M28 4L12 26h10l-4 18 18-24H26z', true),
  steady: c(24, 24, 15) + p('M24 9v30M9 24h30'),
  rain: p('M12 8v14M24 6v18M36 8v14M12 22l-3-4M12 22l3-4M24 24l-3-4M24 24l3-4M36 22l-3-4M36 22l3-4') + '<ellipse cx="24" cy="38" rx="16" ry="4"/>',
  sun: c(24, 24, 8, true) + rays(24, 24, 12, 19, 12),
  discus: c(24, 24, 15) + c(24, 24, 4, true) + rays(24, 24, 15, 19, 8) + rays(24, 24, 6, 13, 8),
  bounce: c(10, 14, 4, true) + c(36, 20, 4) + c(18, 38, 4) + p('M14 15l18 4M33 23L21 35'),
  chant: t('ॐ', 28, 34),
  noose: p('M10 10c20 0 28 8 28 16a10 10 0 0 1-20 0c0-8 10-10 14-4') + p('M10 10l-2 6'),
  sleep: p('M10 14h10l-10 12h10M24 8h8l-8 10h8M30 26h8l-8 12h8'),
  bird: p('M4 22c8-8 14-6 20 2 6-8 12-10 20-2-8-2-14 2-20 12C18 24 12 20 4 22z', true),
  lotus: p('M24 38c-8-6-8-18 0-28 8 10 8 22 0 28zM24 38C12 38 6 30 6 22c8 0 14 6 18 16zM24 38c12 0 18-8 18-16-8 0-14 6-18 16z'),
  flame: p('M24 4c2 10 12 14 10 26a10 10 0 0 1-20 0c0-6 4-8 4-14 3 2 4 5 4 8 2-6 2-12 2-20z', true),
  feather: p('M10 40C10 20 22 8 38 8c0 16-12 28-28 32zM10 40L30 18'),
  eye3: p('M6 30c6-8 30-8 36 0-6 8-30 8-36 0z') + c(24, 30, 4, true) + p('M24 6l5 8-5 6-5-6z', true),
  // Daoist
  sword: p('M38 6L18 30l-4-4zM12 28l8 8M10 38l6-6M8 40l3-3') + p('M38 6l-2 8'),
  thrust: p('M6 24h30M36 24l-8-7M36 24l-8 7') + p('M38 14v20M42 18v12'),
  heart: p('M24 40C8 28 8 14 16 12c4-1 7 2 8 5 1-3 4-6 8-5 8 2 8 16-8 28z') + p('M24 18v14'),
  thunder: p('M14 6l-4 12h8l-4 12M34 6l-4 12h8l-4 12M24 14l-4 12h8l-4 16'),
  flysword: p('M24 4l4 24h-8zM18 30h12M24 30v8') + '<ellipse cx="24" cy="24" rx="18" ry="6" stroke-dasharray="4 4"/>',
  palm: p('M14 42V22l-4-8 3-2 5 8V8h4v14V6h4v16V8h4v16l4-6 3 2-5 12v10z'),
  yinyang: c(24, 24, 17) + p('M24 7a8.5 8.5 0 0 1 0 17 8.5 8.5 0 0 0 0 17 17 17 0 0 1 0-34z', true) + c(24, 15.5, 2) + c(24, 32.5, 2, true),
  armor: p('M24 6l14 5v12c0 10-6 16-14 20-8-4-14-10-14-20V11z') + p('M24 12v24M16 20h16'),
  steps: c(8, 36, 2.5, true) + c(16, 28, 2.5, true) + c(26, 30, 2.5, true) + c(32, 20, 2.5, true) + c(30, 10, 2.5, true) + c(40, 12, 2.5, true) + c(42, 22, 2.5, true) + p('M8 36l8-8 10 2 6-10-2-10 10 2 2 10'),
  elixir: c(24, 28, 12) + c(24, 28, 5, true) + p('M20 6h8M22 6v10M26 6v10'),
  wind: p('M6 16h22a5 5 0 1 0-5-5M6 24h30a5 5 0 1 1-5 5M6 32h16a4 4 0 1 1-4 4'),
  paper: p('M24 6a5 5 0 1 1 0 10 5 5 0 0 1 0-10zM10 18h28l-4 6h-6l2 18h-4l-2-10-2 10h-4l2-18h-6z'),
  breath: c(24, 24, 4, true) + '<circle cx="24" cy="24" r="10" stroke-dasharray="2 4"/>' + '<circle cx="24" cy="24" r="17" stroke-dasharray="1 5"/>',
  trigram: p('M10 12h28M10 24h11M27 24h11M10 36h28') ,
  cloud: p('M12 32a7 7 0 0 1 2-14 10 10 0 0 1 19-2 8 8 0 0 1 3 16zM16 38h6M26 38h10'),
  // Baseline
  parry: p('M10 38L34 10M38 38L14 10M8 40l4-4M40 40l-4-4'),
  dagger: p('M24 4l4 22h-8zM16 28h16M24 28v12') + c(24, 42, 2, true),
  cycle: p('M38 20a15 15 0 0 0-27-4M10 28a15 15 0 0 0 27 4M11 8v8h8M37 40v-8h-8'),
  lock: p('M14 22h20v16H14zM18 22v-6a6 6 0 0 1 12 0v6'),
};

export function icon(name: string): string {
  return `<svg viewBox="0 0 48 48" class="ic">${I[name] ?? c(24, 24, 10)}</svg>`;
}
