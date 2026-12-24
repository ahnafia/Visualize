import type { Mark } from '../core/marks.ts';
export const ease = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const L = (a: number, b: number, k: number) => a + (b - a) * k;
function resample(p: number[], n: number): number[] {
  const m = p.length / 2; if (m === n) return p; if (m < 2) return Array.from({ length: n * 2 }, (_, i) => p[i & 1]); const d = [0]; for (let i = 1; i < m; i++) d.push(d[i - 1] + Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1])); const T = d[m - 1] || 1; const o: number[] = []; let j = 0; for (let i = 0; i < n; i++) { const t = (i / (n - 1)) * T; while (j < m - 2 && d[j + 1] < t) j++; const f = (t - d[j]) / (d[j + 1] - d[j] || 1); o.push(L(p[2 * j], p[2 * j + 2], f), L(p[2 * j + 1], p[2 * j + 3], f)); } return o;
}
const arr = (a: number[], b: number[], k: number) => { const o = new Array(b.length); for (let i = 0; i < b.length; i++) o[i] = a[i] + (b[i] - a[i]) * k; return o; };
/** One mark between two states. `mix` carries the previous colours so the painter can cross-fade them. */
export type Shown = Mark & { mix?: { stroke?: string; fill?: string; color?: string; k: number }; grow?: number };
export function between(a: Mark, b: Mark, k: number): Shown | null {
  if (a.t !== b.t) return null; const o: any = { ...b }; const A = a as any, B = b as any;
  for (const f of ['x', 'y', 'r', 'w', 'w_', 'h', 'size', 'sx', 'sy', 'fo', 'head']) if (typeof B[f] === 'number') o[f] = typeof A[f] === 'number' ? L(A[f], B[f], k) : B[f];
  o.o = L(A.o ?? 1, B.o ?? 1, k); if (B.fill && !A.fill) o.fo = (B.fo ?? 1) * k; else if (A.fill && !B.fill) { o.fill = A.fill; o.fo = (A.fo ?? 1) * (1 - k); }
  if (b.t === 'text' && A.s !== B.s) return null; if (b.t === 'glyph' && A.d !== B.d) return null;
  if (b.t === 'path' || b.t === 'mesh') { let p = A.p as number[], q = B.p as number[]; if (p.length !== q.length) { if (b.t === 'mesh' || p.some(Number.isNaN) || q.some(Number.isNaN)) return null; const n = Math.max(p.length, q.length) / 2; p = resample(p, n); q = resample(q, n); } o.p = arr(p, q, k); if (b.t === 'mesh') { o.q = arr(A.q, B.q, k); o.v = arr(A.v, B.v, k); } }
  if (b.t === 'grid') { if (A.v.length !== B.v.length) return null; o.v = arr(A.v, B.v, k); }
  if (A.stroke !== B.stroke || A.fill !== B.fill || A.color !== B.color) o.mix = { stroke: A.stroke, fill: A.fill, color: A.color, k };
  return o;
}
/**
 * The state of a drawing part-way through a change. Marks present on both sides move; new ones are drawn in, in order, as a hand would;
 * removed ones fade. `intro` spreads the drawing-in out over the whole transition for objects that did not exist before.
 */
export function blend(from: Map<string, Mark>, to: Mark[], k: number, intro: boolean): Shown[] {
  if (k >= 1) return to; const e = ease(k), out: Shown[] = []; const seen = new Set<string>(); const n = to.length || 1; let i = 0;
  for (const b of to) {
    i++; seen.add(b.k); const a = from.get(b.k); const m = a && between(a, b, e); if (m) { out.push(m); continue; }
    const s = intro ? (i / n) * 0.62 : 0.25; const g = Math.max(0, Math.min(1, (k - s) / (intro ? 0.38 : 0.6))); if (a) out.push({ ...a, o: (a.o ?? 1) * (1 - Math.min(1, k * 2)) }); if (g > 0) out.push({ ...b, o: (b.o ?? 1) * Math.min(1, g * 1.8), grow: ease(g) });
  }
  if (from.size > seen.size || !seen.size) for (const [key, a] of from) if (!seen.has(key)) { const f = 1 - Math.min(1, k * 2.2); if (f > 0) out.push({ ...a, o: (a.o ?? 1) * f }); }
  return out;
}
