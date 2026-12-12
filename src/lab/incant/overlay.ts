import {
  FLICK_ANGLE,
  FLICK_DIRS,
  type AlignState,
  type FlickDir,
  type FlickState,
  type HoldState,
  type IncantSession,
  type NodesState,
  type RhythmState,
  type TraceState,
} from './methods';
import { TRADITION_CONFIGS, type TraditionConfig, type Vec2 } from './traditions';

/**
 * Renders the active incantation minigame on a crisp 2D canvas overlay,
 * styled uniquely for Kabbalah (silver-blue straight lines + Hebrew),
 * Vedic (saffron/gold mandala rings + flame), or Daoist (jade brush strokes + paper talisman).
 */
export class IncantOverlay {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private size = 440;
  private dpr = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.resize();
  }

  resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const s = Math.max(320, Math.min(460, Math.round(rect.width || 440)));
    this.size = s;
    this.canvas.width = Math.round(s * this.dpr);
    this.canvas.height = Math.round(s * this.dpr);
  }

  /** Convert client pointer coordinates to normalized [-1, 1] space inside the overlay circle. */
  toNorm(clientX: number, clientY: number): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const r = rect.width * 0.42;
    return {
      x: (clientX - cx) / r,
      y: (clientY - cy) / r,
    };
  }

  private toPx(p: Vec2): Vec2 {
    const half = this.size / 2;
    const r = this.size * 0.42;
    return { x: half + p.x * r, y: half + p.y * r };
  }

  render(session: IncantSession | null, nowSec: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.size, this.size);
    if (!session) {
      ctx.restore();
      return;
    }

    const cfg = TRADITION_CONFIGS[session.tradition];
    const half = this.size / 2;
    const radius = this.size * 0.44;

    this.drawTraditionBackdrop(ctx, cfg, half, radius, nowSec, session);

    const st = session.state;
    if (st.kind === 'trace') this.drawTrace(ctx, cfg, st);
    else if (st.kind === 'nodes') this.drawNodes(ctx, cfg, st, session.elapsed);
    else if (st.kind === 'rhythm') this.drawRhythm(ctx, cfg, st, session.elapsed);
    else if (st.kind === 'hold') this.drawHold(ctx, cfg, st);
    else if (st.kind === 'flick') this.drawFlick(ctx, cfg, st, session.elapsed);
    else if (st.kind === 'align') this.drawAlign(ctx, cfg, st, session.elapsed);

    // Subtle outer timer arc showing remaining maxTime
    const timeFrac = Math.max(0, 1 - session.elapsed / session.maxTime);
    ctx.beginPath();
    ctx.arc(half, half, radius + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * timeFrac);
    ctx.strokeStyle = cfg.primary;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  private drawTraditionBackdrop(
    ctx: CanvasRenderingContext2D,
    cfg: TraditionConfig,
    half: number,
    r: number,
    t: number,
    session: IncantSession,
  ): void {
    // Base translucent backing disc
    const bg = ctx.createRadialGradient(half, half, r * 0.1, half, half, r * 1.05);
    bg.addColorStop(0, `${cfg.deep}e6`);
    bg.addColorStop(0.85, `${cfg.deep}cc`);
    bg.addColorStop(1, `${cfg.deep}00`);
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(half, half, r * 1.05, 0, Math.PI * 2);
    ctx.fill();

    if (cfg.id === 'kabbalah') {
      // Straight-line geometric hexagram / octagram + silver-blue ticks
      ctx.save();
      ctx.translate(half, half);
      ctx.strokeStyle = cfg.primary;
      ctx.globalAlpha = 0.25;
      ctx.lineWidth = 1.2;
      for (let rot = 0; rot < 2; rot++) {
        ctx.beginPath();
        for (let i = 0; i <= 6; i++) {
          const a = (i / 6) * Math.PI * 2 + rot * (Math.PI / 6) + t * 0.08 * (rot ? -1 : 1);
          const px = Math.cos(a) * r * 0.94;
          const py = Math.sin(a) * r * 0.94;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      // Subtle crosshairs
      ctx.beginPath();
      ctx.moveTo(-r * 0.96, 0);
      ctx.lineTo(r * 0.96, 0);
      ctx.moveTo(0, -r * 0.96);
      ctx.lineTo(0, r * 0.96);
      ctx.stroke();
      ctx.restore();
    } else if (cfg.id === 'vedic') {
      // Saffron/gold mandala rings & rotating lotus petals
      ctx.save();
      ctx.translate(half, half);
      ctx.strokeStyle = cfg.primary;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 1.4;
      for (const frac of [0.96, 0.86, 0.52]) {
        ctx.beginPath();
        ctx.arc(0, 0, r * frac, 0, Math.PI * 2);
        ctx.stroke();
      }
      // 12 lotus petals around outer ring
      ctx.rotate(t * 0.14);
      const petals = 12;
      for (let i = 0; i < petals; i++) {
        const a = (i / petals) * Math.PI * 2;
        ctx.save();
        ctx.rotate(a);
        ctx.beginPath();
        ctx.moveTo(r * 0.86, -8);
        ctx.quadraticCurveTo(r * 1.03, 0, r * 0.86, 8);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    } else {
      // Daoist: stylized paper talisman slip border + cinnabar seal
      ctx.save();
      const padX = half - r * 0.78;
      const padY = half - r * 0.92;
      const w = r * 1.56;
      const h = r * 1.84;
      ctx.fillStyle = 'rgba(237, 224, 188, 0.11)';
      ctx.strokeStyle = cfg.primary;
      ctx.lineWidth = 1.6;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(padX, padY, w, h);
      ctx.strokeRect(padX, padY, w, h);
      ctx.globalAlpha = 0.35;
      ctx.strokeRect(padX + 6, padY + 6, w - 12, h - 12);

      // Cinnabar red seal stamp in bottom-right corner of slip (vector chop mark)
      ctx.globalAlpha = 0.78;
      const sx = padX + w - 34;
      const sy = padY + h - 34;
      ctx.strokeStyle = cfg.seal ?? '#d9483b';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(sx, sy, 22, 22);
      ctx.beginPath();
      ctx.moveTo(sx + 5, sy + 7);
      ctx.lineTo(sx + 17, sy + 7);
      ctx.moveTo(sx + 11, sy + 4);
      ctx.lineTo(sx + 11, sy + 18);
      ctx.moveTo(sx + 6, sy + 13);
      ctx.lineTo(sx + 16, sy + 13);
      ctx.stroke();
      ctx.restore();
    }

    // Header label inside top of circle
    ctx.save();
    ctx.fillStyle = cfg.bright;
    ctx.globalAlpha = 0.85;
    ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    const sub = this.flavorTitle(cfg, session);
    ctx.fillText(`${cfg.name.toUpperCase()} · ${sub.toUpperCase()}`, half, half - r + 20);
    ctx.restore();
  }

  private flavorTitle(cfg: TraditionConfig, session: IncantSession): string {
    switch (session.method) {
      case 'trace':
        return cfg.traceName;
      case 'nodes':
        return cfg.nodeSetName;
      case 'rhythm':
        return cfg.rhythmName;
      case 'hold':
        return cfg.holdName;
      case 'flick':
        return cfg.flickName;
      case 'align':
        return cfg.alignName;
    }
  }

  private drawTrace(ctx: CanvasRenderingContext2D, cfg: TraditionConfig, st: TraceState): void {
    const tpl = st.template;
    if (tpl.length < 2) return;

    // Guide path
    ctx.save();
    ctx.beginPath();
    const p0 = this.toPx(tpl[0]);
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < tpl.length; i++) {
      const p = this.toPx(tpl[i]);
      ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = cfg.primary;
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = cfg.id === 'daoist' ? 14 : 10;
    ctx.lineCap = 'round';
    ctx.lineJoin = cfg.id === 'kabbalah' ? 'miter' : 'round';
    ctx.stroke();

    // Dashed centerline guide
    ctx.setLineDash(cfg.id === 'kabbalah' ? [8, 6] : [5, 7]);
    ctx.strokeStyle = cfg.bright;
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);

    // Start marker
    ctx.fillStyle = cfg.bright;
    ctx.beginPath();
    ctx.arc(p0.x, p0.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = cfg.deep;
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('S', p0.x, p0.y + 0.5);

    // End marker
    const pe = this.toPx(tpl[tpl.length - 1]);
    ctx.strokeStyle = cfg.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pe.x, pe.y, 6, 0, Math.PI * 2);
    ctx.stroke();

    // Player stroke
    if (st.points.length >= 2) {
      ctx.shadowColor = cfg.primary;
      ctx.shadowBlur = 14;
      ctx.strokeStyle = cfg.bright;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (cfg.id === 'daoist') {
        // Calligraphic variable brush thickness
        for (let i = 1; i < st.points.length; i++) {
          const a = this.toPx(st.points[i - 1]);
          const b = this.toPx(st.points[i]);
          const u = i / st.points.length;
          ctx.lineWidth = 4 + Math.sin(u * Math.PI) * 7;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      } else {
        ctx.lineWidth = 5;
        ctx.beginPath();
        const s0 = this.toPx(st.points[0]);
        ctx.moveTo(s0.x, s0.y);
        for (let i = 1; i < st.points.length; i++) {
          const sp = this.toPx(st.points[i]);
          ctx.lineTo(sp.x, sp.y);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawNodes(
    ctx: CanvasRenderingContext2D,
    cfg: TraditionConfig,
    st: NodesState,
    elapsed: number,
  ): void {
    const nodes = cfg.nodes;
    ctx.save();

    // Constellation guide lines
    ctx.beginPath();
    for (let i = 0; i < nodes.length; i++) {
      const p = this.toPx(nodes[i]);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = cfg.primary;
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Completed connecting lines
    if (st.nextIndex >= 2) {
      ctx.beginPath();
      for (let i = 0; i < st.nextIndex; i++) {
        const p = this.toPx(nodes[i]);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = cfg.bright;
      ctx.shadowColor = cfg.primary;
      ctx.shadowBlur = 12;
      ctx.globalAlpha = 0.95;
      ctx.lineWidth = cfg.id === 'daoist' ? 4.5 : 3;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // Draw each node
    const errFlash = elapsed - st.lastErrorAt < 0.28;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const p = this.toPx(n);
      const done = i < st.nextIndex;
      const active = i === st.nextIndex;
      const r = active ? 24 + Math.sin(elapsed * 10) * 2.5 : 20;

      ctx.beginPath();
      if (cfg.id === 'kabbalah') {
        // Diamond node
        ctx.moveTo(p.x, p.y - r);
        ctx.lineTo(p.x + r, p.y);
        ctx.lineTo(p.x, p.y + r);
        ctx.lineTo(p.x - r, p.y);
        ctx.closePath();
      } else {
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      }

      ctx.fillStyle = done
        ? cfg.primary
        : active && errFlash
          ? '#ff4d4d'
          : active
            ? `${cfg.primary}55`
            : 'rgba(12, 18, 28, 0.78)';
      ctx.fill();

      ctx.lineWidth = active ? 3 : 1.5;
      ctx.strokeStyle = done || active ? cfg.bright : `${cfg.primary}88`;
      if (active) {
        ctx.shadowColor = cfg.primary;
        ctx.shadowBlur = 14;
      }
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Glyph + order number
      ctx.fillStyle = done ? cfg.deep : cfg.bright;
      ctx.font = 'bold 16px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(n.glyph, p.x, p.y - 2);

      ctx.fillStyle = done ? cfg.deep : cfg.accent;
      ctx.font = 'bold 10px ui-monospace, monospace';
      ctx.fillText(String(i + 1), p.x, p.y + 13);
    }

    ctx.restore();
  }

  private drawRhythm(
    ctx: CanvasRenderingContext2D,
    cfg: TraditionConfig,
    st: RhythmState,
    elapsed: number,
  ): void {
    const half = this.size / 2;
    const hitX = half - 115;
    const trackRight = half + 150;
    const speedPxPerSec = 175;

    ctx.save();

    // Horizontal cadence lane
    ctx.strokeStyle = `${cfg.primary}66`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(hitX - 30, half);
    ctx.lineTo(trackRight, half);
    ctx.stroke();

    // Hit zone ring
    ctx.beginPath();
    ctx.arc(hitX, half, 26, 0, Math.PI * 2);
    ctx.fillStyle = `${cfg.primary}22`;
    ctx.fill();
    ctx.strokeStyle = cfg.bright;
    ctx.lineWidth = 3;
    ctx.shadowColor = cfg.primary;
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Beats travelling right -> left into hitX
    for (const b of st.beats) {
      const dt = b.targetTime - elapsed;
      const bx = hitX + dt * speedPxPerSec;
      if (bx < hitX - 65 || bx > trackRight + 40) continue;

      const isHit = b.status === 'hit';
      const isMiss = b.status === 'miss';
      const near = b.status === 'pending' && Math.abs(dt) <= 0.26;
      const r = near ? 24 : 20;

      ctx.beginPath();
      ctx.arc(bx, half, r, 0, Math.PI * 2);
      ctx.fillStyle = isHit
        ? cfg.primary
        : isMiss
          ? 'rgba(220, 60, 60, 0.5)'
          : near
            ? `${cfg.primary}88`
            : 'rgba(14, 20, 32, 0.9)';
      ctx.fill();
      ctx.lineWidth = near ? 3 : 2;
      ctx.strokeStyle = isMiss ? '#ff6a6a' : cfg.bright;
      ctx.stroke();

      // Key prompt
      ctx.fillStyle = isHit ? cfg.deep : '#ffffff';
      ctx.font = '800 16px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.key, bx, half - 1);

      // Tradition glyph above beat
      ctx.fillStyle = cfg.accent;
      ctx.font = 'bold 14px serif';
      ctx.fillText(b.glyph, bx, half - 34);
    }

    // Next pending key big badge below
    const next = st.beats.find((b) => b.status === 'pending');
    if (next) {
      ctx.fillStyle = cfg.bright;
      ctx.font = '700 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`NEXT KEY: [ ${next.key} ]`, half, half + 72);
    }

    if (st.lastFeedback && elapsed - st.lastFeedbackAt < 0.7) {
      ctx.fillStyle = st.lastFeedback.includes('Wrong') || st.lastFeedback.includes('Missed') ? '#ff7a7a' : cfg.bright;
      ctx.font = '700 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(st.lastFeedback, half, half + 102);
    }

    ctx.restore();
  }

  private drawHold(ctx: CanvasRenderingContext2D, cfg: TraditionConfig, st: HoldState): void {
    const half = this.size / 2;
    const maxR = this.size * 0.34;
    const targetR = maxR * st.target;
    const goodIn = maxR * Math.max(0.05, st.target - st.goodHalf);
    const goodOut = maxR * Math.min(0.98, st.target + st.goodHalf);
    const perfIn = maxR * Math.max(0.05, st.target - st.perfectHalf);
    const perfOut = maxR * Math.min(0.98, st.target + st.perfectHalf);
    const curR = maxR * st.progress;

    ctx.save();

    // Outer boundary
    ctx.beginPath();
    ctx.arc(half, half, maxR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Good release band (donut)
    ctx.beginPath();
    ctx.arc(half, half, (goodIn + goodOut) / 2, 0, Math.PI * 2);
    ctx.strokeStyle = `${cfg.primary}38`;
    ctx.lineWidth = goodOut - goodIn;
    ctx.stroke();

    // Perfect core band
    ctx.beginPath();
    ctx.arc(half, half, (perfIn + perfOut) / 2, 0, Math.PI * 2);
    ctx.strokeStyle = `${cfg.bright}88`;
    ctx.lineWidth = Math.max(4, perfOut - perfIn);
    ctx.stroke();

    // Target ring line
    ctx.beginPath();
    ctx.arc(half, half, targetR, 0, Math.PI * 2);
    ctx.strokeStyle = cfg.bright;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Expanding charge ring
    const inSweet = Math.abs(st.progress - st.target) <= st.goodHalf;
    const inPerf = Math.abs(st.progress - st.target) <= st.perfectHalf;
    ctx.beginPath();
    ctx.arc(half, half, Math.max(4, curR), 0, Math.PI * 2);
    ctx.strokeStyle = inPerf ? '#ffffff' : inSweet ? cfg.bright : cfg.primary;
    ctx.lineWidth = inPerf ? 7 : 5;
    ctx.shadowColor = cfg.primary;
    ctx.shadowBlur = inSweet ? 18 : 8;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Center glyph & prompt
    ctx.fillStyle = cfg.bright;
    ctx.font = 'bold 34px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(cfg.traceGlyph, half, half - 4);

    ctx.fillStyle = cfg.accent;
    ctx.font = '700 12px sans-serif';
    ctx.fillText(
      st.holding ? (inPerf ? 'RELEASE NOW!' : inSweet ? 'RELEASE!' : 'HOLDING...') : 'HOLD LMB OR SPACE',
      half,
      half + maxR + 24,
    );

    ctx.restore();
  }

  private drawFlick(
    ctx: CanvasRenderingContext2D,
    cfg: TraditionConfig,
    st: FlickState,
    elapsed: number,
  ): void {
    const half = this.size / 2;
    const r = this.size * 0.28;
    const expected = st.sequence[st.step];

    ctx.save();

    // Draw 4 directional sectors around center
    for (const dir of FLICK_DIRS) {
      const ang = FLICK_ANGLE[dir];
      const isTarget = dir === expected;
      const sx = half + Math.cos(ang) * r;
      const sy = half + Math.sin(ang) * r;

      // Sector wedge
      ctx.beginPath();
      ctx.moveTo(half, half);
      ctx.arc(half, half, r * 1.15, ang - Math.PI / 4 + 0.08, ang + Math.PI / 4 - 0.08);
      ctx.closePath();
      ctx.fillStyle = isTarget ? `${cfg.primary}50` : 'rgba(255,255,255,0.05)';
      ctx.fill();
      ctx.strokeStyle = isTarget ? cfg.bright : `${cfg.primary}44`;
      ctx.lineWidth = isTarget ? 2.8 : 1.2;
      if (isTarget) {
        ctx.shadowColor = cfg.primary;
        ctx.shadowBlur = 14;
      }
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Direction glyph & arrow
      ctx.fillStyle = isTarget ? '#ffffff' : cfg.accent;
      ctx.font = isTarget ? 'bold 24px serif' : 'bold 18px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cfg.flickGlyphs[dir], sx, sy - 6);

      const arrow = dir === 'up' ? '▲' : dir === 'right' ? '▶' : dir === 'down' ? '▼' : '◀';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(arrow, sx, sy + 14);
    }

    // Live vector from hub to cursor
    const dx = st.cursor.x - st.hub.x;
    const dy = st.cursor.y - st.hub.y;
    const len = Math.min(1, Math.hypot(dx, dy) / 0.36);
    if (len > 0.05) {
      const ang = Math.atan2(dy, dx);
      ctx.beginPath();
      ctx.moveTo(half, half);
      ctx.lineTo(half + Math.cos(ang) * len * r * 0.9, half + Math.sin(ang) * len * r * 0.9);
      ctx.strokeStyle = cfg.bright;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Sequence progress pills at bottom
    const pillY = half + r * 1.38;
    for (let i = 0; i < st.sequence.length; i++) {
      const d: FlickDir = st.sequence[i];
      const px = half + (i - 1) * 44;
      const done = i < st.step;
      const cur = i === st.step;
      ctx.beginPath();
      ctx.arc(px, pillY, 15, 0, Math.PI * 2);
      ctx.fillStyle = done ? cfg.primary : cur ? `${cfg.primary}44` : 'rgba(0,0,0,0.45)';
      ctx.fill();
      ctx.strokeStyle = done || cur ? cfg.bright : `${cfg.primary}66`;
      ctx.lineWidth = cur ? 2.5 : 1.2;
      ctx.stroke();
      const arrow = d === 'up' ? '↑' : d === 'right' ? '→' : d === 'down' ? '↓' : '←';
      ctx.fillStyle = done ? cfg.deep : '#ffffff';
      ctx.font = 'bold 15px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(arrow, px, pillY);
    }

    if (st.lastFlash && elapsed - st.lastFlashAt < 0.3) {
      ctx.fillStyle = st.lastFlash === 'ok' ? cfg.bright : '#ff6b6b';
      ctx.font = '700 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(st.lastFlash === 'ok' ? 'CHAINED!' : 'WRONG SECTOR', half, half - r * 1.24);
    }

    ctx.restore();
  }

  private drawAlign(
    ctx: CanvasRenderingContext2D,
    cfg: TraditionConfig,
    st: AlignState,
    elapsed: number,
  ): void {
    const half = this.size / 2;
    const outerR = this.size * 0.31;
    const innerR = this.size * 0.21;

    ctx.save();

    // Outer rotating seal ring
    ctx.beginPath();
    ctx.arc(half, half, outerR, 0, Math.PI * 2);
    ctx.strokeStyle = `${cfg.primary}55`;
    ctx.lineWidth = 10;
    ctx.stroke();

    // Target aperture arc on outer ring
    const goodSpan = 0.44;
    const perfSpan = 0.14;
    ctx.beginPath();
    ctx.arc(half, half, outerR, st.targetAngle - goodSpan, st.targetAngle + goodSpan);
    ctx.strokeStyle = `${cfg.primary}aa`;
    ctx.lineWidth = 12;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(half, half, outerR, st.targetAngle - perfSpan, st.targetAngle + perfSpan);
    ctx.strokeStyle = cfg.bright;
    ctx.lineWidth = 14;
    ctx.shadowColor = cfg.primary;
    ctx.shadowBlur = 14;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Inner player-rotated ring
    ctx.beginPath();
    ctx.arc(half, half, innerR, 0, Math.PI * 2);
    ctx.strokeStyle = `${cfg.bright}66`;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Player alignment needle
    const nx0 = half + Math.cos(st.cursorAngle) * (innerR * 0.45);
    const ny0 = half + Math.sin(st.cursorAngle) * (innerR * 0.45);
    const nx1 = half + Math.cos(st.cursorAngle) * (outerR + 12);
    const ny1 = half + Math.sin(st.cursorAngle) * (outerR + 12);
    ctx.beginPath();
    ctx.moveTo(nx0, ny0);
    ctx.lineTo(nx1, ny1);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.shadowColor = cfg.primary;
    ctx.shadowBlur = 10;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Cardinal glyphs around ring
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 - Math.PI / 2;
      ctx.fillStyle = cfg.accent;
      ctx.font = 'bold 14px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cfg.alignGlyphs[i], half + Math.cos(a) * (outerR + 24), half + Math.sin(a) * (outerR + 24));
    }

    // Center stage indicator
    ctx.fillStyle = cfg.bright;
    ctx.font = '700 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`SEAL ${st.stage + 1} / ${st.totalStages}`, half, half - 6);
    ctx.fillStyle = cfg.accent;
    ctx.font = '600 11px sans-serif';
    ctx.fillText('AIM + LMB LOCK', half, half + 12);

    if (st.lastFlash && elapsed - st.lastFlashAt < 0.65) {
      ctx.fillStyle = st.lastFlash === 'SLIP' ? '#ff7a7a' : cfg.bright;
      ctx.font = '700 12px sans-serif';
      ctx.fillText(st.lastFlash, half, half + outerR + 40);
    }

    ctx.restore();
  }
}
