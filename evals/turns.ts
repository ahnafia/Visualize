/**
 * Lectures of several sentences that change their mind. Judged by what the class would see after each sentence:
 * the words on the drawings and where they stand, not which operations were used. AI output varies, so each is run several times.
 */
import { Board, type Entry, type Node } from '../src/core/index.ts';
import { inspect, type Fault } from '../src/core/inspect.ts';
import { textW } from '../src/core/marks.ts';
import { Conductor, type Event } from '../src/lang/conductor.ts';
import type { Model } from '../src/lang/planner.ts';

export type Kind = 'correction' | 'reference' | 'undo' | 'scratch' | 'back' | 'topic' | 'number' | 'pause' | 'question' | 'long' | 'fast';
/** One phrase on the board, wrapped lines joined, with the place of its middle. */
export interface Phrase { s: string; x: number; y: number; w: number; id: string; part?: string; colors: string[] }
/** The board as it stood after one sentence. */
export class View {
  readonly phrases: Phrase[] = []; readonly roots: Node[]; readonly alt: string; readonly text: string;
  constructor(readonly b: Board, /** ms until the board first changed */ readonly first?: number, readonly path?: string) {
    this.roots = b.roots(); const alts: string[] = [];
    for (const n of this.roots) {
      const d = b.drawing(n.id), at = b.box(n.id); alts.push(d.alt ?? ''); const by = new Map<string, any[]>(); const paint = new Map<string, string[]>();
      for (const m of d.marks as any[]) { if (m.part) for (const c of [m.color, m.fill, m.stroke]) if (c) paint.set(m.part, [...(paint.get(m.part) ?? []), c]); if (m.t === 'text' && !m.lod && m.s.trim()) { const k = m.k.replace(/\.\d+$/, ''); by.set(k, [...(by.get(k) ?? []), m]); } }
      for (const l of by.values()) { const X = l.map(m => { const w = textW(m.s, m.size, m.weight); return m.align === 'c' ? m.x : m.align === 'r' ? m.x - w / 2 : m.x + w / 2; }); this.phrases.push({ s: l.map(m => m.s).join(' '), x: X.reduce((a, c) => a + c, 0) / X.length + (at?.x ?? 0), y: l.reduce((a, m) => a + m.y, 0) / l.length + (at?.y ?? 0), w: Math.max(...l.map(m => textW(m.s, m.size, m.weight))), id: n.id, part: l[0].part, colors: [...new Set([l[0].color, ...(l[0].part ? paint.get(l[0].part) ?? [] : [])].filter(Boolean))] }); }
    }
    this.alt = alts.join(' \n ').toLowerCase(); this.text = `${this.phrases.map(p => p.s).join(' \n ')} \n ${alts.join(' \n ')}`.toLowerCase().replace(/[−–]/g, '-');
  }
  has(...w: (string | RegExp)[]) { return w.every(x => (typeof x === 'string' ? new RegExp(`(?<![\\p{L}\\d.])${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'iu') : x).test(this.text)); }
  /** A number standing by itself, so that 4 is not found in 14 or 0.4. */
  num(...v: number[]) { return v.every(n => new RegExp(`(?<![\\d.,])${String(n).replace('.', '\\.')}(?:\\.0+)?(?![\\d]|[.,]\\d)`).test(this.text.replace(/(?<=\d)[, ](?=\d{3}(?!\d))/g, ''))); }
  find(r: RegExp) { return this.phrases.filter(p => r.test(p.s)).sort((a, b) => a.s.length - b.s.length)[0]; }
  /** These words read in this order, left to right or top to bottom. */
  order(...r: RegExp[]) { const p = r.map(x => this.find(x)); if (p.some(x => !x)) return false; const up = (k: 'x' | 'y') => p.every((q, i) => !i || q![k] > p[i - 1]![k] + 4); return up('x') || up('y') || p.every((q, i) => !i || q!.y > p[i - 1]!.y + 20 || Math.abs(q!.y - p[i - 1]!.y) <= 20 && q!.x > p[i - 1]!.x); }
  /** An arrow leads from one to the other. */
  leads(a: RegExp, z: RegExp) { return this.alt.split(/[;\n]/).some(t => { const m = /^(.*?)(?:—([^→]*)→|→)(.*)$/.exec(t) ?? /an arrow from (.+?)() to (.+)/.exec(t) ?? /\d\. (.+?)() to (.+?):/.exec(t); return !!m && a.test(m[1]) && z.test(m[3]); }); }
  color(r: RegExp) { return [...new Set(this.phrases.filter(p => r.test(p.s)).flatMap(p => p.colors))]; }
  count(type: string) { return this.b.nodes().filter(n => n.type === type).length; }
  one(type: string) { const n = this.b.nodes().filter(n => n.type === type).at(-1); return n && this.b.evaluate(n.id)?.p; }
  /** What is marked as "look here", in words. */
  get lit() { return this.b.nodes().flatMap(n => (n.hl ?? []).map(h => { const q = h.part ? this.phrases.filter(p => p.part === h.part && p.id === (this.b.rootOf(n.id)?.id ?? '')).map(p => p.s).join(' ') : ''; return `${h.part ?? ''} ${q} ${h.part ? '' : n.label ?? ''}`; })).join(' ').toLowerCase(); }
  get topic() { return this.b.topics().find(t => t.id === this.b.view.topic)?.title ?? ''; }
  /** What the class sees, without where it stands or what is marked. */
  get state() { return JSON.stringify(this.b.nodes().map(n => [n.id, n.type, n.props, n.label ?? '']).sort()); }
  /** Changed in place: nothing that was there has gone, nothing was drawn beside it. */
  same(was: View) { const a = was.roots.map(n => n.id).sort().join(), z = this.roots.map(n => n.id).sort().join(); return a === z; }
}
export interface Turns { kind: Kind; name: string; say: string[]; /** ms between sentences, without waiting for the board: someone who types or talks fast */ pace?: number; /** every line must hold; the name says what went wrong */ must: Record<string, (v: View, all: View[], b: Board) => boolean> }
export interface Played { views: View[]; events: Event[]; log: Entry[]; faults: (Fault & { id: string })[]; /** revision after each sentence */ marks: number[] }

export async function turns(say: string[], model?: Model, pace?: number): Promise<Played> {
  const b = new Board(), events: Event[] = []; let changed: number | undefined, t0 = 0; b.onEntry(() => { changed ??= performance.now() - t0; });
  const c = new Conductor(b, { model, predict: false, emit: e => events.push(e) }); const views: View[] = [], marks: number[] = [];
  for (const s of say) { changed = undefined; t0 = performance.now(); const seg = c.say(s); if (pace && s !== say.at(-1)) await new Promise(r => setTimeout(r, pace)); else while (c.busy) await new Promise(r => setTimeout(r, 10)); views.push(new View(b.fork(), changed, seg.path)); marks.push(b.rev); }
  c.close(); return { views, events, log: b.log, marks, faults: b.roots().flatMap(n => inspect(b.drawing(n.id)).map(f => ({ ...f, id: `${n.id}[${n.type}]` }))) };
}
export function judge(k: Turns, p: Played): string[] {
  const v = p.views.at(-1)!; const bad = Object.entries(k.must).filter(([, f]) => { try { return !f(v, p.views, v.b); } catch { return true; } }).map(([n]) => n);
  return bad;
}
const q = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]) : null; };
export interface Score { set: string; kind: Kind; name: string; pass: number; runs: number; bad: Record<string, number>; faults: Record<string, number> }
/** Runs every case `runs` times. Each worker has its own planner, as one lecture would. */
export async function runTurns(set: string, cases: Turns[], o: { model?: () => Model | undefined; runs: number; workers: number; keep?: (name: string, run: number, p: Played) => void; tick?: () => void }) {
  const jobs = Array.from({ length: o.runs }, (_, r) => cases.map(k => ({ k, r }))).flat(); const by = new Map<string, Score>(cases.map(k => [k.name, { set, kind: k.kind, name: k.name, pass: 0, runs: 0, bad: {}, faults: {} }]));
  const instant: number[] = [], planned: number[] = []; let drawings = 0, clean = 0, errors = 0;
  await Promise.all(Array.from({ length: o.workers }, async () => { const model = o.model?.(); for (let j; (j = jobs.shift());) { const s = by.get(j.k.name)!; const p = await turns(j.k.say, model, j.k.pace); if (p.events.some(e => e.t === 'notice' && e.severity === 'error' && /planner could not/.test(e.text))) errors++; const bad = judge(j.k, p); s.runs++; if (!bad.length) s.pass++; for (const b of bad) s.bad[b] = (s.bad[b] ?? 0) + 1; for (const f of p.faults) s.faults[`${f.kind}: ${f.why}`] = (s.faults[`${f.kind}: ${f.why}`] ?? 0) + 1; for (const n of p.views.at(-1)!.roots) { drawings++; if (!p.faults.some(f => f.id.startsWith(`${n.id}[`))) clean++; } for (const v of p.views) if (v.first !== undefined) (v.path === 'model' ? planned : instant).push(v.first); o.keep?.(`${set}-${j.k.name}`, j.r, p); o.tick?.(); } (model as any)?.close?.(); }));
  const L = [...by.values()], n = L.reduce((t, s) => t + s.runs, 0), ok = L.reduce((t, s) => t + s.pass, 0); const kinds: Record<string, string> = {}; for (const k of new Set(L.map(s => s.kind))) { const l = L.filter(s => s.kind === k); kinds[k] = `${l.reduce((t, s) => t + s.pass, 0)}/${l.reduce((t, s) => t + s.runs, 0)}`; }
  return { set, rate: +((100 * ok) / n).toFixed(1), passed: ok, played: n, always: L.filter(s => s.pass === s.runs).length, never: L.filter(s => !s.pass).length, cases: L.length, kinds, drawings, clean, errors, first: { instant: { n: instant.length, p50: q(instant, 0.5), p95: q(instant, 0.95) }, planned: { n: planned.length, p50: q(planned, 0.5), p95: q(planned, 0.95) }, all: { p50: q([...instant, ...planned], 0.5), p95: q([...instant, ...planned], 0.95) } }, list: L };
}
