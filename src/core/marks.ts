/**
 * Marks: the only thing the renderer understands.
 * Every object, in every subject, compiles to a flat list of keyed marks. When an object changes, the renderer
 * matches old and new marks by key and interpolates, so continuity is a property of the system and not of each drawing.
 */
import W from './glyph-widths.json' with { type: 'json' };
import { typeset, type TexBox } from './tex.ts';
export type Color = 'ink' | 'dim' | 'faint' | 'bg' | 'panel' | 'yellow' | 'blue' | 'coral' | 'green' | 'violet' | 'teal';
export const HUES: Color[] = ['blue', 'yellow', 'coral', 'green', 'violet', 'teal'];
export const hue = (i: number): Color => HUES[((i % HUES.length) + HUES.length) % HUES.length];
interface Base {
  k: string; /** fade 0..1 */ o?: number; /** paint order */ z?: number; /** part of the object that can be pointed at */ part?: string;
  /** visible only while one board unit covers between lod[0] and lod[1] screen pixels: semantic zoom */ lod?: [number, number];
  /** clip rectangle: x, y, w, h */ clip?: [number, number, number, number];
}
export type Mark = Base & (
  | { t: 'path'; p: number[]; close?: boolean; fill?: Color; fo?: number; stroke?: Color; w?: number; dash?: number[]; smooth?: boolean; head?: number; tail?: number }
  | { t: 'circle'; x: number; y: number; r: number; fill?: Color; fo?: number; stroke?: Color; w?: number; shade?: boolean }
  | { t: 'rect'; x: number; y: number; w_: number; h: number; r?: number; fill?: Color; fo?: number; stroke?: Color; w?: number; dash?: number[] }
  | { t: 'text'; x: number; y: number; s: string; size: number; color?: Color; align?: 'l' | 'c' | 'r'; weight?: number; halo?: boolean; /** an axis number: drawn larger when the board is small, so that it can still be read */ tick?: boolean }
  | { t: 'glyph'; x: number; y: number; sx: number; sy: number; d: string; color?: Color }
  /** projected surface: (nx+1)*(ny+1) vertices as x,y pairs; q = depth per vertex; v = 0..1 tint per vertex */
  | { t: 'mesh'; nx: number; ny: number; p: number[]; q: number[]; v: number[]; a: Color; b: Color; fo?: number }
  | { t: 'grid'; x: number; y: number; w_: number; h: number; cols: number; v: number[]; /** v in -1..1 */ a: Color; b: Color });
/** Something a hand can take hold of. */
export type Handle = { kind: 'slider'; prop: string; x0: number; x1: number; y: number; min: number; max: number; step?: number } | { kind: 'point'; id?: string; prop: string; x: number; y: number; ax: number; bx: number; ay: number; by: number } | { kind: 'scrub'; x0: number; x1: number; y: number } | { kind: 'orbit' } | { kind: 'tap'; x: number; y: number; w: number; h: number; props: any };
export interface Drawing { w: number; h: number; marks: Mark[]; /** seconds of playable time */ dur?: number; loop?: boolean; /** screen-reader and lecture-notes text */ alt?: string; /** parts that can be named aloud, with their centre */ parts?: Record<string, { x: number; y: number; r: number; say?: string[] }>; handles?: Handle[] }

export function textW(t: string, size: number, weight = 450): number { let w = 0; for (const c of t) w += (W as Record<string, number>)[c] ?? 0.62; return w * size * (1 + Math.max(0, weight - 400) * 0.00016); }
export function wrap(t: string, size: number, max: number, weight = 450): string[] {
  const out: string[] = []; let l = '';
  for (const w of t.split(/\s+/)) { const n = l ? l + ' ' + w : w; if (l && textW(n, size, weight) > max) { out.push(l); l = w; } else l = n; }
  if (l) out.push(l); return out.length ? out : [''];
}
type O = Partial<Base>;
const SUP: Record<string, string> = Object.fromEntries([...'0123456789+-=()abcdefghijklmnoprstuvwxyzTABDEGHIJKLMNOPRUVW'].map((c, i) => [c, [...'⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻᵀᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵁⱽᵂ'][i]])), SUB: Record<string, string> = Object.fromEntries([...'0123456789+-=()aehijklmnoprstuvx'].map((c, i) => [c, [...'₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ'][i]]));
const SIGN: Record<string, string> = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', theta: 'θ', lambda: 'λ', mu: 'μ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', varphi: 'φ', psi: 'ψ', omega: 'ω', Delta: 'Δ', Sigma: 'Σ', Omega: 'Ω', Phi: 'Φ', infty: '∞', to: '→', rightarrow: '→', mapsto: '↦', le: '≤', leq: '≤', ge: '≥', geq: '≥', neq: '≠', sim: '∼', cdot: '·', times: '×', circ: '∘', in: '∈', subset: '⊂', ker: 'ker ', partial: '∂', nabla: '∇' };
/** Labels are plain letters, but formulas creep into them: "f^{-1}(U)" becomes f⁻¹(U). What has no such letter is left as it was. */
export const plain = (t: string): string => { if (typeof t !== 'string' || !/[\\^_$⁻⁺]/.test(t)) return t; const lift = (x: string, M: Record<string, string>, all: string) => { const o = [...x.replace(/−/g, '-')].map(c => M[c]); return o.every(Boolean) ? o.join('') : all; }; return t.replace(/\$([^$]*[\\^_][^$]*)\$/g, '$1').replace(/\\([A-Za-z]+) ?/g, (a, n) => SIGN[n] ?? a).replace(/\^\{([^{}]+)\}/g, (a, x) => lift(x, SUP, a)).replace(/\^(-?\d+|[nT](?![A-Za-z]))/g, (a, x) => lift(x, SUP, a)).replace(/([⁻⁺])(\d+)/g, (a, s, d) => s + lift(d, SUP, d)).replace(/_\{([^{}]+)\}/g, (a, x) => lift(x, SUB, a)).replace(/(?<![A-Za-z\d])([A-Za-z])_(\d+)(?![\w])/g, (a, l, d) => l + lift(d, SUB, d)); };
export const M = {
  path: (k: string, p: number[], o: O & Record<string, any> = {}): Mark => ({ t: 'path', k, p, stroke: 'ink', w: 2, ...o } as Mark),
  fill: (k: string, p: number[], fill: Color, fo = 0.2, o: O & Record<string, any> = {}): Mark => ({ t: 'path', k, p, close: true, fill, fo, ...o } as Mark),
  line: (k: string, x1: number, y1: number, x2: number, y2: number, stroke: Color = 'ink', w = 2, o: O & Record<string, any> = {}): Mark => ({ t: 'path', k, p: [x1, y1, x2, y2], stroke, w, ...o } as Mark),
  arrow: (k: string, x1: number, y1: number, x2: number, y2: number, stroke: Color = 'ink', w = 2.5, o: O & Record<string, any> = {}): Mark => ({ t: 'path', k, p: [x1, y1, x2, y2], stroke, w, head: Math.min(12, 6 + w * 2, Math.hypot(x2 - x1, y2 - y1) * 0.5), ...o } as Mark),
  circle: (k: string, x: number, y: number, r: number, o: O & Record<string, any> = {}): Mark => ({ t: 'circle', k, x, y, r, ...o } as Mark),
  rect: (k: string, x: number, y: number, w: number, h: number, o: O & Record<string, any> = {}): Mark => { const { sw, ...r } = o; return { t: 'rect', k, x, y, w_: w, h, r: 6, ...r, w: sw ?? 1.6 } as Mark; },
  text: (k: string, x: number, y: number, s: string, size = 16, color: Color = 'ink', align: 'l' | 'c' | 'r' = 'l', o: O & Record<string, any> = {}): Mark => ({ t: 'text', k, x, y, s: plain(s), size, color, align, ...o } as Mark),
  para: (k: string, x: number, y: number, s: string, size: number, max: number, color: Color = 'ink', align: 'l' | 'c' | 'r' = 'l', o: O & Record<string, any> = {}): Mark[] => wrap(s, size, max, o.weight as number).map((l, i) => M.text(`${k}.${i}`, x, y + i * size * 1.3, l, size, color, align, o)),
};
/** Typeset maths at (x, baseline y). */
export function maths(k: string, src: string, x: number, y: number, size: number, color: Color = 'ink', align: 'l' | 'c' | 'r' = 'l', o: O = {}): { marks: Mark[]; box: TexBox; w: number; h: number; up: number; down: number } {
  const b = typeset(src); const w = b.w * size; const x0 = align === 'l' ? x : align === 'c' ? x - w / 2 : x - w;
  const marks: Mark[] = b.error ? [M.text(k + '/raw', x0, y, plain(src.replace(/\\(?:text|mathrm|operatorname|textcolor\{\w+\}|class\{\w+\})\s*\{([^{}]*)\}/g, '$1').replace(/\\[ ,;!]/g, ' ').replace(/\\([$%#&])/g, '$1')), size * 0.8, color, 'l', o)] : b.glyphs.map(g => {
    const base = { ...o, k: `${k}/${g.id}`, part: g.part ?? o.part };
    const c = (g.color as Color) ?? color, X = x0 + g.x * size, Y = y + g.y * size;
    return g.d ? { ...base, t: 'glyph', x: X, y: Y, sx: g.sx * size, sy: g.sy * size, d: g.d, color: c } as Mark
      : { ...base, t: 'rect', x: X, y: g.sy < 0 ? Y + g.rect![1] * g.sy * size : Y, w_: g.rect![0] * Math.abs(g.sx) * size, h: g.rect![1] * Math.abs(g.sy) * size, r: 0, fill: c, fo: 1 } as Mark;
  });
  return { marks, box: b, w, h: (b.up + b.down) * size, up: b.up * size, down: b.down * size };
}
export function shift(marks: Mark[], dx: number, dy: number, prefix = ''): Mark[] {
  return marks.map(m => { const n: any = { ...m, k: prefix + m.k }; if (n.clip) n.clip = [n.clip[0] + dx, n.clip[1] + dy, n.clip[2], n.clip[3]]; if (n.t === 'path' || n.t === 'mesh') n.p = n.p.map((v: number, i: number) => v + (i & 1 ? dy : dx)); else { n.x += dx; n.y += dy; } return n; });
}
export function bounds(marks: Mark[]): [number, number, number, number] {
  let a = 1e9, b = 1e9, c = -1e9, d = -1e9; const e = (x: number, y: number) => { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; };
  for (const m of marks) {
    if (m.lod && m.lod[0] > 1.5) continue;
    if (m.clip) { e(m.clip[0], m.clip[1]); e(m.clip[0] + m.clip[2], m.clip[1] + m.clip[3]); continue; }
    if (m.t === 'path' || m.t === 'mesh') { for (let i = 0; i < m.p.length; i += 2) if (m.p[i] === m.p[i]) e(m.p[i], m.p[i + 1]); }
    else if (m.t === 'circle') { e(m.x - m.r, m.y - m.r); e(m.x + m.r, m.y + m.r); }
    else if (m.t === 'text') { const w = textW(m.s, m.size, m.weight), x = m.align === 'c' ? m.x - w / 2 : m.align === 'r' ? m.x - w : m.x; e(x, m.y - m.size * 0.8); e(x + w, m.y + m.size * 0.25); }
    else if (m.t === 'glyph') { e(m.x, m.y - Math.abs(m.sy) * 700); e(m.x + Math.abs(m.sx) * 500, m.y); }
    else { e(m.x, m.y); e(m.x + m.w_, m.y + m.h); }
  }
  return a > c ? [0, 0, 0, 0] : [a, b, c, d];
}
/** Moves a drawing so its marks start at (0,0) and reports its true size: nothing can ever stick out of its own box. */
export function fit(marks: Mark[], pad = 8, extra: Partial<Drawing> = {}): Drawing {
  const [a, b, c, d] = bounds(marks), dx = pad - a, dy = pad - b;
  const parts = extra.parts && Object.fromEntries(Object.entries(extra.parts).map(([k, p]) => [k, { ...p, x: p.x + dx, y: p.y + dy }]));
  const handles = extra.handles?.map(h => { const n: any = { ...h }; for (const k of ['x', 'x0', 'x1', 'bx']) if (k in n) n[k] += dx; for (const k of ['y', 'by']) if (k in n) n[k] += dy; return n; });
  return { ...extra, handles, parts, marks: shift(marks, dx, dy), w: c - a + pad * 2, h: d - b + pad * 2 };
}

export interface Tag { k: string; x: number; y: number; s: string; size?: number; color?: Color; math?: boolean; r?: number; part?: string; z?: number; dir?: [number, number] }
/** Puts labels beside their anchors without covering each other or the given obstacles. */
export function spread(tags: Tag[], avoid: [number, number, number, number][] = [], keep?: [number, number, number, number]): Mark[] {
  const used = [...avoid]; const out: Mark[] = [];
  for (const g of tags) {
    const size = g.size ?? 15; const m = g.math ? maths(g.k, g.s, 0, 0, size, g.color ?? 'ink') : undefined;
    const rows = m ? [g.s] : g.s.split('\n'); const w = m ? m.w : Math.max(...rows.map(s => textW(s, size))), up = m ? m.up : size * 0.75, dn = m ? m.down : size * (0.22 + 1.2 * (rows.length - 1)), r = (g.r ?? 6) + 5;
    const d = g.dir ?? [1, -1]; const L = Math.hypot(...d) || 1; let best: any, cost = 1e9;
    for (const [i, a] of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9, 2.6, -2.6, Math.PI].entries()) for (const far of [1, 1.9, 3.4, 5.5]) {
      const ux = (d[0] * Math.cos(a) - d[1] * Math.sin(a)) / L, uy = (d[0] * Math.sin(a) + d[1] * Math.cos(a)) / L;
      const cx = g.x + ux * (r * far + w / 2 * Math.abs(ux)), cy = g.y + uy * (r * far + (up + dn) / 2 * Math.abs(uy)); const b: [number, number, number, number] = [cx - w / 2, cy - (up + dn) / 2, w, up + dn];
      let c = i * 3 + (far - 1) * 9; for (const u of used) { const ox = Math.min(b[0] + b[2], u[0] + u[2]) - Math.max(b[0], u[0]), oy = Math.min(b[1] + b[3], u[1] + u[3]) - Math.max(b[1], u[1]); if (ox > -3 && oy > -2) c += 60 + Math.max(0, ox) * Math.max(0, oy); }
      if (keep && (b[0] < keep[0] || b[1] < keep[1] || b[0] + b[2] > keep[0] + keep[2] || b[1] + b[3] > keep[1] + keep[3])) c += 45;
      if (c < cost) { cost = c; best = b; } if (c === 0) break;
    }
    used.push(best); const y = best[1] + up;
    if (m) out.push(...shift(m.marks, best[0], y).map(q => ({ ...q, z: g.z ?? 9, part: q.part ?? g.part }))); else rows.forEach((s, i) => out.push(M.text(i ? `${g.k}.${i}` : g.k, rows.length > 1 ? best[0] + w / 2 : best[0], y + i * size * 1.2, s, size, g.color ?? 'ink', rows.length > 1 ? 'c' : 'l', { z: g.z ?? 9, halo: true, part: g.part })));
  }
  return out;
}
export const seg = (x1: number, y1: number, x2: number, y2: number): [number, number, number, number][] => { const n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 14)); return Array.from({ length: n + 1 }, (_, i) => [x1 + ((x2 - x1) * i) / n - 3, y1 + ((y2 - y1) * i) / n - 3, 6, 6]); };
export function niceStep(span: number, n = 8): number { const r = span / n, p = 10 ** Math.floor(Math.log10(r)), m = r / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }
