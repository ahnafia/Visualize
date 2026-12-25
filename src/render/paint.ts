import type { Color, Mark } from '../core/marks.ts';
import type { Shown } from './blend.ts';
import { FONT, PALETTE, type Theme } from './theme.ts';
type C2 = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const P2 = new Map<string, Path2D>(); const p2 = (d: string) => { let p = P2.get(d); if (!p) { if (P2.size > 6000) P2.clear(); P2.set(d, (p = new Path2D(d))); } return p; };
const RGB = new Map<string, [number, number, number]>(); const rgb = (h: string) => { let c = RGB.get(h); if (!c) RGB.set(h, (c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) as any)); return c!; };
export const mix = (a: string, b: string, k: number) => { const A = rgb(a), B = rgb(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(',')})`; };

/** Paints marks in board units. `s` is screen pixels per unit and drives semantic zoom and minimum line widths. */
export function paint(c: C2, marks: Shown[], th: Theme, s: number, alpha = 1) {
  const pal = PALETTE[th]; const col = (n: Color | undefined, was: string | undefined, k?: number) => (!n ? undefined : was && k !== undefined && was !== n ? mix(pal[was as Color] ?? pal.ink, pal[n], k) : pal[n]);
  let sorted = marks; for (let i = 1; i < marks.length; i++) if ((marks[i].z ?? 5) < (marks[i - 1].z ?? 5)) { sorted = marks.map((m, i) => [m, i] as const).sort((a, b) => (a[0].z ?? 5) - (b[0].z ?? 5) || a[1] - b[1]).map(x => x[0]); break; }
  for (const m of sorted) {
    let o = (m.o ?? 1) * alpha; if (m.lod) { const [a, b] = m.lod; o *= Math.max(0, Math.min(1, (s - a) / (a * 0.25 + 0.01))) * (b > 1e8 ? 1 : Math.max(0, Math.min(1, (b * 1.2 - s) / (b * 0.2)))); } if (o <= 0.004) continue;
    const mx = m.mix; if (m.clip) { c.save(); c.beginPath(); c.rect(...m.clip); c.clip(); }
    c.globalAlpha = o;
    switch (m.t) {
      case 'path': {
        const p = m.p; let n = p.length; if (n < 4) break; const g = m.grow ?? 1; c.beginPath(); let ex = 0, ey = 0, px = 0, py = 0;
        if (g < 1 && !m.fill) { let T = 0; for (let i = 2; i < n; i += 2) { const d = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); if (d === d) T += d; } let left = T * g; let pen = false; for (let i = 0; i < n; i += 2) { if (p[i] !== p[i]) { pen = false; continue; } if (!pen) { c.moveTo(p[i], p[i + 1]); pen = true; ex = p[i]; ey = p[i + 1]; continue; } const d = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); px = p[i - 2]; py = p[i - 1]; if (d <= left) { c.lineTo(p[i], p[i + 1]); left -= d; ex = p[i]; ey = p[i + 1]; } else { const f = left / (d || 1); ex = p[i - 2] + (p[i] - p[i - 2]) * f; ey = p[i - 1] + (p[i + 1] - p[i - 1]) * f; c.lineTo(ex, ey); break; } } }
        else {
          if (m.smooth && n >= 6) { const N = n / 2; const at = (i: number) => (m.close ? ((i % N) + N) % N : Math.max(0, Math.min(N - 1, i))); c.moveTo(p[0], p[1]); for (let i = 0; i < (m.close ? N : N - 1); i++) { const a = at(i - 1) * 2, b = at(i) * 2, d = at(i + 1) * 2, e = at(i + 2) * 2; const k = 1 / 6; c.bezierCurveTo(p[b] + (p[d] - p[a]) * k, p[b + 1] + (p[d + 1] - p[a + 1]) * k, p[d] - (p[e] - p[b]) * k, p[d + 1] - (p[e + 1] - p[b + 1]) * k, p[d], p[d + 1]); } }
          else { let pen = false; for (let i = 0; i < n; i += 2) { if (p[i] !== p[i]) { pen = false; continue; } pen ? c.lineTo(p[i], p[i + 1]) : c.moveTo(p[i], p[i + 1]); pen = true; } }
          if (m.close) c.closePath(); ex = p[n - 2]; ey = p[n - 1]; let i = n - 4; while (i > 0 && Math.hypot(p[i] - ex, p[i + 1] - ey) < 2) i -= 2; px = p[i]; py = p[i + 1];
        }
        if (m.fill && (m.fo ?? 1) > 0) { c.globalAlpha = o * (m.fo ?? 1); c.fillStyle = col(m.fill, mx?.fill, mx?.k)!; c.fill(); c.globalAlpha = o; }
        const st = col(m.stroke, mx?.stroke, mx?.k); if (st && (m.w ?? 0) > 0) { c.strokeStyle = st; c.lineWidth = Math.max(m.w!, 0.7 / s); c.lineJoin = 'round'; c.lineCap = m.dash ? 'butt' : 'round'; c.setLineDash(m.dash ?? []); c.stroke(); if (m.dash) c.setLineDash([]);
          const hd = (x: number, y: number, fx: number, fy: number, h: number) => { const L = Math.hypot(x - fx, y - fy); if (!L || h < 1) return; const ux = (x - fx) / L, uy = (y - fy) / L, q = m.w! * 0.5; const X = x + ux * q, Y = y + uy * q; c.beginPath(); c.moveTo(X + ux * 2, Y + uy * 2); c.lineTo(X - ux * h - uy * h * 0.45, Y - uy * h + ux * h * 0.45); c.lineTo(X - ux * h * 0.72, Y - uy * h * 0.72); c.lineTo(X - ux * h + uy * h * 0.45, Y - uy * h - ux * h * 0.45); c.closePath(); c.fillStyle = st; c.fill(); }; if (m.head) hd(ex, ey, px, py, m.head); if (m.tail) hd(p[0], p[1], p[2], p[3], m.tail); }
        break;
      }
      case 'circle': { const r = Math.max(0, m.r * (m.grow ?? 1)); c.beginPath(); c.arc(m.x, m.y, r, 0, 6.2832); if (m.fill) { const f = col(m.fill, mx?.fill, mx?.k)!; c.globalAlpha = o * (m.fo ?? 1); if (m.shade && r > 2) { const g = c.createRadialGradient(m.x - r * 0.35, m.y - r * 0.4, r * 0.1, m.x, m.y, r); const b = f.startsWith('#') ? f : pal[m.fill]; g.addColorStop(0, mix(b, '#ffffff', 0.45)); g.addColorStop(0.55, b); g.addColorStop(1, mix(b, '#000000', 0.32)); c.fillStyle = g; } else c.fillStyle = f; c.fill(); c.globalAlpha = o; } if (m.stroke) { c.strokeStyle = col(m.stroke, mx?.stroke, mx?.k)!; c.lineWidth = m.w ?? 2; c.stroke(); } break; }
      case 'rect': { c.beginPath(); m.r ? c.roundRect(m.x, m.y, Math.max(0, m.w_), Math.max(0, m.h), Math.min(m.r, Math.abs(m.w_) / 2, Math.abs(m.h) / 2)) : c.rect(m.x, m.y, m.w_, m.h); if (m.fill && (m.fo ?? 1) > 0) { c.globalAlpha = o * (m.fo ?? 1); c.fillStyle = col(m.fill, mx?.fill, mx?.k)!; c.fill(); c.globalAlpha = o; } if (m.stroke) { c.strokeStyle = col(m.stroke, mx?.stroke, mx?.k)!; c.lineWidth = Math.max(m.w ?? 1.5, 0.7 / s); c.setLineDash(m.dash ?? []); c.stroke(); if (m.dash) c.setLineDash([]); } break; }
      case 'text': { if (!m.s || m.size * s < 2.2) break; const size = m.tick ? m.size * Math.min(1.7, Math.max(1, 10.5 / (m.size * s))) : m.size; c.font = `${m.weight ?? 450} ${size}px ${FONT}`; c.textAlign = m.align === 'c' ? 'center' : m.align === 'r' ? 'right' : 'left'; c.textBaseline = 'alphabetic'; if (m.halo) { c.strokeStyle = pal.bg; c.lineWidth = Math.max(3, m.size * 0.28); c.lineJoin = 'round'; c.strokeText(m.s, m.x, m.y); } c.fillStyle = col(m.color ?? 'ink', mx?.color, mx?.k)!; c.fillText(m.s, m.x, m.y); break; }
      case 'glyph': { c.save(); c.translate(m.x, m.y); c.scale(m.sx, m.sy); c.fillStyle = col(m.color ?? 'ink', mx?.color, mx?.k)!; c.fill(p2(m.d)); c.restore(); break; }
      case 'grid': { const n = m.cols, R = m.v.length / n, cw = m.w_ / n, ch = m.h / R; const A = rgb(pal[m.a]), B = rgb(pal[m.b]), Z = rgb(pal.bg); for (let i = 0; i < m.v.length; i++) { const v = Math.max(-1, Math.min(1, m.v[i])), T = v < 0 ? A : B, k = Math.abs(v); c.fillStyle = `rgb(${T.map((t, j) => Math.round(Z[j] + (t - Z[j]) * k)).join(',')})`; c.fillRect(m.x + (i % n) * cw, m.y + Math.floor(i / n) * ch, cw + 0.6, ch + 0.6); } break; }
      case 'mesh': { const { nx, ny, p, q, v } = m, W = nx + 1; const Q: [number, number][] = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * W + i; const d = q[a] + q[a + 1] + q[a + W] + q[a + W + 1]; if (d === d) Q.push([d, a]); } Q.sort((x, y) => y[0] - x[0]); const A = rgb(pal[m.a]), B = rgb(pal[m.b]); const lim = m.grow === undefined ? Q.length : Q.length * m.grow; const line = mix(pal.bg, pal.ink, 0.25); c.lineWidth = 0.6; for (let n = 0; n < lim; n++) { const a = Q[n][1], b = a + 1, d = a + W, e = d + 1; const t = Math.max(0, Math.min(1, (v[a] + v[b] + v[d] + v[e]) / 4)); if (Math.max(v[a], v[b], v[d], v[e]) >= 1 && Math.min(v[a], v[b], v[d], v[e]) >= 1) continue; const cr = (p[2 * b] - p[2 * a]) * (p[2 * d + 1] - p[2 * a + 1]) - (p[2 * b + 1] - p[2 * a + 1]) * (p[2 * d] - p[2 * a]); const sh = 0.82 + 0.18 * Math.sign(cr) * Math.min(1, Math.abs(cr) / 60); c.globalAlpha = o * (m.fo ?? 1) * 0.86; c.fillStyle = `rgb(${A.map((x, i) => Math.round((x + (B[i] - x) * t) * sh)).join(',')})`; c.beginPath(); c.moveTo(p[2 * a], p[2 * a + 1]); c.lineTo(p[2 * b], p[2 * b + 1]); c.lineTo(p[2 * e], p[2 * e + 1]); c.lineTo(p[2 * d], p[2 * d + 1]); c.closePath(); c.fill(); c.globalAlpha = o * 0.35; c.strokeStyle = line; c.stroke(); } break; }
    }
    if (m.clip) c.restore();
  }
  c.globalAlpha = 1;
}
export type { Mark };
