/**
 * Decides, for everything that is said, which path handles it and in what order results may land.
 *
 *   immediate   deterministic interpreter, a few milliseconds, same turn of the event loop
 *   semantic    planner model, streamed; each operation is validated and shown as soon as its line is complete
 *   background  guesses about what comes next, prepared off the board and used only if they come true
 */
import type { Board } from '../core/board.ts';
import type { Entry, Op } from '../core/ir.ts';
import { interpret, coverage, type Control, type Reading } from './grammar.ts';
import './subjects.ts';
import { normalize } from './normalize.ts';
import { ask, GUESS, Lines, SYSTEM, type Heard, type Model, type Usage } from './planner.ts';

export interface Segment { id: string; text: string; at: number; by: string; /** how it was handled, for the private view */ path?: 'instant' | 'model' | 'predicted' | 'held' | 'none'; ms?: number }
export type Event =
  | { t: 'heard'; seg: Segment } | { t: 'partial'; text: string } | { t: 'control'; c: Control } | { t: 'notice'; text: string; severity: 'info' | 'check' | 'error'; ids?: string[] }
  | { t: 'status'; thinking: boolean; frozen: boolean; held?: string; queue: number } | { t: 'timing'; seg: string; path: string; first?: number; total: number } | { t: 'usage'; total: Usage };
export interface Options { model?: Model; predict?: boolean; emit?: (e: Event) => void; now?: () => number; /** silence after which finished clauses are planned together */ settle?: number }
interface Guess { if: string[]; unless: string[]; ops: Op[]; rev: number }
interface Job { ctl: AbortController; heard: { seg: Segment; h: Heard }[]; base: number; first?: number; group: string }

const NEW = /^(?:scratch that|strike that|forget (?:that|it)|no,? (?:not that|wait)|never ?mind|stop|cancel(?: that)?|undo)\b/;
export class Conductor {
  readonly transcript: Segment[] = []; frozen = false; readonly usage: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0 };
  private job?: Job; private queue: { seg: Segment; h: Heard }[] = []; private held?: { ops: Op[]; controls: Control[]; text: string }; private guesses: Guess[] = []; private guessing?: AbortController; private lastGuess = -1e9; private seq = 0; private memo?: { rev: number; text: string; r: Reading }; private closed = false;
  readonly stats = { promoted: 0, discarded: 0, stale: 0, rejected: 0, aborted: 0, modelErrors: 0 };
  constructor(readonly board: Board, readonly o: Options = {}) { }
  private emit(e: Event) { this.o.emit?.(e); } private now() { return this.o.now?.() ?? performance.now(); }
  get busy() { return !!this.job || this.queue.length > 0; }
  status() { this.emit({ t: 'status', thinking: this.busy, frozen: this.frozen, held: this.held?.text, queue: this.queue.length }); }

  /** An unfinished phrase. Nothing is drawn, but the work is done now so that the final words only have to be compared. */
  partial(text: string) { this.emit({ t: 'partial', text }); const w = text.trim().split(/\s+/); if (w.length < 3 || this.frozen) return; this.read(text); }
  private read(text: string): Reading { const k = normalize(text).text.replace(/[.?!]+$/, '') + (/\?\s*$/.test(text) ? '?' : ''); if (this.memo && this.memo.rev === this.board.rev && this.memo.text === k) return this.memo.r; const r = interpret(this.board, text); this.memo = { rev: this.board.rev, text: k, r }; return r; }

  /** A finished phrase, spoken or typed. */
  say(text: string, by = 'instructor'): Segment {
    const t0 = this.now(); const seg: Segment = { id: `s${++this.seq}`, text: text.trim(), at: Date.now(), by }; if (!seg.text) return seg; this.transcript.push(seg); const done = (path: Segment['path'], first?: number) => { seg.path = path; seg.ms = +(this.now() - t0).toFixed(1); this.emit({ t: 'heard', seg }); if (path !== 'model') this.emit({ t: 'timing', seg: seg.id, path: path!, first, total: seg.ms }); this.status(); return seg; };
    const r = this.read(text); const c0 = r.controls[0]?.do; if (this.frozen && c0 !== 'resume') return done('none'); if (c0 === 'resume') this.frozen = false; if (c0 === 'freeze') { this.frozen = true; this.cancel(); }
    const n = normalize(text).core; if (NEW.test(n) && (this.job || this.queue.length)) { const had = this.job; this.cancel(); if (had?.first !== undefined && !r.controls.length) this.board.undo(by); if (had && had.first === undefined && c0 === 'undo' || !n.replace(NEW, '').replace(/^[\s,.]+/, '')) { if (had?.first !== undefined && c0 === 'undo') this.control(r.controls, by); return done('instant'); } }
    if (r.ask) { this.held = r.ops.length || r.controls.length ? { ops: r.ops, controls: r.controls, text: r.ask } : { ops: [], controls: [], text: r.ask }; this.commit([{ op: 'ask', text: r.ask }], seg, by); return done('held'); }
    if (c0 === 'reveal') { const h = this.held; this.held = undefined; if (h) { this.commit([{ op: 'answered' }, ...h.ops], { ...seg, text: h.text }, by); this.control(h.controls, by); return done('instant'); } if (this.board.view.asking) this.commit([{ op: 'answered' }], seg, by); else this.control([{ do: 'play' }], by); return done('instant'); }
    const need = this.o.model ? 0.8 : 0.45; const sure = r.reflex || r.rules.length > 0 && r.coverage >= need;
    if (sure) {
      if (this.held && r.ops.length && !r.reflex) { this.held = undefined; r.ops.unshift({ op: 'answered' }); } if (r.ops.length && this.queue.length + (this.job ? 1 : 0) && r.reflex) this.cancel();
      const res = r.ops.length ? this.commit(r.ops, seg, by) : undefined; this.control(r.controls, by); for (const x of r.notes) this.emit({ t: 'notice', text: x, severity: 'info' }); if (r.ambiguous) this.emit({ t: 'notice', text: `More than one object fits "${seg.text}". The most recent was used.`, severity: 'info' }); for (const q of res?.rejected ?? []) this.emit({ t: 'notice', text: q.why, severity: 'info' });
      if (r.rest.length && this.o.model) { this.enqueue(seg, { text: seg.text, done: r.rules.join(', ') }); return done('instant', seg.ms); } if (this.o.model && !r.reflex) this.predict(); return done('instant', this.now() - t0);
    }
    const g = this.match(n); if (g) { const res = this.board.fork().transact(g.ops, { by: 'planner', base: g.rev }, true); if (!res.rejected.length) { this.commit(g.ops, seg, 'planner', g.rev); this.stats.promoted++; this.guesses = this.guesses.filter(x => x !== g); this.predict(); return done('predicted', this.now() - t0); } this.stats.discarded++; }
    if (this.o.model) { this.enqueue(seg, { text: seg.text }); return done('model'); }
    if (r.notes.length) for (const x of r.notes) this.emit({ t: 'notice', text: x, severity: 'info' }); else if (/^(?:show|draw|plot|graph|add|make|set|change|give|build|create|put|remove|compare|highlight|zoom|move|run|find|solve|visuali[sz]e)\b/.test(n)) this.emit({ t: 'notice', text: `Not understood: "${seg.text}". Free-form requests need an Anthropic API key.`, severity: 'info' }); return done('none');
  }
  private commit(ops: Op[], seg: Segment, by: string, base?: number, group = seg.id): { entry?: Entry; rejected: { op: Op; why: string }[] } { const r = this.board.transact(ops, { by, said: seg.text, group, ...(base !== undefined ? { base } : {}) }); for (const n of r.entry?.notices ?? []) this.emit({ t: 'notice', text: n.text, severity: n.severity, ...(n.id ? { ids: [n.id] } : {}) }); return r; }
  private control(cs: Control[], by: string) { for (const c of cs) { if (c.do === 'undo') for (let i = 0; i < Math.min(c.n ?? 1, 50); i++) this.board.undo(by); else if (c.do === 'redo') this.board.redo(by); else this.emit({ t: 'control', c }); } }

  // ---- semantic path
  cancel() { this.queue = []; if (this.job) { this.job.ctl.abort(); this.stats.aborted++; this.job = undefined; } this.held = undefined; this.guessing?.abort(); this.status(); }
  setFrozen(v: boolean) { this.frozen = v; if (v) this.cancel(); this.status(); }
  close() { this.closed = true; this.cancel(); }
  private enqueue(seg: Segment, h: Heard) { this.queue.push({ seg, h }); if (this.queue.length > 12) this.queue.splice(0, this.queue.length - 12); this.guessing?.abort(); if (!this.job) queueMicrotask(() => this.pump()); }
  private async pump() {
    if (this.job || !this.queue.length || !this.o.model || this.closed) return; const heard = this.queue.splice(0); const job: Job = { ctl: new AbortController(), heard, base: this.board.rev, group: heard.at(-1)!.seg.id }; this.job = job; this.status(); const t0 = this.now(); const last = heard.at(-1)!.seg;
    try {
      const upto = this.transcript.indexOf(heard[0].seg); let bad = await this.plan(job, ask(this.board, this.transcript.slice(Math.max(0, upto - 8), upto).map(s => s.text), heard.map(x => x.h)), last, t0);
      if (bad.length && !job.ctl.signal.aborted && this.job === job) { bad = await this.plan(job, `Board:\n${digestOf(this.board, heard)}\n\nSome of your lines were not accepted:\n${bad.slice(0, 6).map(b => `${b.line}\n  reason: ${b.why}`).join('\n')}\n\nWrite corrected lines for those only, or {"op":"none"} to drop them.`, last, t0); for (const b of bad) this.emit({ t: 'notice', severity: 'info', text: `A drawing step was dropped: ${b.why}` }); }
      this.emit({ t: 'timing', seg: last.id, path: 'model', first: job.first, total: this.now() - t0 });
    } catch (e: any) { if (!job.ctl.signal.aborted) { this.stats.modelErrors++; this.emit({ t: 'notice', severity: 'error', text: `The planner could not answer: ${e.message ?? e}` }); this.fallback(heard); } }
    if (this.job === job) this.job = undefined; this.status(); if (this.queue.length) this.pump(); else this.predict();
  }
  /** The model is unreachable: draw whatever the interpreter made of the sentence, even if it was not certain. */
  private fallback(heard: Job['heard']) { for (const { seg, h } of heard) { if (h.done) continue; const r = interpret(this.board, seg.text); if (r.rules.length && r.coverage >= 0.45 && !r.ask) { this.commit(r.ops, seg, seg.by); this.control(r.controls, seg.by); } } }
  private async plan(job: Job, prompt: string, seg: Segment, t0: number): Promise<{ line: string; why: string }[]> {
    const lines = new Lines(); const bad: { line: string; why: string }[] = []; const run = (ops: Op[]) => { for (const op of ops) { if (job.ctl.signal.aborted || this.job !== job) return; const r = this.commit([op], seg, 'planner', job.base, job.group); if (r.rejected.length) { const why = r.rejected[0].why; if (/^stale/.test(why)) { this.stats.stale++; continue; } this.stats.rejected++; bad.push({ line: JSON.stringify(op).slice(0, 600), why }); } else if (job.first === undefined) job.first = this.now() - t0; if (op.op === 'ask') this.held ??= { ops: [], controls: [], text: op.text }; } };
    const r = await this.o.model!.stream({ system: this.system(), prompt, tier: 'plan', signal: job.ctl.signal, onText: d => run(lines.push(d)) }); run(lines.end()); for (const b of lines.bad) bad.push({ line: b, why: 'not a valid operation line' }); if (r.usage) this.spend(r.usage); if (r.stopped === 'refusal') throw new Error('the model declined this request'); return bad;
  }
  private sys?: string; private system() { return (this.sys ??= SYSTEM()); }
  private spend(u: Usage) { for (const k of ['input', 'output', 'cacheRead', 'cacheWrite', 'usd'] as const) this.usage[k] += u[k]; this.emit({ t: 'usage', total: { ...this.usage } }); }

  // ---- background path
  private match(n: string): Guess | undefined { const w = new Set(n.split(/[^a-z0-9.-]+/)); return this.guesses.find(g => g.if.every(x => w.has(x.toLowerCase()) || n.includes(x.toLowerCase()) && x.length > 3) && !g.unless.some(x => w.has(x.toLowerCase()))); }
  private async predict() {
    if (!this.o.model || this.o.predict === false || this.closed || this.job || this.now() - this.lastGuess < 9000) return; this.lastGuess = this.now(); const ctl = (this.guessing = new AbortController()); const rev = this.board.rev; const lines = { buf: '' }; this.stats.discarded += this.guesses.length; this.guesses = []; const shadow = this.board.fork();
    const take = (l: string) => { try { const o = JSON.parse(l); if (!Array.isArray(o.if) || !Array.isArray(o.ops) || o.if.length < 2) return; if (o.ops.some((q: any) => q.op === 'none' || !q.op) || shadow.fork().transact(o.ops, { by: 'planner' }, true).rejected.length) return; this.guesses.push({ if: o.if.map(String), unless: (o.unless ?? []).map(String), ops: o.ops, rev }); } catch { /* an unusable guess costs nothing */ } };
    try { const r = await this.o.model.stream({ system: this.system(), prompt: `${GUESS}\n\n${ask(this.board, this.transcript.slice(-6).map(s => s.text), []).replace(/The instructor just said[\s\S]*$/, '')}\nGuesses:`, tier: 'quick', signal: ctl.signal, onText: d => { lines.buf += d; let i; while ((i = lines.buf.indexOf('\n')) >= 0) { take(lines.buf.slice(0, i)); lines.buf = lines.buf.slice(i + 1); } } }); take(lines.buf); if (r.usage) this.spend(r.usage); } catch { /* background work is allowed to fail quietly */ }
  }
  /** Prepared guesses, exposed for the private view and tests; never drawn on the shared board. */
  get prepared(): readonly Guess[] { return this.guesses; }
}
const digestOf = (b: Board, h: Job['heard']) => ask(b, [], h.map(x => x.h)).replace(/^Board:\n/, '').replace(/\n\nOperations:$/, '');
export { coverage };
