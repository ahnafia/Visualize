import { niceStep } from './marks.ts';
import type { Change, Entry, Id, Node, Notice, Op, Relation, Side, Topic, TxMeta, View } from './ir.ts';
import { typeOf, allTypes, type Dep, type DrawCtx, type Kid, type Computed } from './types.ts';
import { checkProps, isFormula, withDefaults } from './schema.ts';
import { CONST, parse, shown } from './expr.ts';
import { place, settle, type Box } from './layout.ts';
import { M, textW, type Drawing } from './marks.ts';

export interface Evaluated { p: any; out: any; ok: boolean; issues: Notice[]; assumptions: string[]; key: number }
const clone = <T>(x: T): T => (x === undefined ? x : structuredClone(x));
const ID = /^[A-Za-z][A-Za-z0-9_]{0,47}$/;
export class OpError extends Error {}

/**
 * The board. `transact` is the only way in: it validates, computes, lays out, and either commits one Entry or changes nothing.
 * `applyEntry` replays an entry on any replica (student screens, crash recovery) without recomputing anything.
 */
/** Results are pure functions of properties and inputs, so they are shared between a board and the forks that try things out. */
const MEMO = new Map<string, { c: Computed; key: number }>(); let SEQ = 1;
export class Board {
  readonly state = new Map<string, any>();
  readonly log: Entry[] = [];
  rev = 0;
  private undone: number[] = []; /** undone and then overtaken by a new change: never undoable again */ private dead = new Set<number>();
  private overtake() { for (const r of this.undone) this.dead.add(r); this.undone = []; }
  private evals = new Map<Id, Evaluated>();
  private draws = new Map<string, Drawing>();
  private kids = new Map<Id, Id[]>(); private kidsDirty = true;
  private listeners = new Set<(e: Entry) => void>();

  // ---- reading
  node(id: Id): Node | undefined { const n = this.state.get('n:' + id); return n && !n.gone ? n : undefined; }
  anyNode(id: Id): Node | undefined { return this.state.get('n:' + id); }
  nodes(): Node[] { const o: Node[] = []; for (const [k, v] of this.state) if (k[0] === 'n' && v && !v.gone) o.push(v); return o; }
  roots(): Node[] { return this.nodes().filter(n => !this.hostOf(n)); }
  relations(): Relation[] { const o: Relation[] = []; for (const [k, v] of this.state) if (k[0] === 'r' && v) o.push(v); return o; }
  topics(): Topic[] { const o: Topic[] = []; for (const [k, v] of this.state) if (k[0] === 't' && v) o.push(v); return o.sort((a, b) => a.at - b.at); }
  get view(): View { return this.state.get('view') ?? { topic: '' }; }
  onEntry(f: (e: Entry) => void) { this.listeners.add(f); return () => this.listeners.delete(f); }
  /** The object whose coordinates this one lives in, if it is really there. */
  hostOf(n: Node): Node | undefined { const d = typeOf(n.type); if (!d?.inside || !n.props.on) return; const h = this.node(n.props.on); return h && d.inside.includes(h.type) ? h : undefined; }
  childrenOf(id: Id): Node[] {
    if (this.kidsDirty) { this.kids.clear(); for (const n of this.nodes()) { const h = this.hostOf(n); if (h) (this.kids.get(h.id) ?? this.kids.set(h.id, []).get(h.id)!).push(n.id); } this.kidsDirty = false; }
    return (this.kids.get(id) ?? []).map(k => this.node(k)!).filter(Boolean);
  }
  rootOf(id: Id): Node | undefined { let n = this.node(id); for (let i = 0; n && i < 8; i++) { const h = this.hostOf(n); if (!h) return n; n = h; } return n; }

  // ---- the reactive graph
  /** Text in any drawing can hold a live value: "{homes*rate/100} homes". Gives the names each pair of braces uses, or nothing when the braces are part of the text (TeX, code, a set). */
  private braces(type: string, key: string, v: string, params?: any): { raw: string; x: ReturnType<typeof parse> }[] {
    if (!v.includes('{') || v.includes('\\') || /^(?:equation|code|value)$/.test(type) || /^(?:tex|symbol|expr|code|src|id|from|to|on|near|of)$/.test(key)) return [];
    return [...v.matchAll(/\{([^{}]+)\}/g)].flatMap(m => { try { const x = parse(m[1]); return x.vars.length && x.vars.every(q => !(params && q in params) && this.state.has('n:' + q) && !this.node(q)?.gone) ? [{ raw: m[0], x }] : []; } catch { return []; } });
  }
  /** Every object id this node's value depends on: explicit references and names inside live formulas. */
  depsOf(n: Node): Id[] {
    const o = new Set<Id>(); const d = typeOf(n.type);
    const scan = (v: any, f?: any, key = '') => {
      if (typeof v === 'string' && !isFormula(v)) for (const b of this.braces(n.type, key, v, n.props.params)) for (const x of b.x.vars) o.add(x);
      if (isFormula(v)) { try { for (const x of parse(v.slice(1)).vars) if (this.state.has('n:' + x)) o.add(x); } catch { /* reported by evaluate */ } }
      else if (f?.k === 'ref' && typeof v === 'string') o.add(v);
      else if (Array.isArray(v)) for (const x of v) scan(x, f?.of, key);
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) scan(x, f?.k === 'map' ? f.of : f?.fields?.[k], k);
      else if (f?.k === 'expr' && typeof v === 'string') { try { for (const x of parse(v).vars) if (this.node(x)?.type === 'value') o.add(x); } catch { /* same */ } }
    };
    for (const [k, v] of Object.entries(n.props)) scan(v, d?.schema[k], k);
    o.delete(n.id); return [...o];
  }
  dependents(id: Id): Id[] {
    const rev = new Map<Id, Id[]>(); for (const n of this.nodes()) for (const d of this.depsOf(n)) (rev.get(d) ?? rev.set(d, []).get(d)!).push(n.id);
    const out = new Set<Id>(); const q = [id]; while (q.length) for (const x of rev.get(q.pop()!) ?? []) if (!out.has(x)) { out.add(x); q.push(x); } return [...out];
  }
  evaluate(id: Id, path: Id[] = []): Evaluated | undefined {
    const hit = this.evals.get(id); if (hit) return hit;
    const n = this.node(id); if (!n) return;
    if (path.includes(id)) throw new OpError(`circular dependency: ${[...path.slice(path.indexOf(id)), id].join(' → ')}`);
    const e = this.evalProps(n, n.props, [...path, id]); this.evals.set(id, e); return e;
  }
  private evalProps(n: Node, props: any, path: Id[]): Evaluated {
    const d = typeOf(n.type)!; const issues: Notice[] = [];
    const get = (id?: Id): Dep | undefined => { if (!id) return; const m = this.node(id); if (!m) return; const e = this.evaluate(id, path)!; return { id, type: m.type, p: e.p, out: e.out }; };
    const run = (x: ReturnType<typeof parse>, v: string) => {
        const sc: any = {};
        for (const name of x.vars) { const dep = get(name); if (!dep) throw new Error(`"${v}" refers to ${name}, which is not on the board`); sc[name] = dep.out?.value !== undefined && !(dep.out && typeof dep.out === 'object' && usesField(v, name)) ? dep.out.value : dep.out; }
        return x.eval(sc);
    };
    const res = (v: any, key = ''): any => {
      if (isFormula(v)) return run(parse(v.slice(1)), v);
      if (typeof v === 'string') { for (const b of this.braces(n.type, key, v, props.params)) { const r = run(b.x, '=' + b.raw.slice(1, -1)); if (typeof r === 'number') v = v.replace(b.raw, shown(r)); }
        /* a formula that cannot be filled in is not something to show a class */ const left = /^(?:diagram|chart|table|timeline)$/.test(n.type) && !v.includes('\\') && /\{(\w+(?:\.\w+)?\s*[-+*\/]\s*[^{}]+)\}/.exec(v); if (left) throw new Error(`"{${left[1]}}" uses a name that is not on the board`); return v; }
      if (Array.isArray(v)) return v.map(x => res(x, key));
      if (v && typeof v === 'object') { const o: any = {}; for (const k of Object.keys(v)) o[k] = res(v[k], k); return o; }
      return v;
    };
    try {
      const p = withDefaults(d.schema, res(props)); const errs: string[] = []; checkProps(d.schema, p, '', errs, false);
      if (errs.length) throw new Error(errs[0]);
      const mk = `${n.type}|${JSON.stringify(p)}|${this.depsOf({ ...n, props }).map(i => this.evaluate(i, path)?.key).join()}`; let m = MEMO.get(mk); if (m) MEMO.delete(mk); else m = { c: d.compute(p, { get }), key: SEQ++ }; MEMO.set(mk, m); const c = m.c; if (MEMO.size > 400) MEMO.delete(MEMO.keys().next().value!);
      for (const i of c.issues ?? []) issues.push({ ...i, id: n.id });
      return { p, out: c.out, ok: true, issues, assumptions: c.assumptions ?? [], key: m.key };
    } catch (e: any) {
      if (e instanceof OpError) throw e;
      return { p: withDefaults(d.schema, props), out: null, ok: false, issues: [{ id: n.id, severity: 'error', text: `${n.label ?? d.title}: ${e.message}` }], assumptions: [], key: SEQ++ };
    }
  }

  // ---- drawing
  drawing(id: Id, t = Infinity, view: { yaw?: number; pitch?: number } = {}): Drawing {
    const n = this.node(id); if (!n) return { w: 0, h: 0, marks: [] };
    const e = this.evaluate(id)!; const kn = this.childrenOf(id);
    const ck = Number.isFinite(t) || view.yaw !== undefined ? '' : id; if (ck) { const h = this.draws.get(ck); if (h) return h; }
    const d = typeOf(n.type)!; let r: Drawing;
    const get = (i: Id): Dep | undefined => { const m = this.node(i), v = m && this.evaluate(i); return v ? { id: i, type: m!.type, p: v.p, out: v.out } : undefined; };
    const ghosts = (m: Node) => (m.ghosts ?? []).map(g => ({ label: g.label, ...this.evalProps(m, g.props, [m.id]) })).filter(g => g.ok).map(g => ({ p: g.p, out: g.out, label: g.label }));
    if (!e.ok || !d.draw) r = broken(n, e);
    else try {
      const kids: Kid[] = kn.map((k, i) => ({ k, i, v: this.evaluate(k.id)! })).filter(x => x.v.ok).map(({ k, i, v }) => ({ id: k.id, def: typeOf(k.type)!, p: v.p, out: v.out, t, label: k.label, ghosts: ghosts(k), hue: i, rev: k.rev }));
      const c: DrawCtx = { id, label: n.label, p: e.p, out: e.out, t, kids, ghosts: ghosts(n), view, get };
      r = d.draw(c);
      for (const k of kids) { const dd = k.def.durOn?.(k.out); if (dd) r.dur = Math.max(r.dur ?? 0, dd); }
    } catch (x: any) { r = broken(n, { issues: [{ severity: 'error', text: `${d.title} could not be drawn: ${x.message}` }] }); }
    // A version drawn beside another says which one it is.
    if (n.label && !/[\\{]/.test(n.label) && n.variantOf && !r.marks.some((m: any) => m.t === 'text' && String(m.s).toLowerCase().includes(n.label!.toLowerCase()))) { const w = textW(n.label, 15, 600); r = { ...r, w: Math.max(r.w, w + 24), h: r.h + 26, marks: [...r.marks, M.text('variant', Math.max(r.w, w + 24) / 2, r.h + 12, n.label, 15, 'ink', 'c', { weight: 600 })], alt: `${n.label}: ${r.alt ?? ''}` }; }
    if (n.collapsed) r = { ...r, w: r.w * 0.4, h: r.h * 0.4 };
    if (ck) this.draws.set(ck, r); return r;
  }
  box(id: Id): Box | undefined { const n = this.node(id); if (!n?.pos) return; const d = this.drawing(id); return { id, x: n.pos.x, y: n.pos.y, w: d.w, h: d.h, held: !!n.held }; }
  boxes(): Box[] { return this.roots().map(n => this.box(n.id)!).filter(Boolean); }
  notices(): Notice[] { return this.nodes().flatMap(n => this.evaluate(n.id)?.issues ?? []); }

  // ---- writing
  /**
   * Applies ops atomically per op: a bad op is rejected with a reason and the rest still run (a streaming model must not lose
   * nine good lines to one bad one). With `strict`, any rejection rolls everything back.
   */
  transact(ops: Op[], meta: TxMeta, strict = false): { entry?: Entry; rejected: { op: Op; why: string }[] } {
    const t0 = performance.now(); const before = new Map<string, any>(); const rejected: { op: Op; why: string }[] = []; const notices: Notice[] = [];
    const set = (k: string, v: any) => { if (!before.has(k)) before.set(k, this.state.get(k)); v === undefined ? this.state.delete(k) : this.state.set(k, v); this.dirty(k); };
    const now = meta.at ?? Date.now(); const rev = this.rev + 1; const touched = new Set<Id>(); const fresh: Id[] = [];
    if (!this.topics().length && ops.some(o => o.op === 'create') && ops[0]?.op !== 'topic') { set('t:t1', { id: 't1', title: '', x: 0, at: 0 }); set('view', { ...this.view, topic: 't1' }); }
    const fitted = this.spans();
    for (const op of ops) {
      const mark = new Map(before); const snap = new Map<string, any>(); const nt = notices.length;
      const put = (k: string, v: any) => { if (!snap.has(k)) snap.set(k, this.state.get(k)); set(k, v); };
      try { this.run(op, put, { now, rev, meta, touched, fresh, notices }); }
      catch (e: any) {
        for (const [k, v] of snap) { v === undefined ? this.state.delete(k) : this.state.set(k, v); this.dirty(k); }
        for (const k of [...before.keys()]) if (!mark.has(k)) before.delete(k);
        notices.length = nt; rejected.push({ op, why: e.message });
      }
    }
    if (strict && rejected.length) { this.rollback(before); return { rejected }; }
    // The lecture is where its last change was: what is said next belongs there, and so does the view.
    if (!ops.some(o => o.op === 'topic' || o.op === 'focus') && touched.size) { const at = new Set([...touched].map(i => this.node(i) && this.rootOf(i)?.topic).filter(Boolean) as string[]); if (at.size === 1 && !at.has(this.view.topic) && ops.some(o => /^(?:create|update|transform|branch|restore)$/.test(o.op))) set('view', { ...this.view, topic: [...at][0] }); }
    this.refit(fitted, set, touched);
    this.layout(set, touched, fresh);
    const affected = new Set(touched); for (const t of touched) for (const d of this.dependents(t)) affected.add(d);
    for (const id of affected) { const n = this.node(id); if (n) for (const i of this.evaluate(id)?.issues ?? []) notices.push(i); }
    const changes: Change[] = [];
    for (const [k, b] of before) { const a = this.state.get(k); if (JSON.stringify(a) !== JSON.stringify(b)) changes.push([k, b === undefined ? null : clone(b), a === undefined ? null : clone(a)]); }
    if (!changes.length && !notices.length) return { rejected };
    const entry: Entry = { rev, kind: 'tx', at: now, by: meta.by, said: meta.said, ops: clone(ops.filter(o => !rejected.some(r => r.op === o))), changes, notices, ...(meta.group ? { group: meta.group } : {}), ms: +(performance.now() - t0).toFixed(2) };
    this.commit(entry); if (changes.length) this.overtake(); return { entry, rejected };
  }
  /** A cheap private copy for trying things out: shares history, never touches this board. */
  fork(): Board { const b = new Board(); (b as any).state = new Map(this.state); (b as any).log = [...this.log]; b.rev = this.rev; b.evals = new Map(this.evals); b.draws = new Map(this.draws); return b; }
  private rollback(before: Map<string, any>) { for (const [k, v] of before) { this.dirty(k); v === undefined ? this.state.delete(k) : this.state.set(k, v); this.dirty(k); } }
  private commit(e: Entry) { this.rev = e.rev; this.log.push(e); for (const f of this.listeners) f(e); }
  private dirty(k: string) {
    this.kidsDirty = true; if (k[0] !== 'n') return; const id = k.slice(2);
    const stale = new Set([id, ...this.dependents(id)]); this.evals.delete(id);
    const n = this.anyNode(id); if (n?.props.on) stale.add(n.props.on);
    for (const s of stale) { this.evals.delete(s); this.draws.delete(s); let m = this.anyNode(s); for (let i = 0; m?.props.on && i < 8; i++) { this.draws.delete(m.props.on); this.evals.delete(m.props.on); m = this.anyNode(m.props.on); } }
  }

  /** The part of a drawing that a name means: its own name for the part, or the words written on it. A name that means nothing is refused, so that whoever asked can choose again. */
  private partFor(n: Node, part: string): string {
    const d = this.drawing(n.id), on = new Map<string, string>(); for (const k of Object.keys(d.parts ?? {})) on.set(k, (d.parts![k] as any).say?.join(' ') ?? ''); for (const m of d.marks as any[]) if (m.part) on.set(m.part, `${on.get(m.part) ?? ''} ${m.t === 'text' ? m.s : ''}`);
    if (on.has(part) || !on.size || this.childrenOf(n.id).some(c => part === c.id || part.startsWith(c.id + '.'))) return part; const flat = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `; const w = flat(part); const hit = [...on].find(([k]) => flat(k) === w) ?? (w.trim() ? [...on].find(([, s]) => flat(s).includes(w)) ?? [...on].find(([, s]) => w.trim().split(' ').every(x => flat(s).includes(` ${x}`))) : undefined);
    if (hit) return hit[0]; throw new OpError(`${n.id} has no part "${part}" (has: ${[...on].slice(0, 30).map(([k, s]) => (s.trim() && s.trim() !== k ? `${k}=${s.trim().slice(0, 24)}` : k)).join(', ')})`);
  }
  private need(id: Id): Node { const n = this.node(id); if (!n) throw new OpError(`there is no object "${id}" on the board (have: ${this.nodes().map(x => x.id).slice(-24).join(', ') || 'nothing'})`); return n; }
  /** Rejects work computed against a board that has since moved on. */
  private fresh(n: Node, keys: string[], meta: TxMeta) {
    if (meta.base === undefined || n.rev <= meta.base) return;
    for (let i = this.log.length - 1; i >= 0 && this.log[i].rev > meta.base; i--) {
      if (this.log[i].by === meta.by && this.log[i].said === meta.said) continue;
      const c = this.log[i].changes.find(x => x[0] === 'n:' + n.id); if (!c) continue;
      if (!c[2] || c[2].gone) throw new OpError(`stale: ${n.id} was removed after this was planned`);
      const moved = keys.filter(k => JSON.stringify(c[1]?.props?.[k]) !== JSON.stringify(c[2]?.props?.[k]));
      if (moved.length) throw new OpError(`stale: ${n.id}.${moved.join(', ')} changed after this was planned`);
    }
  }
  private run(op: Op, set: (k: string, v: any) => void, x: { now: number; rev: number; meta: TxMeta; touched: Set<Id>; fresh: Id[]; notices: Notice[] }) {
    const put = (n: Node) => { set('n:' + n.id, { ...n, rev: x.rev }); x.touched.add(n.id); };
    const verify = (id: Id) => { const e = this.evaluate(id)!; if (!e.ok) throw new OpError(e.issues[0]?.text ?? 'could not be computed'); };
    const def = (t: string) => { const d = typeOf(t); if (!d) throw new OpError(`unknown type "${t}" (known: ${allTypes().map(q => q.type).join(', ')})`); return d; };
    const props = (t: string, p: any, partial: boolean) => { const errs: string[] = []; const o = checkProps(def(t).schema, p ?? {}, '', errs, partial); if (errs.length) throw new OpError(errs.slice(0, 4).join('; ')); return o; };
    /* what a question took off the board comes back with its answer */ const unhide = () => { for (const i of this.view.hidden ?? []) { const n = this.anyNode(i) as (Node & { gone?: boolean }) | undefined; if (!n?.gone) continue; const { gone: _, ...c } = n; const host = c.props.on && this.anyNode(c.props.on); if (host && host.gone && !this.view.hidden!.includes(host.id)) continue; put(c as Node); } };
    switch (op.op) {
      case 'create': { if (op.type === 'value' && CONST.has(op.id)) throw new Error(`"${op.id}" is a mathematical constant in expressions; give this value another id and set its symbol to ${op.id}`);
        if (!ID.test(op.id ?? '')) throw new OpError(`"${op.id}" is not a valid id`);
        if (this.node(op.id)) throw new OpError(`"${op.id}" already exists; use update`);
        const { id, type } = op; const d = def(type); const p = props(type, op.props, false); const near = op.near && this.node(op.near.id) ? { id: op.near.id, side: op.near.side ?? ('right' as Side) } : undefined;
        const n: Node = { id, type, props: p, label: op.label, topic: this.view.topic, near, epistemic: op.epistemic ?? 'stated', said: x.meta.said, born: x.now, rev: x.rev };
        put(n); verify(n.id); if (!this.hostOf(n)) { if (!d.draw) throw new OpError(`${type} must be placed inside ${d.inside?.join(' or ')} with "on"`); } x.fresh.push(n.id); return;
      }
      case 'update': {
        const n = this.need(op.id); const d = def(n.type); const raw = op.props ?? {}; const patch = props(n.type, named(n.props, d.patch ? d.patch(n.props, raw) : raw), true); this.fresh(n, Object.keys(patch), x.meta);
        const next = { ...n.props }; for (const [k, v] of Object.entries(patch)) v === null ? delete next[k] : (next[k] = v);
        const errs: string[] = []; checkProps(d.schema, next, '', errs, false); if (errs.length) throw new OpError(errs[0]);
        put({ ...n, epistemic: n.epistemic === 'assumed' && x.meta.said && Object.keys(patch).some(k => /^(?:expr|rows|value|data|v|refs|params)$/.test(k)) ? 'stated' : n.epistemic, props: next, label: op.label ?? (n.label && Object.keys(patch).some(k => typeof n.props[k] === 'string' && n.props[k].length > 2 && n.props[k] !== next[k] && n.label!.toLowerCase().includes(n.props[k].toLowerCase().replace(/_/g, ' '))) ? undefined : n.label), ghosts: op.compare ? [...(n.ghosts ?? []), { props: n.props, label: describePatch(n.props, patch) }].slice(-3) : n.ghosts }); verify(n.id); return;
      }
      case 'transform': {
        const n = this.need(op.id); def(op.type); const { ghosts: _, near: __, ...keep } = n;
        put({ ...keep, type: op.type, props: props(op.type, op.props, false), label: op.label ?? n.label }); verify(n.id); return;
      }
      case 'branch': {
        const n = this.need(op.from); if (this.node(op.id)) throw new OpError(`"${op.id}" already exists`); if (!ID.test(op.id)) throw new OpError(`"${op.id}" is not a valid id`);
        const dt = def(n.type); const patch = props(n.type, named(n.props, dt.patch ? dt.patch(n.props, op.props ?? {}) : op.props), true); const next = clone(n.props); for (const [k, v] of Object.entries(patch)) v === null ? delete next[k] : (next[k] = v);
        put({ id: op.id, type: n.type, props: next, label: op.label, topic: this.view.topic, near: { id: this.rootOf(n.id)!.id, side: 'right' }, variantOf: n.id, epistemic: 'derived', said: x.meta.said, born: x.now, rev: x.rev }); const both = typeOf(n.type)?.pair?.(n.props, next); if (both) { put({ ...this.need(n.id), props: { ...n.props, ...both } }); put({ ...this.need(op.id), props: { ...next, ...both } }); } verify(op.id); x.fresh.push(op.id); return;
      }
      case 'delete': { const n = this.need(op.id); for (const c of this.childrenOf(n.id)) put({ ...c, gone: true }); const dep = this.dependents(n.id); put({ ...n, gone: true, hl: undefined }); for (const d of dep) { const m = this.node(d); if (m && !this.evaluate(d)!.ok) put({ ...m, gone: true }); } return; }
      case 'restore': {
        const n = this.anyNode(op.id); if (!n) throw new OpError(`"${op.id}" was never on the board`);
        const { gone, collapsed, ...m } = n; put(m as Node); if (gone) { // what it needs, and what lived on it and went at the same moment; nothing else that happened to be cleared with it
          const back = (v: Node) => { const { gone: _, ...c } = v as Node & { gone?: boolean }; put(c as Node); }; const need = [...this.depsOf(n)]; for (let i = 0; i < need.length && i < 50; i++) { const v = this.anyNode(need[i]); if (v?.gone) { back(v); need.push(...this.depsOf(v)); } }
          const on = [n.id]; for (let i = 0; i < on.length; i++) for (const [k, v] of [...this.state]) if (k[0] === 'n' && v?.gone && v.rev === n.rev && v.props?.on === on[i]) { back(v); on.push(v.id); }
        }
        verify(op.id); return;
      }
      case 'revert': {
        const n = this.need(op.id);
        for (let i = this.log.length - 1; i >= 0; i--) {
          const c = this.log[i].changes.find(q => q[0] === 'n:' + op.id); if (!c?.[1] || c[1].gone || c[1].type !== n.type) continue;
          const keys = op.props ?? [...new Set([...Object.keys(c[1].props), ...Object.keys(n.props)])];
          if (keys.some(k => JSON.stringify(c[1].props[k]) !== JSON.stringify(n.props[k]))) { const next = { ...n.props }; for (const k of keys) c[1].props[k] === undefined ? delete next[k] : (next[k] = c[1].props[k]); put({ ...n, props: next }); verify(n.id); return; }
        }
        throw new OpError(`${op.id} has no earlier state to return to`);
      }
      case 'relate': { this.need(op.from); this.need(op.to); set(`r:${op.from}>${op.to}`, { from: op.from, to: op.to, kind: op.kind, label: op.label }); return; }
      case 'unrelate': set(`r:${op.from}>${op.to}`, undefined); return;
      case 'highlight': { const n = this.need(op.id), part = op.part === undefined ? undefined : this.partFor(n, op.part); if (op.only) for (const m of this.nodes()) if (m.hl) set('n:' + m.id, { ...m, hl: undefined }); set('n:' + n.id, { ...this.need(op.id), hl: [...(op.only ? [] : n.hl ?? []).filter(h => h.part !== part), { part, color: op.color }] }); return; }
      case 'unhighlight': for (const m of this.nodes()) if (m.hl && (!op.id || op.id === m.id)) set('n:' + m.id, { ...m, hl: undefined }); return;
      case 'focus': { const ids = op.ids.filter(i => this.node(i)); if (!ids.length) throw new OpError('nothing to focus on'); for (const i of ids) { const r = this.rootOf(i)!; if (r.collapsed) set('n:' + r.id, { ...r, collapsed: undefined }); } set('view', { ...this.view, topic: this.rootOf(ids[0])!.topic || this.view.topic, focus: { ids, part: op.part, seq: x.rev } }); return; }
      case 'play': { const n = this.need(op.id); set('n:' + n.id, { ...n, play: { from: op.from ?? 0, to: op.to, rate: op.rate ?? 1, seq: x.rev } }); return; }
      case 'pin': { const n = this.need(op.id); set('n:' + n.id, { ...n, pinned: op.value ?? true, collapsed: undefined }); return; }
      case 'collapse': { const n = this.need(op.id); if (n.pinned && op.value !== false) throw new OpError(`${op.id} is pinned`); put({ ...n, collapsed: (op.value ?? true) || undefined }); return; }
      case 'move': { const n = this.need(op.id); if (this.hostOf(n)) throw new OpError(`${op.id} lives inside ${n.props.on}`); if (op.near) { this.need(op.near.id); put({ ...n, pos: undefined, held: undefined, near: { id: op.near.id, side: op.near.side ?? 'right', firm: true } }); x.fresh.push(n.id); } else put({ ...n, pos: { x: op.x ?? n.pos!.x, y: op.y ?? n.pos!.y }, held: true }); return; }
      case 'topic': {
        if (op.rename) { const t = this.topics().find(t => t.id === (op.id ?? this.view.topic)); if (!t) throw new OpError('there is no topic to rename'); set('t:' + t.id, { ...t, title: op.title.slice(0, 90) }); return; }
        unhide();
        const cur = this.topics(); /* also when this same sentence drew something before it named the subject */ const own = (n: Node) => !cur[cur.length - 1].title && x.meta.by === 'planner' && !!x.meta.said && n.said === x.meta.said; const empty = cur.length && !this.nodes().some(n => n.topic === cur[cur.length - 1].id && !own(n)) ? cur[cur.length - 1] : undefined;
        const id = empty?.id ?? op.id ?? `t${cur.length + 1}`; let right = 0; for (const b of this.boxes()) right = Math.max(right, b.x + b.w);
        set('t:' + id, { id, title: op.title.slice(0, 90), x: empty?.x ?? (cur.length ? right + 260 : 0), at: empty?.at ?? cur.length }); set('view', { ...this.view, topic: id, focus: undefined, asking: undefined, hidden: undefined }); return;
      }
      case 'ask': { const ids = (op.hide ?? []).flatMap(i => (this.node(i) ? [i, ...this.childrenOf(i).map(c => c.id)] : [])); for (const i of ids) put({ ...this.need(i), gone: true, hl: undefined }); const hidden = [...new Set([...(this.view.hidden ?? []), ...ids])]; set('view', { ...this.view, asking: op.text.slice(0, 200), hidden: hidden.length ? hidden : undefined }); return; }
      case 'answered': unhide(); set('view', { ...this.view, asking: undefined, hidden: undefined }); return;
      case 'notice': x.notices.push({ text: op.text.slice(0, 400), severity: op.severity ?? 'info' }); return;
      default: throw new OpError(`unknown operation "${(op as any).op}"`);
    }
  }
  /** How high and low everything reaches that stands on axes with a fixed range, if it is all inside that range. */
  private spans(only?: Map<Id, Map<Id, [number, number]>>): Map<Id, Map<Id, [number, number]>> {
    const o = new Map<Id, Map<Id, [number, number]>>(); for (const n of only ? [...only.keys()].map(i => this.node(i)).filter((x): x is Node => !!x) : this.roots()) { const y = n.props.y; if (n.type !== 'axes' || n.props.dims === 3 || !Array.isArray(y) || !y.every(v => typeof v === 'number')) continue; const x = (this.evaluate(n.id)?.p.x ?? [-5, 5]) as [number, number]; const m = new Map<Id, [number, number]>();
      for (const k of this.childrenOf(n.id)) { let v: number[] = []; try { v = (this.evaluate(k.id)?.out?.ys?.(x) ?? []).filter(Number.isFinite).sort((a: number, b: number) => a - b); } catch { /* it has no height to speak of */ } if (!v.length) continue; const at = (q: number) => v[Math.round((v.length - 1) * q)]; const a = at(0.02), z = at(0.98); /* a curve that runs off to infinity is judged by its body */ const all = v[v.length - 1] - v[0] <= 3 * (z - a) || v.length < 50; const lo = all ? v[0] : a, hi = all ? v[v.length - 1] : z, tol = (y[1] - y[0]) * 1e-6; if (only ? only.get(n.id)!.has(k.id) : lo >= y[0] - tol && hi <= y[1] + tol) m.set(k.id, [lo, hi]); } o.set(n.id, m); }
    return o;
  }
  /** A range that was chosen to hold a curve goes on holding it when the curve changes, whoever or whatever changed it. A range given in the same step stands. */
  private refit(was: Map<Id, Map<Id, [number, number]>>, set: (k: string, v: any) => void, touched: Set<Id>) {
    if (!touched.size || !was.size) return; for (const [id, m] of this.spans(was)) { if (touched.has(id) || !m.size) continue; const n = this.node(id)!, [a, z] = n.props.y as [number, number]; const lo = Math.min(...[...m.values()].map(v => v[0])), hi = Math.max(...[...m.values()].map(v => v[1])), tol = (z - a) * 1e-6; if (lo >= a - tol && hi <= z + tol) continue; const st = niceStep(Math.max(z, hi) - Math.min(a, lo), 6); set('n:' + id, { ...n, props: { ...n.props, y: [lo < a - tol ? Math.floor(lo / st) * st : a, hi > z + tol ? Math.ceil(hi / st) * st : z] } }); touched.add(id); }
  }
  private layout(set: (k: string, v: any) => void, touched: Set<Id>, fresh: Id[]) {
    const pos = (id: Id, p: { x: number; y: number }) => { const n = this.node(id)!; if (n.pos?.x !== p.x || n.pos?.y !== p.y) this.setQuiet(set, id, { ...n, pos: p }); };
    for (const id of fresh) {
      const n = this.node(id); if (!n || this.hostOf(n)) continue; const d = this.drawing(id); const topic = this.state.get('t:' + n.topic) ?? { x: 0 };
      const near = n.near && this.rootOf(n.near.id); const nb = near?.pos && this.box(near.id);
      const last = this.roots().filter(m => m.topic === n.topic && m.pos && m.id !== id).sort((a, b) => b.born - a.born || b.rev - a.rev)[0];
      pos(id, place({ w: d.w, h: d.h }, this.boxes().filter(b => b.id !== id), topic.x, nb && nb.id !== id ? { box: nb, side: n.near!.side, firm: n.near!.firm } : undefined, last && this.box(last.id), n.topic ? new Set(this.roots().filter(m => m.topic === n.topic).map(m => m.id)) : undefined));
    }
    const grown = new Set<Id>(); for (const t of touched) { const r = this.rootOf(t); if (r?.pos) grown.add(r.id); for (const q of this.dependents(t)) { const s = this.rootOf(q); if (s?.pos) grown.add(s.id); } }
    for (const n of this.roots()) if (!n.pos) pos(n.id, place(this.drawing(n.id), this.boxes(), this.state.get('t:' + n.topic)?.x ?? 0));
    for (const [id, p] of settle(this.boxes().filter(b => this.node(b.id)?.type !== 'ink'), [...grown])) pos(id, p);
  }
  /** Position changes do not invalidate values or drawings. */
  private setQuiet(set: (k: string, v: any) => void, id: Id, n: Node) { const d = this.dirty; this.dirty = () => {}; try { set('n:' + id, n); } finally { this.dirty = d; } }

  undo(by = 'instructor'): Entry | undefined { return this.steps('undo', by); }
  redo(by = 'instructor'): Entry | undefined { return this.steps('redo', by); }
  private steps(kind: 'undo' | 'redo', by: string): Entry | undefined {
    const e = this.flip(kind, by); if (!e?.group) return e; let last = e;
    for (;;) { const rev = kind === 'redo' ? this.undone.at(-1) : this.nextUndo()?.rev; const t = rev === undefined ? undefined : this.log.find(x => x.rev === rev); if (t?.group !== e.group) return last; last = this.flip(kind, by) ?? last; }
  }
  private nextUndo() { const done = new Set(this.undone); return this.log.findLast(e => e.kind === 'tx' && !done.has(e.rev) && !this.dead.has(e.rev) && e.changes.some(c => c[0] !== 'view' || /* a question that is still up is the last thing that was done */ !!(c[2] as any)?.asking && (c[2] as any).asking !== (c[1] as any)?.asking && (c[2] as any).asking === this.view.asking)); }
  private flip(kind: 'undo' | 'redo', by: string): Entry | undefined {
    let target: Entry | undefined;
    if (kind === 'redo') { const r = this.undone.pop(); target = this.log.find(e => e.rev === r); }
    else { target = this.nextUndo(); if (target) this.undone.push(target.rev); }
    if (!target) return;
    const changes: Change[] = target.changes.map(([k, b, a]) => (kind === 'undo' ? [k, clone(this.state.get(k) ?? null), b] : [k, clone(this.state.get(k) ?? null), a]));
    const e: Entry = { rev: this.rev + 1, kind, of: target.rev, at: Date.now(), by, said: target.said, ops: [], changes, notices: [], ...(target.group ? { group: target.group } : {}) };
    this.write(changes); this.commit(e); return e;
  }
  private write(ch: Change[]) { for (const [k, , a] of ch) { this.dirty(k); /* also before: once an object is gone, nothing says which axes it was drawn on */ a === null ? this.state.delete(k) : this.state.set(k, clone(a)); this.dirty(k); } }
  applyEntry(e: Entry) {
    if (e.rev <= this.rev) return; if (e.rev !== this.rev + 1) throw new Error(`gap: have ${this.rev}, got ${e.rev}`);
    if (e.kind === 'undo') this.undone.push(e.of!); else if (e.kind === 'redo') this.undone = this.undone.filter(r => r !== e.of); else if (e.changes.length) this.overtake();
    this.write(e.changes); this.commit(e);
  }
  static replay(log: Entry[], upTo = Infinity): Board { const b = new Board(); for (const e of log) { if (e.rev > upTo) break; b.applyEntry(e); } return b; }
}
function usesField(f: string, name: string) { return new RegExp(`\\b${name}\\.\\w`).test(f); }
/** Changing one named quantity leaves the others as they are. */
const named = (was: any, q: any) => (q?.params && was?.params && typeof q.params === 'object' ? { ...q, params: Object.fromEntries(Object.entries({ ...was.params, ...q.params }).filter(([, v]) => v !== null)) } : q);
function describePatch(before: any, patch: any): string { return Object.keys(patch).slice(0, 2).map(k => { const v = before[k]; return typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' ? `${k.replace(/_/g, ' ')} ${v}` : 'before'; }).join(', ') || 'before'; }
function broken(n: Node, e: { issues: Notice[] }): Drawing { const s = e.issues[0]?.text ?? 'Cannot be drawn'; return { w: 320, h: 90, marks: [M.rect('b', 1, 1, 318, 88, { stroke: 'faint', dash: [6, 6] }), ...M.para('t', 16, 34, s, 14, 288, 'dim')], alt: s }; }
