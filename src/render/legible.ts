/**
 * Text that stays readable when a drawing is shown small. A label takes the free room around it, up to the size it needs on this screen, and never
 * more than that: it stays inside its box, inside the drawing, off other words and off the lines. So a phone can show a drawing whole.
 */
import { across, holders, type Box } from '../core/inspect.ts';
import { textW, type Drawing, type Mark } from '../core/marks.ts';

type Text = Extract<Mark, { t: 'text' }>;
export interface Grown { f: number; /** middle of the paragraph: its lines spread from here */ y: number }
const keyOf = (k: string) => k.replace(/\.\d+$/, '');
const boxAt = (l: Text[], f: number, cy: number): Box => { let b: Box = [Infinity, Infinity, -Infinity, -Infinity]; for (const m of l) { const z = m.size * f, w = textW(m.s, z, m.weight), x = m.align === 'c' ? m.x - w / 2 : m.align === 'r' ? m.x - w : m.x, y = cy + (m.y - cy) * f; b = [Math.min(b[0], x), Math.min(b[1], y - z * 0.76), Math.max(b[2], x + w), Math.max(b[3], y + z * 0.2)]; } return b; };
const meet = (a: Box, b: Box, g: number) => a[0] < b[2] + g && b[0] < a[2] + g && a[1] < b[3] + g && b[1] < a[3] + g;
const MEMO = new WeakMap<Mark[], Map<string, Map<string, Grown>>>();
/** How much each paragraph may grow at `s` screen pixels per unit to come as near as it can to `min` pixels. */
export function grow(d: Pick<Drawing, 'w' | 'h' | 'marks'>, s: number, min: number): Map<string, Grown> {
  const step = Math.round(Math.log2(s) * 6), key = `${step}/${min}`; let by = MEMO.get(d.marks); if (!by) MEMO.set(d.marks, (by = new Map())); const hit = by.get(key); if (hit) return hit; const at = 2 ** (step / 6); const out = new Map<string, Grown>(); by.set(key, out);
  const seen = d.marks.filter(m => !m.lod && (m.o ?? 1) > 0.3); const T = new Map<string, Text[]>(); for (const m of seen) if (m.t === 'text' && m.s.trim() && !m.tick) T.set(keyOf(m.k), [...(T.get(keyOf(m.k)) ?? []), m]); if (![...T.values()].some(l => l[0].size * at < min)) return out;
  const words = [...T].map(([k, l]) => { const ys = l.map(m => m.y - m.size * 0.3), y = (Math.min(...ys) + Math.max(...ys)) / 2; return { k, l, y, b: boxAt(l, 1, y) }; }); const H = holders({ ...d, marks: seen }); const lines = seen.filter(m => m.t === 'path' && m.stroke && m.p.length < 400); const dots = seen.flatMap(m => (m.t === 'circle' && m.r <= 14 ? [[m.x - m.r, m.y - m.r, m.x + m.r, m.y + m.r] as Box] : []));
  /* the smallest first: they need it most */ for (const w of [...words].sort((a, b) => a.l[0].size - b.l[0].size)) {
    const want = Math.min(4, min / (w.l[0].size * at)); if (want <= 1.02) continue; const cx = (w.b[0] + w.b[2]) / 2, cy = (w.b[1] + w.b[3]) / 2; const own = H.filter(h => cx > h.b[0] && cx < h.b[2] && cy > h.b[1] && cy < h.b[3]).sort((a, b) => (a.b[2] - a.b[0]) * (a.b[3] - a.b[1]) - (b.b[2] - b.b[0]) * (b.b[3] - b.b[1]))[0]; const core = (b: Box): Box => [b[0] + 1, b[1] + (b[3] - b[1]) * 0.15, b[2] - 1, b[3] - (b[3] - b[1]) * 0.12]; const was = across(core(w.b), lines).cut;
    const fits = (f: number) => { const b = boxAt(w.l, f, w.y); if (b[0] < Math.min(0, w.b[0]) - 1 || b[1] < Math.min(0, w.b[1]) - 1 || b[2] > Math.max(d.w, w.b[2]) + 1 || b[3] > Math.max(d.h, w.b[3]) + 1) return false; if (own && !own.round && (b[0] < Math.min(own.b[0] + 3, w.b[0]) || b[2] > Math.max(own.b[2] - 3, w.b[2]) || b[1] < Math.min(own.b[1] + 2, w.b[1]) || b[3] > Math.max(own.b[3] - 2, w.b[3]))) return false; if (own?.round) { const r = (own.b[2] - own.b[0]) / 2, ox = (own.b[0] + own.b[2]) / 2, oy = (own.b[1] + own.b[3]) / 2; if ([[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].some(([x, y]) => Math.hypot(x - ox, y - oy) > r * 1.08)) return false; }
      if (!own && H.some(h => meet(b, h.b, -1) && !meet(w.b, h.b, -1))) return false; if (dots.some(q => meet(b, q, -1) && !meet(w.b, q, -1))) return false; if (words.some(o => o !== w && meet(b, o.b, 2) && !meet(w.b, o.b, 2))) return false; return across(core(b), lines).cut <= was + 1; };
    let f = want; while (f > 1.02 && !fits(f)) f = 1 + (f - 1) * 0.8 - 0.01; if (f <= 1.02) continue; w.b = boxAt(w.l, f, w.y); out.set(w.k, { f, y: w.y });
  }
  return out;
}
/** The same marks with their words at the size they were given. `k` goes from one set of sizes to another while the view moves. */
export function sized<T extends Mark>(marks: T[], to: Map<string, Grown>, from: Map<string, Grown> = to, k = 1): T[] { if (!to.size && !from.size) return marks; return marks.map(m => { if (m.t !== 'text') return m; const n = keyOf(m.k), a = from.get(n), b = to.get(n); if (!a && !b) return m; const f = (a?.f ?? 1) + ((b?.f ?? 1) - (a?.f ?? 1)) * k, y = (b ?? a)!.y; return { ...m, size: m.size * f, y: y + (m.y - y) * f }; }); }
/** Sizes of all text in screen pixels, small to large. */
export function sizes(d: Drawing, s: number, min: number): number[] { const g = grow(d, s, min); return d.marks.flatMap(m => (m.t === 'text' && !m.lod && m.s.trim() ? [(m.tick ? m.size * Math.min(1.7, Math.max(1, 10.5 / (m.size * s))) : m.size * (g.get(keyOf(m.k))?.f ?? 1)) * s] : [])).sort((a, b) => a - b); }
