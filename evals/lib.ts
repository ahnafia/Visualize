import { Board, type Node } from '../src/core/index.ts';
import { typeOf } from '../src/core/types.ts';
import { textW } from '../src/core/marks.ts';
import { Conductor, type Event } from '../src/lang/conductor.ts';
import type { Model } from '../src/lang/planner.ts';
export type Dim = 'correctness' | 'semantic' | 'visual' | 'responsiveness' | 'multiturn' | 'generalization' | 'reliability';
export const WEIGHT: Record<Dim, number> = { correctness: 25, semantic: 20, visual: 15, responsiveness: 15, multiturn: 10, generalization: 10, reliability: 5 };
export interface Run { b: Board; events: Event[]; ms: number[]; first: number[]; one(type: string): Node | undefined; out(type: string): any; p(type: string): any; n(type: string): number; words: string; notice(re: RegExp): boolean }
/** [what it tests, what is said, what must be true]. Checks read the board's state and computed values; no model grades anything. */
export type Case = { dim: Dim; name: string; say: string[]; ok: (r: Run) => boolean; needsModel?: boolean };
export async function play(say: string[], model?: Model): Promise<Run> {
  const b = new Board(), events: Event[] = [], ms: number[] = [], first: number[] = []; const c = new Conductor(b, { model, predict: false, emit: e => { events.push(e); if (e.t === 'timing' && e.path === 'model' && e.first !== undefined) first.push(e.first); } }); for (const s of say) { const t = performance.now(); c.say(s); ms.push(performance.now() - t); while (c.busy) await new Promise(r => setTimeout(r, 15)); }
  const one = (t: string) => b.nodes().filter(n => n.type === t).at(-1); const words = b.nodes().map(n => JSON.stringify(n.props) + ' ' + (n.label ?? '') + ' ' + (b.rootOf(n.id)?.id === n.id ? b.drawing(n.id).alt ?? '' : '')).join(' ').toLowerCase();
  return { b, events, ms, first, one, out: t => { const n = one(t); return n && b.evaluate(n.id)!.out; }, p: t => { const n = one(t); return n && b.evaluate(n.id)!.p; }, n: t => b.nodes().filter(x => x.type === t).length, words, notice: re => [...b.notices().map(x => x.text), ...events.flatMap(e => (e.t === 'notice' ? [e.text] : []))].some(t => re.test(t)) };
}
/** Deterministic drawing checks: finite geometry, inside its box, no text on text. Returns problems. */
export function flaws(b: Board): string[] {
  const o: string[] = []; for (const n of b.roots()) { const d = b.drawing(n.id); if (!(d.w > 0 && d.h > 0)) o.push(`${n.id}: empty`); if (!typeOf(n.type)) o.push(`${n.id}: type`); const T = d.marks.filter(m => m.t === 'text' && !m.lod && (m.o ?? 1) > 0.3 && m.s.trim()).map((m: any) => { const w = textW(m.s, m.size, m.weight); const x = m.align === 'c' ? m.x - w / 2 : m.align === 'r' ? m.x - w : m.x; return { s: m.s, x, y: m.y - m.size * 0.72, w, h: m.size * 0.74 }; }); for (const t of T) if (t.x < -3 || t.y < -3 || t.x + t.w > d.w + 3 || t.y + t.h > d.h + 3) o.push(`${n.id}: "${t.s}" leaves the drawing`); for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) { const p = T[i], q = T[j]; const w = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x), h = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y); if (w > 2 && h > 2) o.push(`${n.id}: "${p.s}" on "${q.s}"`); } if (/NaN|null/.test(JSON.stringify(d.marks.filter(m => m.t !== 'path')))) o.push(`${n.id}: not finite`); }
  const B = b.boxes(); for (const p of B) for (const q of B) if (p.id < q.id && p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h) o.push(`${p.id} overlaps ${q.id}`); return o;
}
