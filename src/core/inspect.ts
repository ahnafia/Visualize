/**
 * Reads a finished drawing the way an eye would and says what cannot be read.
 * It looks only at marks, so it knows no subject and no object type: whatever draws, this checks.
 */
import { bounds, textW, type Drawing, type Mark } from './marks.ts';

export type FaultKind = 'overlap' | 'crossed' | 'outside' | 'clipped' | 'raw' | 'empty' | 'small';
export interface Fault { kind: FaultKind; /** the words that cannot be read */ text: string; /** what is in the way */ by?: string; part?: string; why: string }

export type Box = [number, number, number, number];
interface Word { s: string; b: Box; size: number; part?: string; key: string; halo: boolean; z: number }

const area = (b: Box) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const both = (a: Box, b: Box): Box => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const seen = (m: Mark) => !m.lod && (m.o ?? 1) > 0.3;

/** Every run of text on the drawing with the box its letters really fill. A formula is one word, however many glyphs it has. */
export function words(d: Drawing): Word[] {
  const out: Word[] = []; const sums = new Map<string, Mark[]>();
  for (const m of d.marks) {
    if (!seen(m)) continue;
    if (m.t === 'text' && m.s.trim()) {
      const w = textW(m.s, m.size, m.weight), x = m.align === 'c' ? m.x - w / 2 : m.align === 'r' ? m.x - w : m.x;
      out.push({ s: m.s, b: [x, m.y - m.size * 0.72, x + w, m.y + m.size * 0.04], size: m.size, part: m.part, key: m.k, halo: !!m.halo, z: m.z ?? 5 });
    } else if (m.t === 'glyph') { const k = m.k.slice(0, m.k.lastIndexOf('/')); sums.set(k, [...(sums.get(k) ?? []), m]); }
  }
  for (const [k, g] of sums) { const b = bounds(g) as Box; out.push({ s: '(formula)', b, size: Math.max(...g.map(m => Math.abs((m as any).sy) * 1000)), part: g[0].part, key: k, halo: false, z: g[0].z ?? 5 }); }
  return out;
}

/** The length of a segment that lies inside a box. */
function inside(x1: number, y1: number, x2: number, y2: number, b: Box): number {
  let a = 0, z = 1; const dx = x2 - x1, dy = y2 - y1;
  for (const [p, q] of [[-dx, x1 - b[0]], [dx, b[2] - x1], [-dy, y1 - b[1]], [dy, b[3] - y1]]) { if (Math.abs(p) < 1e-9) { if (q < 0) return 0; continue; } const r = q / p; if (p < 0) a = Math.max(a, r); else z = Math.min(z, r); }
  return z <= a ? 0 : (z - a) * Math.hypot(dx, dy);
}
/** Closed shapes that can hold words: their outline as a box. */
export function holders(d: Drawing): { b: Box; k: string; z: number; round: boolean }[] {
  const o: { b: Box; k: string; z: number; round: boolean }[] = [];
  for (const m of d.marks) {
    if (!seen(m) || m.clip) continue;
    if (m.t === 'rect' && (m.stroke || (m.fo ?? 1) > 0.05 && m.fill) && m.w_ > 24 && m.h > 14) o.push({ b: [m.x, m.y, m.x + m.w_, m.y + m.h], k: m.k, z: m.z ?? 5, round: false });
    else if (m.t === 'circle' && m.r > 14) o.push({ b: [m.x - m.r, m.y - m.r, m.x + m.r, m.y + m.r], k: m.k, z: m.z ?? 5, round: true });
    else if (m.t === 'path' && m.close && m.p.length === 8) { const b = bounds([m]) as Box; const flat = [0, 2, 4, 6].every(i => { const j = (i + 2) % 8; return Math.abs(m.p[i] - m.p[j]) < 1 || Math.abs(m.p[i + 1] - m.p[j + 1]) < 1; }); if (flat && b[2] - b[0] > 24 && b[3] - b[1] > 14) o.push({ b, k: m.k, z: m.z ?? 5, round: false }); }
  }
  return o;
}
/** Text that still has its scaffolding on: braces nobody filled in, TeX commands, dollar signs around a formula. */
export const isRaw = (s: string): boolean => /\{[^{}]*[A-Za-z][^{}]*\}/.test(s) && !/^\s*\{[^{}]*,[^{}]*\}\s*$/.test(s) || /\\[A-Za-z]{2,}/.test(s) || /[\^_]\{/.test(s) || /\$[^$\s][^$]*[\\^_][^$]*\$/.test(s) || /\b(?:undefined|NaN|\[object Object\])\b/.test(s);

/** The longest stretch of one line that runs through a box. Grids and axes do not count: labels stand on those by custom. */
export function across(core: Box, marks: Mark[]): { cut: number; by: string } {
  let cut = 0, by = '';
  for (const m of marks) {
    if (m.t !== 'path' || !m.stroke || m.stroke === 'faint' || m.stroke === 'bg' || m.p.length < 4 || (m.o ?? 1) < 0.35) continue;
    if (/^(?:gx|gy|g[xyz]?-?\d|grid|ax|ay|kx|ky|T[xy]-?\d)/.test(m.k)) continue;
    const n = m.p.length, end = m.close ? n : n - 2; let L = 0;
    for (let i = 0; i < end; i += 2) { const x1 = m.p[i], y1 = m.p[i + 1], x2 = m.p[(i + 2) % n], y2 = m.p[(i + 3) % n]; if (x1 !== x1 || x2 !== x2) continue; L += inside(x1, y1, x2, y2, m.clip ? both(core, [m.clip[0], m.clip[1], m.clip[0] + m.clip[2], m.clip[1] + m.clip[3]]) : core); }
    if (L > cut) { cut = L; by = m.k; }
  }
  return { cut, by };
}
/** `scale`: screen pixels per board unit, to judge size on the screen it is shown on. Left out, size is not judged. */
export function inspect(d: Drawing, o: { scale?: number; min?: number } = {}): Fault[] {
  const out: Fault[] = []; const W = words(d);
  const marks = d.marks.filter(m => seen(m) && !(m.t === 'rect' && !m.stroke && !m.fill));
  if (!(d.w > 0 && d.h > 0) || !marks.length) return [{ kind: 'empty', text: '', why: 'nothing is drawn' }];
  for (const w of W) {
    if (isRaw(w.s)) out.push({ kind: 'raw', text: w.s, part: w.part, why: `"${w.s.slice(0, 60)}" shows its own markup instead of what it stands for` });
    if (w.b[0] < -3 || w.b[1] < -3 || w.b[2] > d.w + 3 || w.b[3] > d.h + 3) out.push({ kind: 'clipped', text: w.s, part: w.part, why: `"${w.s.slice(0, 60)}" runs over the edge of the drawing` });
    if (o.scale !== undefined && w.size * o.scale < (o.min ?? 10)) out.push({ kind: 'small', text: w.s, part: w.part, why: `"${w.s.slice(0, 60)}" is ${(w.size * o.scale).toFixed(1)} px high` });
  }
  for (let i = 0; i < W.length; i++) for (let j = i + 1; j < W.length; j++) {
    const p = W[i], q = W[j], c = both(p.b, q.b);
    if (c[2] - c[0] < 2.5 || c[3] - c[1] < 2.5) continue;
    if (area(c) < 0.08 * Math.min(area(p.b), area(q.b))) continue;
    out.push({ kind: 'overlap', text: p.s, by: q.s, part: q.part ?? p.part, why: `"${p.s.slice(0, 40)}" and "${q.s.slice(0, 40)}" are written on top of each other` });
  }
  const H = holders(d);
  for (const w of W) {
    const cx = (w.b[0] + w.b[2]) / 2, cy = (w.b[1] + w.b[3]) / 2, ww = w.b[2] - w.b[0];
    const own = H.filter(h => cx > h.b[0] && cx < h.b[2] && cy > h.b[1] && cy < h.b[3]).sort((a, b) => area(a.b) - area(b.b))[0];
    /* a word that starts in the middle of a shape and sticks out of it on both sides was meant for the inside */
    if (own && (w.b[0] < own.b[0] - 1 && w.b[2] > own.b[2] + 1) && Math.abs(cx - (own.b[0] + own.b[2]) / 2) < 0.2 * (own.b[2] - own.b[0]) && ww < 6 * (own.b[2] - own.b[0])) { out.push({ kind: 'outside', text: w.s, by: own.k, part: w.part, why: `"${w.s.slice(0, 60)}" is wider than the shape it stands in` }); continue; }
    const core: Box = [w.b[0] + 1.5, w.b[1] + (w.b[3] - w.b[1]) * 0.18, w.b[2] - 1.5, w.b[3] - (w.b[3] - w.b[1]) * 0.12]; if (core[2] <= core[0]) continue;
    /* a sign on its own (a sharp, a cross) is placed on lines on purpose; a disc or box under a word hides the lines behind it */
    if (!/[\p{L}\p{N}]/u.test(w.s)) continue; const base = marks.findIndex(m => m.k === w.key); const under = marks.findLastIndex((m, i) => i < base && (m.t === 'circle' ? Math.hypot(cx - m.x, cy - m.y) < m.r * 0.5 : m.t === 'rect' && core[0] > m.x && core[2] < m.x + m.w_ && core[1] > m.y && core[3] < m.y + m.h) && 'fill' in m && !!m.fill && (m.fo ?? 1) > 0.85);
    const { cut, by } = across(core, under < 0 ? marks : marks.filter((m, i) => i > under || (m.z ?? 5) > (marks[under].z ?? 5)));
    /* a background is kept clear behind some words: a line that only passes under them does not hide them, one that runs along them does */
    if (cut > (w.halo ? Math.max(14, ww * 0.45) : Math.min(7, ww * 0.6))) out.push({ kind: 'crossed', text: w.s, by, part: w.part, why: `a line (${by}) runs through "${w.s.slice(0, 60)}"` });
  }
  return out;
}
