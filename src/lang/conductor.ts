/**
 * Decides, for everything that is said, which path handles it and in what order results may land.
 *
 *   draft       the same interpreter on words still being spoken: drawn at once, revised or withdrawn as the sentence goes on
 *   immediate   deterministic interpreter, a few milliseconds, same turn of the event loop
 *   semantic    planner model, streamed; each operation is validated and shown as soon as its line is complete
 *   background  guesses about what comes next, prepared off the board and used only if they come true
 */
import type { Board } from '../core/board.ts';
import type { Entry, Op } from '../core/ir.ts';
import { interpret, coverage, partial as missed, leftover, wakes, hushes, HOUSE, type Control, type Reading } from './grammar.ts';
import './subjects.ts';
import { normalize } from './normalize.ts';
import { ask, GUESS, Lines, SYSTEM, type Heard, type Model, type Usage } from './planner.ts';

export interface Segment { id: string; text: string; at: number; by: string; /** how it was handled, for the private view */ path?: 'instant' | 'model' | 'predicted' | 'held' | 'none'; ms?: number }
export type Event =
  | { t: 'heard'; seg: Segment } | { t: 'partial'; text: string } | { t: 'control'; c: Control } | { t: 'notice'; text: string; severity: 'info' | 'check' | 'error'; ids?: string[]; /** the reply to a spoken command that was not carried out */ answer?: boolean }
  | { t: 'status'; thinking: boolean; frozen: boolean; held?: string; queue: number } | { t: 'timing'; seg: string; path: string; first?: number; total: number } | { t: 'usage'; total: Usage };
export interface Options { model?: Model; predict?: boolean; emit?: (e: Event) => void; now?: () => number; /** draw unfinished sentences as they are spoken (default on) */ draft?: boolean; /** ask the planner before the pause is certain (default on) */ early?: boolean }
interface Guess { if: string[]; unless: string[]; ops: Op[]; rev: number }
/** A drawing made from a sentence that is not finished. `base` is the board as it was before, so the longer sentence is read afresh each time. */
interface Draft { base: Board; rev: number; ops: string; rules: string[]; text: string; /** can be taken back with one undo */ solid: boolean }
/** A planner call started on a sentence that has probably ended. Used if the final words turn out to be the same, dropped otherwise. */
interface Early { key: string; rev: number; ctl: AbortController; text: string; to?: (d: string) => void; end: Promise<{ usage?: Usage; stopped?: string }> }
interface Job { ctl: AbortController; heard: { seg: Segment; h: Heard }[]; base: number; first?: number; group: string; /** what the planner told the speaker */ why?: string }

const NEW = /^(?:(?:scratch|strike|forget) that(?! (?:\w+ )?(?:bit|part|piece|point|remark|note|item|entry|box|line|word|name|date|year|number|label|arrow|event|step|about|one|row|column|curve)\b)|forget it|no,? (?:not that|wait)|never ?mind|stop|cancel(?: that)?|undo)\b/;
/** A question, or a condition whose question may still be coming: drawing it early could give the answer away. */
const WAIT = /^(?:if|when|whenever)\b|\b(?:do you (?:all )?think|would you|guess|predict|who can|can (?:anyone|someone)|does anyone)\b/;
const TAKEN_BACK = /\b(?:scratch that|strike that|never ?mind|forget (?:it|that)|cancel that)\W*$/;
/** The speaker goes on to the answer. */
const LETS = /^(?:(?:all right|so|and) )?(?:see|find out|look|check|try it|the answer)\b/;
const CLOSE = /\b(?:zoom|closer|close up|inside|magnif|enlarge|go(?:ing)? in)/i;
/** Words with which a speaker sends the class's eyes somewhere. Without them the camera is the board's own business. */
const LOOK = /\b(?:look|zoom|focus|closer|close up|notice|watch|back to|go(?:ing)? (?:in|to|back)|return|over (?:here|there)|right here|inside|magnif|enlarge|remember|recall|earlier|see how|pay attention|this part|that part)\b/i;
const words = (p: any): string[] => { const o: string[] = []; const go = (v: any, k = '') => { if (typeof v === 'string') { if (/^(?:text|label|detail|title|tex|name|)$/.test(k)) o.push(v); } else if (Array.isArray(v)) v.forEach(x => go(x, typeof x === 'string' ? '' : k)); else if (v && typeof v === 'object') for (const [q, x] of Object.entries(v)) go(x, q); }; go(p); return o; };
const POINT = /\b(?:highlight|mark|circle|underline|emphasi[sz]e|point|ring|notice|look|focus|see|remember|important|key|watch|this one|that one)\b/i;
/** Types whose numbers are written by hand and not computed from each other. */
const HAND = new Set(['figure', 'diagram', 'table', 'text', 'equation', 'timeline', 'value']);
/** The words and formulas in an object's properties, without its coordinates. */
const texts = (p: any): string[] => { const o: string[] = []; const go = (v: any, k = '') => { if (typeof v === 'string') { if (/\d/.test(v) && !/^(?:x|y|x2|y2|r|rx|ry|w|h|id|from|to|points|repeat|expr)$/.test(k)) o.push(v); } else if (Array.isArray(v)) v.forEach(x => go(x, k)); else if (v && typeof v === 'object') for (const [q, x] of Object.entries(v)) q === 'value' && typeof x === 'number' ? o.push(String(x)) : go(x, q); }; go(p); return o; };
const COMMAND = /^(?:move|slide|shift|show|zoom|mark|make|put|remove|delete|add|change|swap|rename|highlight|circle|draw|go|bring|take|turn|rub|erase|colou?r|label|undo|redo)\b/;
const GONE = /\b(?:delete|remove|erase|rub|get rid|take|drop|scrap|cross|clear|wipe|without|no longer|not)\b/i;
const CATCH = /^(?:draw|add|show|put up) what (?:i|we) (?:just )?(?:said|told you|talked about)(?: (?:while|when|during).*)?$|^catch up$/;
export class Conductor {
  readonly transcript: Segment[] = []; frozen = false; readonly usage: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0 };
  private job?: Job; private queue: { seg: Segment; h: Heard }[] = []; private held?: { ops: Op[]; controls: Control[]; text: string }; private guesses: Guess[] = []; private guessing?: AbortController; private lastGuess = -1e9; private seq = 0; private memo?: { rev: number; text: string; r: Reading }; private closed = false; private draft?: Draft; private hint = ''; private early?: Early; private lastEarly = -1e9; private quiet?: ReturnType<typeof setTimeout>;
  readonly stats = { promoted: 0, discarded: 0, stale: 0, rejected: 0, aborted: 0, modelErrors: 0, drafts: 0, revised: 0, early: 0, earlyUsed: 0 };
  constructor(readonly board: Board, readonly o: Options = {}) { }
  private emit(e: Event) { this.o.emit?.(e); } private now() { return this.o.now?.() ?? performance.now(); }
  get busy() { return !!this.job || this.queue.length > 0; }
  status() { this.emit({ t: 'status', thinking: this.busy, frozen: this.frozen, held: this.held?.text, queue: this.queue.length }); }

  /**
   * An unfinished phrase. What is already certain is drawn now and redrawn as the sentence goes on. `settled` means the speaker has paused for a moment:
   * the words are complete so far, though the sentence may continue. Recognisers that cannot say so are given a moment without new words instead.
   */
  partial(text: string, settled = false) {
    this.emit({ t: 'partial', text }); clearTimeout(this.quiet); if (this.frozen || this.closed) return; const w = text.trim().split(/\s+/); if (w.length < (settled ? 2 : 3)) return;
    this.sketch(text, settled); if (!settled) { this.quiet = setTimeout(() => { if (!this.closed && !this.frozen) this.sketch(text, true); }, 450); (this.quiet as any).unref?.(); }
  }
  private sketch(text: string, settled: boolean) {
    if (this.o.draft === false || this.job || this.queue.length || this.held) return; const n = normalize(text).core; if (WAIT.test(n) || TAKEN_BACK.test(n)) return;
    const d = this.draft; const r = this.read(text, d?.base); const name = r.rules.join(); const steady = settled || name === this.hint; this.hint = name;
    const clear = r.rules.length > 0 && !r.rest.length && !r.ask && !r.controls.length && !r.ambiguous && r.ops.length > 0 && (r.reflex || r.coverage >= 0.8) && !(this.o.model && missed(r, text, this.board)) && !r.ops.some(o => o.op === 'notice' || o.op === 'ask' || !settled && (o.op === 'delete' || o.op === 'topic' || o.op === 'collapse' || o.op === 'restore'));
    if (!clear) { if (settled && !d && !(r.rules.length && r.coverage >= 0.8)) this.start(text, n); return; } if (!steady) return; const ops = JSON.stringify(r.ops); if (d?.ops === ops) return;
    const base = d?.base ?? this.board.fork(); if (base.fork().transact(r.ops, { by: 'instructor' }, true).entry?.notices.some(x => x.severity === 'check')) return; // a doubt about half a sentence is not worth raising
    if (d && !this.withdraw(d)) return; const e = this.board.transact(r.ops, { by: 'instructor', said: text.trim(), group: `d${this.board.rev + 1}` }).entry; if (!e) { this.draft = undefined; return; } this.stats[d ? 'revised' : 'drafts']++;
    this.draft = { base, rev: e.rev, ops, rules: r.rules, text: n, solid: e.changes.some(c => c[0] !== 'view') };
  }
  /** Takes a draft off the board. False if something else has happened since, in which case it stays. */
  private withdraw(d: Draft): boolean { if (this.board.rev !== d.rev) return false; if (d.solid) this.board.undo(); return true; }
  private read(text: string, on: Board = this.board): Reading { const k = normalize(text).text.replace(/[.?!]+$/, '') + (/\?\s*$/.test(text) ? '?' : ''); if (this.memo && this.memo.rev === on.rev && this.memo.text === k) return this.memo.r; const r = interpret(on, text); this.memo = { rev: on.rev, text: k, r }; return r; }

  /** A finished phrase, spoken or typed. */
  say(text: string, by = 'instructor', joined = false): Segment {
    const t0 = this.now(); const seg: Segment = { id: `s${++this.seq}`, text: text.trim(), at: Date.now(), by }; if (!seg.text) return seg; this.transcript.push(seg); const done = (path: Segment['path'], first?: number) => { seg.path = path; seg.ms = +(this.now() - t0).toFixed(1); this.emit({ t: 'heard', seg }); if (path !== 'model') this.dropEarly(), this.emit({ t: 'timing', seg: seg.id, path: path!, first, total: seg.ms }); this.status(); return seg; };
    clearTimeout(this.quiet); this.hint = ''; const d = this.draft; this.draft = undefined; if (d) { const q = this.read(text, d.base); const n = normalize(text).core; if (!q.ask && !TAKEN_BACK.test(n)) { if (JSON.stringify(q.ops) === d.ops && !q.controls.length && !(this.o.model && missed(q, text, this.board))) return this.keep(q, seg, done, t0); if (!(q.rules.length && q.coverage >= (this.o.model ? 0.8 : 0.45)) && n.startsWith(d.text)) return this.keep({ ...q, rules: d.rules, rest: [n.slice(d.text.length)] }, seg, done, t0); } this.withdraw(d); if (TAKEN_BACK.test(n) && !q.ask) return done('instant'); }
    const r = this.read(text); if (this.frozen && r.controls[0]?.do !== 'resume' && wakes(text)) { this.frozen = false; this.emit({ t: 'control', c: { do: 'resume' } }); const rest = text.split(/[,.;]\s+(?:and |so )?/).filter(x => !wakes(x) && x.split(' ').length > 2); if (rest.length) { this.transcript.pop(); return this.say(rest.join('. '), by); } return done('instant'); } if (hushes(text) && !this.frozen && !r.controls.length) { r.ops = []; r.rest = []; r.ask = undefined; r.reflex = true; r.controls = [{ do: 'freeze' }]; } const c0 = r.controls[0]?.do; /* taking back, moving the view and the like still work while drawing is paused */ /* while drawing is paused, taking back means the remark that was just made, not a drawing from before */ if (this.frozen && c0 === 'undo' && this.unsaid.length) { this.unsaid.splice(-(r.controls[0].n ?? 1)); this.emit({ t: 'notice', severity: 'info', text: 'What you just said will not be drawn. The board has not changed.' }); return done('instant'); } if (this.frozen && c0 !== 'resume' && !(r.reflex && !r.ask && (r.controls.length || r.ops.length) && r.ops.every(o => /^(?:focus|highlight|unhighlight|collapse)$/.test(o.op)))) { if (!HOUSE.test(normalize(text).core)) this.unsaid.push(text); return done('none'); } if (c0 === 'resume') { this.frozen = false; this.caughtUp(); } if (CATCH.test(normalize(text).core) && this.unsaid.length && this.o.model) { this.enqueue(seg, { text: `(Said while drawing was paused; draw what belongs on the board.) ${this.unsaid.join(' ')}` }); this.unsaid = []; return done('model'); } if (c0 === 'freeze') { this.frozen = true; this.cancel(); }
    // "Is that lamp flickering? Never mind." is about the lamp. It takes back the last thing on the board only when that is what was said last.
    if (c0 === 'undo' && !this.job && !this.queue.length) { const q = normalize(text).text.replace(/[.!?\s]+$/, ''), m = /^(.*?)[\s,.!?;]*\b(?:never ?mind(?: that)?|forget (?:it|that))$/.exec(q); if (m) { const said = m[1].split(/\s+/).filter(w => w.length > 2).length, prev = this.transcript.at(-2), last = this.board.log.at(-1); if (said > 1 || prev && last?.group !== prev.id && last?.said !== prev.text) return done('none'); } }
    const n = normalize(text).core; if (NEW.test(n) && (this.job || this.queue.length)) { const had = this.job; this.cancel(); if (had?.first !== undefined && !r.controls.length) this.board.undo(by); if (had && had.first === undefined && c0 === 'undo' || !n.replace(NEW, '').replace(/^[\s,.]+/, '')) { if (had?.first !== undefined && c0 === 'undo') this.control(r.controls, by); return done('instant'); } }
    if (this.board.view.asking && LETS.test(n) && !r.ask && c0 !== 'reveal') this.commit([{ op: 'answered' }], seg, by);
    if (r.ask) { this.held = r.ops.length || r.controls.length ? { ops: r.ops, controls: r.controls, text: r.ask } : { ops: [], controls: [], text: r.ask }; this.commit([{ op: 'ask', text: r.ask }], seg, by); return done('held'); }
    if (c0 === 'reveal') { const h = this.held; this.held = undefined; if (h && (h.ops.length || h.controls.length || !this.o.model)) { this.commit([{ op: 'answered' }, ...h.ops], { ...seg, text: h.text }, by); this.control(h.controls, by); return done('instant'); } if (this.board.view.asking) { const q = this.board.view.asking; this.commit([{ op: 'answered' }], seg, by); if (this.o.model) { this.enqueue(seg, { text: `(The class has had time to think. Now draw the answer to: "${q}")` }); return done('model'); } } else this.control([{ do: 'play' }], by); return done('instant'); }
    const need = this.o.model ? 0.8 : 0.45; const sure = r.reflex || r.rules.length > 0 && r.coverage >= need && !(this.o.model ? missed(r, text, this.board) : r.ops.some(o => o.op === 'create') && leftover(r, text, this.board).length > 2);
    // A long pause in the middle: "Make it" … "four meters". Neither half means anything, both together do.
    const half = sure || joined ? undefined : this.transcript.at(-2); if (half?.path === 'none' && seg.at - half.at < 6000 && half.text.split(' ').length < 9) { const whole = `${half.text.replace(/[.,?!\s]+$/, '')} ${seg.text}`; const q = interpret(this.board, whole); if ((q.reflex || q.rules.length && q.coverage >= 0.8) && !q.rest.length && !q.ask) { half.path = 'instant'; this.transcript.pop(); return this.say(whole, by, true); } }
    /* what was asked for before the subject changed is still drawn, and under its own heading: the new heading waits its turn */ if (sure && this.o.model && (this.job || this.queue.length) && r.ops.some(o => o.op === 'topic')) { this.enqueue(seg, { text: seg.text }); return done('model'); }
    if (sure) {
      /* changing a number does not answer the question that is open */ if (this.held && r.ops.some(o => o.op === 'create' || o.op === 'topic') && !r.reflex) { this.held = undefined; r.ops.unshift({ op: 'answered' }); } if (r.ops.length && this.queue.length + (this.job ? 1 : 0) && r.reflex && r.ops.some(o => o.op === 'delete' && !this.board.hostOf(this.board.node(o.id)!))) this.cancel();
      const res = r.ops.length ? this.commit(r.ops, seg, by) : undefined; this.control(r.controls, by); for (const x of r.notes) this.emit({ t: 'notice', text: x, severity: 'info' }); if (r.ambiguous) this.emit({ t: 'notice', text: `More than one object fits "${seg.text}". The most recent was used.`, severity: 'info' }); for (const q of res?.rejected ?? []) this.emit({ t: 'notice', text: q.why, severity: 'info' });
      if (r.rest.length && this.o.model) { this.enqueue(seg, { text: seg.text, done: r.rules.join(', ') }); return done('instant', seg.ms); } if (this.o.model && !r.reflex) this.predict(); return done('instant', this.now() - t0);
    }
    const g = this.match(n); if (g) { const res = this.board.fork().transact(g.ops, { by: 'planner', base: g.rev }, true); if (!res.rejected.length) { this.commit(g.ops, seg, 'planner', g.rev); this.stats.promoted++; this.guesses = this.guesses.filter(x => x !== g); this.predict(); return done('predicted', this.now() - t0); } this.stats.discarded++; }
    if (this.o.model) { this.enqueue(seg, { text: seg.text }); return done('model'); }
    if (r.notes.length) for (const x of r.notes) this.emit({ t: 'notice', text: x, severity: 'info' }); else if (/^(?:show|draw|plot|graph|add|make|set|change|give|build|create|put|remove|compare|highlight|zoom|move|run|find|solve|visuali[sz]e)\b/.test(n)) this.emit({ t: 'notice', text: `Not understood: "${seg.text}". Free-form requests need a planner key (Luminal or Anthropic).`, severity: 'info' }); return done('none');
  }
  /** The finished sentence says what was already drawn from its beginning. */
  private keep(r: Reading, seg: Segment, done: (p: Segment['path'], first?: number) => Segment, t0: number): Segment { for (const x of r.notes) this.emit({ t: 'notice', text: x, severity: 'info' }); if (r.rest.some(x => x.trim()) && this.o.model) this.enqueue(seg, { text: seg.text, done: r.rules.join(', ') }); else if (this.o.model && !r.reflex) this.predict(); return done('instant', this.now() - t0); }
  private commit(ops: Op[], seg: Segment, by: string, base?: number, group = seg.id): { entry?: Entry; rejected: { op: Op; why: string }[] } { const open = this.board.view.asking; const r = this.board.transact(ops, { by, said: seg.text, group, ...(base !== undefined ? { base } : {}) }); if (open && this.board.view.asking !== open && !ops.some(o => o.op === 'answered')) this.emit({ t: 'notice', severity: 'info', text: `Left open: "${open}"` }); for (const n of r.entry?.notices ?? []) this.emit({ t: 'notice', text: n.text, severity: n.severity, ...(n.id ? { ids: [n.id] } : {}) }); return r; }
  /** What was said while drawing was paused. */ private unsaid: string[] = [];
  private caughtUp() { if (this.unsaid.length) this.emit({ t: 'notice', severity: 'info', text: `Not drawn while paused: "${this.unsaid.join(' ').slice(0, 160)}"${this.o.model ? ' Say "draw what I said" to add it.' : ''}` }); }
  private control(cs: Control[], by: string) { for (const c of cs) { if (c.do === 'undo') for (let i = 0; i < Math.min(c.n ?? 1, 50); i++) this.board.undo(by); else if (c.do === 'redo') this.board.redo(by); else this.emit({ t: 'control', c }); } }

  // ---- semantic path
  /** Asks the planner about a sentence that seems to have ended, so that its answer is under way when the pause confirms it. */
  private start(text: string, key: string) {
    if (!this.o.model || this.o.early === false || this.early?.key === key || key.split(' ').length < 4 || this.match(key) || this.now() - this.lastEarly < 1200) return; this.dropEarly(); this.lastEarly = this.now(); this.guessing?.abort(); this.stats.early++;
    const e: Early = { key, rev: this.board.rev, ctl: new AbortController(), text: '', end: undefined as any }; e.end = this.o.model.stream({ system: this.system(), prompt: ask(this.board, this.transcript.slice(-8).map(s => s.text), [{ text: text.trim() }]), tier: 'plan', signal: e.ctl.signal, onText: d => { e.to ? e.to(d) : (e.text += d); } }); e.end.catch(() => { }); this.early = e;
  }
  private dropEarly() { this.early?.ctl.abort(); this.early = undefined; }
  cancel() { this.dropEarly(); clearTimeout(this.quiet); this.draft = undefined; this.queue = []; if (this.job) { this.job.ctl.abort(); this.stats.aborted++; this.job = undefined; } this.held = undefined; this.guessing?.abort(); this.status(); }
  setFrozen(v: boolean) { const was = this.frozen; this.frozen = v; if (was && !v) this.caughtUp(); if (v) this.cancel(); this.status(); }
  close() { this.closed = true; this.cancel(); }
  private enqueue(seg: Segment, h: Heard) { this.queue.push({ seg, h }); if (this.queue.length > 12) this.queue.splice(0, this.queue.length - 12); this.guessing?.abort(); if (!this.job) queueMicrotask(() => this.pump()); }
  private async pump() {
    if (this.job || !this.queue.length || !this.o.model || this.closed) return; const heard = this.queue.splice(0); const job: Job = { ctl: new AbortController(), heard, base: this.board.rev, group: heard.at(-1)!.seg.id }; this.job = job; this.status(); const t0 = this.now(); const last = heard.at(-1)!.seg;
    try {
      const e = this.early; this.early = undefined; const use = e && heard.length === 1 && !heard[0].h.done && e.rev === this.board.rev && e.key === normalize(heard[0].h.text).core ? e : undefined; if (use) this.stats.earlyUsed++; else e?.ctl.abort();
      const upto = this.transcript.indexOf(heard[0].seg); let bad = await this.plan(job, ask(this.board, this.transcript.slice(Math.max(0, upto - 8), upto).map(s => s.text), heard.map(x => x.h)), last, t0, use);
      if (bad.length && !job.ctl.signal.aborted && this.job === job) { bad = await this.plan(job, `Board:\n${digestOf(this.board, heard)}\n\nSome of your lines were not accepted:\n${bad.slice(0, 6).map(b => `${b.line}\n  reason: ${b.why}`).join('\n')}\n\nWrite corrected lines for those only, or {"op":"none"} to drop them.`, last, t0); for (const b of bad) this.emit({ t: 'notice', severity: 'info', text: `A drawing step was dropped: ${b.why}` }); }
      const old = this.outdated(job, heard); if (old && !this.queue.length && !job.ctl.signal.aborted && this.job === job) await this.plan(job, `Board:\n${digestOf(this.board, heard)}\n\nYou have just carried that out. ${old} Numbers written as plain text (not live formulas, not computed by a type) do not follow by themselves. Go through the drawings of this topic: does any number, result, name or arrow still shown follow from the old facts? Write the updates that make them agree with the new facts (in a "what if" copy, only the copy). Leave history, sources and deliberate before/after comparisons as they are. If everything agrees, write {"op":"none"}.`, last, t0);
      /* asked for something that was not done: the speaker should hear why, not find it later */ if (job.first === undefined && job.why && COMMAND.test(normalize(heard.at(-1)!.h.text).core)) this.emit({ t: 'notice', severity: 'info', text: job.why, answer: true });
      this.emit({ t: 'timing', seg: last.id, path: 'model', first: job.first, total: this.now() - t0 });
    } catch (e: any) { if (!job.ctl.signal.aborted) { this.stats.modelErrors++; this.emit({ t: 'notice', severity: 'error', text: `The planner could not answer: ${e.message ?? e}` }); this.fallback(heard); } }
    if (this.job === job) this.job = undefined; this.status(); if (this.queue.length) this.pump(); else this.predict();
  }
  /** Whether this job replaced a number while other hand-written numbers are on the same drawings: those may now be wrong. */
  private outdated(job: Job, heard: Job['heard']): string | undefined {
    const mine = this.board.log.filter(e => e.rev > job.base && e.kind === 'tx' && e.group === job.group && e.by === 'planner'); const N = /(?<![\w.])\d+(?:\.\d+)?/g; const nums = (v: unknown) => new Set(JSON.stringify(v ?? {}).match(N) ?? []); const seen: string[] = []; const touched = new Set<string>();
    for (const e of mine) for (const [k, was, is] of e.changes as any[]) if (k[0] === 'n' && is && !is.gone && HAND.has(is.type)) { const from = was?.props ?? (is.variantOf && this.board.node(is.variantOf)?.props); if (!from) continue; const a = nums(texts(from)), b = nums(texts(is.props)); const gone = [...a].filter(x => !b.has(x)), came = [...b].filter(x => !a.has(x)); if (gone.length && came.length) { seen.push(`${is.id}: ${gone.slice(0, 4).join(', ')} became ${came.slice(0, 4).join(', ')}`); touched.add(is.topic); } }
    const names = (v: unknown) => new Set((JSON.stringify(words(v)).toLowerCase().match(/\p{L}{4,}/gu) ?? [])); for (const e of mine) for (const [k, was, is] of e.changes as any[]) if (k[0] === 'n' && was && is && !is.gone && !is.variantOf && HAND.has(is.type)) { const a = names(was.props), b = names(is.props); const gone = [...a].filter(w => !b.has(w)), came = [...b].filter(w => !a.has(w)); if (!gone.length || !came.length || gone.length > 6) continue; const topic = this.board.topics().find(t => t.id === is.topic); const rest = `${topic?.title ?? ''} ${this.board.nodes().filter(n => n.topic === is.topic && n.id !== is.id && HAND.has(n.type)).map(n => JSON.stringify(words(n.props))).join(' ')}`.toLowerCase(); const left = gone.filter(w => rest.includes(w)); if (left.length) return `In ${is.id}, ${left.slice(0, 4).join(', ')} gave way to ${came.slice(0, 4).join(', ')}, but ${left.length > 1 ? 'those words' : 'that word'} still stand${left.length > 1 ? '' : 's'} elsewhere under the heading "${topic?.title ?? ''}". If that is now untrue, put it right (the heading with "rename").`; }
    if (!seen.length || !/\d|\b(?:two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|thirty|forty|fifty|sixty|hundred|double|half|twice)\b/i.test(heard.map(h => h.h.text).join(' '))) return; const left = this.board.nodes().filter(n => touched.has(n.topic) && HAND.has(n.type)).reduce((s, n) => s + nums(texts(n.props)).size, 0); return left > 1 ? `Numbers changed (${seen.slice(0, 4).join('; ')}).` : undefined;
  }
  /** The model is unreachable: draw whatever the interpreter made of the sentence, even if it was not certain. */
  private fallback(heard: Job['heard']) { for (const { seg, h } of heard) { if (h.done) continue; const r = interpret(this.board, seg.text); if (r.rules.length && r.coverage >= 0.45 && !r.ask) { this.commit(r.ops, seg, seg.by); this.control(r.controls, seg.by); } } }
  /** A list sent again as a whole, with things missing that nobody asked to take away. */
  private lost = new Set<string>();
  private losing(op: Op, heard: string): string | undefined {
    if (op.op !== 'update' || !op.props) return; const n = this.board.node(op.id); if (!n) return; const [list, patch] = n.type === 'figure' ? ['items', 'set_items / remove_items'] : n.type === 'diagram' ? ['nodes', 'set_nodes / set_edges'] : n.type === 'table' ? ['rows', 'the full rows'] : n.type === 'chart' ? ['bars', 'set_bars / remove'] : []; const next = list && op.props[list], was = list && n.props[list]; if (!Array.isArray(next) || !Array.isArray(was) || /\b(?:redraw|start over|start again|from scratch|only|just|replace|simpl\w+)\b/i.test(heard) || GONE.test(heard)) return;
    const say = (x: any): string => (Array.isArray(x) ? String(x[0] ?? '') : String(x.text ?? x.label ?? '')).trim().toLowerCase(); const has = new Set(next.map(say)); const ids = new Set(next.map((x: any) => x?.id).filter(Boolean)); const gone = [...new Set(was.filter((x: any) => say(x) && !has.has(say(x)) && !(x.id && ids.has(x.id))).map(say))]; const key = `${op.id}:${heard.slice(0, 80)}`; if (gone.length < 2 || this.lost.has(key)) return; this.lost.add(key); if (this.lost.size > 200) this.lost.clear();
    return `this would take away ${gone.slice(0, 8).map(g => `"${g.slice(0, 30)}"`).join(', ')}, which nobody asked for. Keep them: send only what changes, with ${patch}`;
  }
  /** A ring round something says "look here". It is drawn when the speaker names the thing or points at it, never as the planner's own hint: a question may be coming. */
  private pointed(op: Op & { op: 'highlight' }, heard: string): boolean { if (this.board.view.asking) return false; if (POINT.test(heard)) return true; const n = this.board.node(op.id); if (!n) return true; const d = this.board.drawing(op.id); const on = `${op.part ?? n.label ?? n.props.title ?? n.type} ${op.part ? (d.marks as any[]).filter(m => m.part === op.part && m.t === 'text').map(m => m.s).join(' ') : ''}`.toLowerCase().match(/[a-z]{4,}/g) ?? []; const h = heard.toLowerCase(); return on.some(w => h.includes(w.slice(0, 5))); }
  private async plan(job: Job, prompt: string, seg: Segment, t0: number, early?: Early): Promise<{ line: string; why: string }[]> {
    const lines = new Lines(); const heard = job.heard.map(x => x.seg.text).join(' '); const bad: { line: string; why: string }[] = []; const run = (ops: Op[]) => { for (const op of ops) { if (job.ctl.signal.aborted || this.job !== job) return; if (op.op === 'focus') { if (!LOOK.test(heard)) continue; if (op.part && !CLOSE.test(heard)) delete op.part; } if (op.op === 'highlight' && !this.pointed(op, heard)) continue; /* clearing the answer away for a question hides it, it does not lose it */ if (op.op === 'delete' && this.board.view.asking && !GONE.test(heard) && this.board.node(op.id)) { this.commit([{ op: 'ask', text: this.board.view.asking, hide: [op.id] }], seg, 'planner', undefined, job.group); continue; } if ((op as any).op === 'control') { const c = (op as any).do; /* "bring the pump back" asks for the pump, not for the board of a minute ago with everything else that has changed since */ if (c === 'undo' && /\b(?:bring|put|add|get|want|need|give|have)\b.*?\b(?!(?:it|that|this|them|us|me|everything)\b)[\w-]+ back\b/i.test(heard) && !/\bundo\b/i.test(heard)) { bad.push({ line: JSON.stringify(op), why: 'an undo would also take back other changes. Put back only what was named, with an update or restore' }); continue; } if (['undo', 'redo', 'freeze', 'fit'].includes(c)) { this.control([{ do: c }], seg.by); if (c === 'freeze') this.setFrozen(true); } continue; } const loss = this.losing(op, heard); if (loss) { bad.push({ line: JSON.stringify(op).slice(0, 900), why: loss }); continue; } const r = this.commit([op], seg, 'planner', job.base, job.group); if (r.rejected.length) { const why = r.rejected[0].why; if (/^stale/.test(why)) { this.stats.stale++; continue; } this.stats.rejected++; bad.push({ line: JSON.stringify(op).slice(0, 600), why }); } else if (op.op === 'notice') job.why ??= op.text; else if (job.first === undefined) job.first = this.now() - t0; if (op.op === 'ask') this.held ??= { ops: [], controls: [], text: op.text }; } };
    let r: { usage?: Usage; stopped?: string }; if (early) { job.ctl.signal.addEventListener('abort', () => early.ctl.abort(), { once: true }); early.to = d => run(lines.push(d)); run(lines.push(early.text)); r = await early.end; } else r = await this.o.model!.stream({ system: this.system(), prompt, tier: 'plan', signal: job.ctl.signal, onText: d => run(lines.push(d)) }); run(lines.end()); for (const b of lines.bad) bad.push({ line: b, why: 'not a valid operation line' }); if (r.usage) this.spend(r.usage); if (r.stopped === 'refusal') throw new Error('the model declined this request'); return bad;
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
