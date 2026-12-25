import type { Board } from '../core/board.ts';
import type { Entry, Id, Node } from '../core/ir.ts';
import { bounds, type Drawing, type Handle, type Mark } from '../core/marks.ts';
import { typeOf } from '../core/types.ts';
import { blend, ease, type Shown } from './blend.ts';
import { choose, closer, frame, join, serves, share, type Cam, type Rect, type Scene, type Screen } from './camera.ts';
import { grow, sized, sizes } from './legible.ts';
import { paint } from './paint.ts';
import { FONT, PALETTE, type Theme } from './theme.ts';

interface Actor {
  id: Id; from: Map<string, Mark>; d: Drawing; key: string; t0: number; ms: number; intro: boolean; x: number; y: number; fx: number; fy: number; k: number; fk: number; gone?: boolean; type: string; /** what it was before it left, in case it comes straight back: a sentence revised while it is being spoken removes and redraws */ was?: { d: Drawing; playing: boolean };
  /** parts that the last change touched */ news?: string[];
  /** play clock, in seconds of the object's own time */ at: number; playing: boolean; rate: number; end: number; playSeq: number; shown: Shown[]; view: { yaw?: number; pitch?: number }; fromOut?: any; settled: boolean;
}
export interface Hit { id: Id; root: Id; part?: string; handle?: Handle; x: number; y: number; scrub?: number; toggle?: boolean }
const TALL = 44;

export class Stage {
  cam: Cam = { x: 380, y: 250, s: 1 }; private goal: Cam = { ...this.cam }; private camFrom: Cam = { ...this.cam }; private camT = 0; private camMs = 0;
  theme: Theme = 'dark'; hover?: Hit; selected?: Id; frozen = false; reduced = false; /** let the camera follow changes */ auto = true; insets = { top: 24, bottom: 110, left: 28, right: 28 };
  private actors = new Map<Id, Actor>(); private dirty = true; private touchedAt = -1e9; private focusSeq = 0; private recent: Id[] = []; /** what the view was chosen for; a neighbour cut off by the edge steps back */ private only?: Set<Id>; private raf = 0; ink: { p: number[]; c: string }[] = [];
  /** frame statistics for the performance panel and benchmarks */ stats = { frames: [] as number[], paint: [] as number[] };
  onFrame?: () => void;
  constructor(readonly canvas: HTMLCanvasElement, public board: Board) { this.resize(); this.loop = this.loop.bind(this); this.raf = requestAnimationFrame(this.loop); }
  destroy() { cancelAnimationFrame(this.raf); }
  /** Too narrow for a landscape board: phones, and tablets held upright. */ get small() { return this.w <= 640 || this.h <= 480 || this.h > this.w * 1.15; }
  get w() { return this.canvas.clientWidth || innerWidth; } get h() { return this.canvas.clientHeight || innerHeight; }
  resize() { const r = Math.min(3, devicePixelRatio || 1); this.canvas.width = Math.round(this.w * r); this.canvas.height = Math.round(this.h * r); this.dirty = true; }
  invalidate() { this.dirty = true; }
  setBoard(b: Board) { this.board = b; this.actors.clear(); this.met.clear(); this.sync(undefined, true); this.fitAll(true); }

  // ---- keeping up with the board
  private sig(n: Node): string { const kids = this.board.childrenOf(n.id); return [n, ...kids].map(m => this.board.evaluate(m.id)?.key + ':' + (m.label ?? '') + ':' + (m.ghosts?.length ?? 0)).join('|') + (n.collapsed ? 'c' : ''); }
  sync(e?: Entry, instant = false) {
    const now = performance.now(); const live = new Set<Id>(); const changed: Id[] = [];
    for (const n of this.board.roots()) {
      if (!n.pos) continue; live.add(n.id); const key = this.sig(n); let a = this.actors.get(n.id); const k = n.collapsed ? 0.4 : 1;
      let kept = false; if (a?.gone && a.was && a.type === n.type && now - a.t0 < 350 && !instant) { Object.assign(a, a.was, { gone: undefined, was: undefined, settled: false }); }
      if (!a || a.gone) {
        const d = this.board.drawing(n.id); a = { id: n.id, type: n.type, from: new Map(), d, key, t0: now, ms: instant || this.reduced ? 1 : Math.min(1500, 650 + d.marks.length * 1.2), intro: true, x: n.pos.x, y: n.pos.y, fx: n.pos.x, fy: n.pos.y, k, fk: k, at: d.dur && !instant ? 0 : Infinity, playing: !!d.dur && !instant && !this.reduced, rate: 1, end: d.dur ?? 0, playSeq: n.play?.seq ?? 0, shown: [], view: {}, settled: false };
        this.actors.set(n.id, a); changed.push(n.id);
      } else if (a.key !== key) {
        const d = this.board.drawing(n.id, Infinity, a.view); const was = a.shown.length ? a.shown : a.d.marks; { const face = (m: any) => `${m.s ?? ''}|${m.stroke ?? m.color ?? ''}`, old = new Map(a.d.marks.map(m => [m.k, face(m)])); const news = [...new Set(d.marks.filter(m => m.part && old.get(m.k) !== face(m)).flatMap(m => m.part!.split('>')))].filter(p => d.parts?.[p]); if (news.length) a.news = news; } 
        a.from = new Map(was.filter(m => (m.o ?? 1) > 0.02).map(m => [m.k, m])); const ty = typeOf(n.type), before = this.lastOut.get(n.id), from = d.dur && before && ty?.resume ? ty.resume(before, this.board.evaluate(n.id)?.out) ?? 0 : 0; a.fromOut = ty?.tween ? before : undefined; a.key = key; a.d = d; a.t0 = now; a.ms = instant || this.reduced ? 1 : 750; a.intro = false; a.settled = false; a.fx = a.x; a.fy = a.y; a.fk = a.k;
        if (d.dur) { kept = from > 0; a.at = instant || this.reduced ? Infinity : Math.min(a.at, from); a.playing = !instant && !this.reduced; a.end = d.dur; a.rate = 1; } else { a.at = Infinity; a.playing = false; }
        changed.push(n.id);
      }
      if (typeOf(n.type)?.tween || typeOf(n.type)?.resume) this.lastOut.set(n.id, this.board.evaluate(n.id)?.out);
      const cur = this.at(a, now); if (Math.abs(n.pos.x - a.x) + Math.abs(n.pos.y - a.y) > 0.01 || k !== a.k) { a.fx = cur.x; a.fy = cur.y; a.fk = cur.k; a.x = n.pos.x; a.y = n.pos.y; a.k = k; a.t0 = instant ? 0 : now; if (a.settled) { a.from = new Map(a.d.marks.map(m => [m.k, m])); a.ms = instant || this.held === n.id ? 1 : 600; a.settled = false; } }
      if (n.play && n.play.seq !== a.playSeq) { a.playSeq = n.play.seq; if (a.d.dur) { if (!(kept && !n.play.from)) a.at = n.play.from; a.end = n.play.to ?? a.d.dur; a.rate = n.play.rate; a.playing = !instant; } }
    }
    for (const a of this.actors.values()) if (!live.has(a.id) && !a.gone) { a.gone = true; a.was = { d: a.d, playing: a.playing }; a.from = new Map((a.shown.length ? a.shown : a.d.marks).map(m => [m.k, m])); a.d = { ...a.d, marks: [], dur: undefined }; a.playing = false; a.t0 = now; a.ms = instant ? 1 : 380; a.settled = false; }
    if (e?.ops.some(o => o.op === 'highlight')) this.lit.clear(); this.dirty = true; if (changed.length) this.recent = [...new Set([...changed, ...this.recent])].filter(i => this.board.node(i)).slice(0, 12); if (!instant && e && this.auto) { this.watch(e, changed); }
  }
  private lastOut = new Map<Id, any>(); private lit = new Map<string, number>(); private dimming = 0; held?: Id;
  private at(a: Actor, now: number) { const k = ease((now - a.t0) / Math.min(a.ms, 700)); return { x: a.fx + (a.x - a.fx) * k, y: a.fy + (a.y - a.fy) * k, k: a.fk + (a.k - a.fk) * k }; }

  // ---- camera
  private region(ids: Id[]): [number, number, number, number] | undefined { let r: [number, number, number, number] | undefined; for (const id of ids) { const b = this.board.box(id); if (!b) continue; r = r ? [Math.min(r[0], b.x), Math.min(r[1], b.y), Math.max(r[2], b.x + b.w), Math.max(r[3], b.y + b.h)] : [b.x, b.y, b.x + b.w, b.y + b.h]; } return r; }
  private screen(): Screen { const free = this.usable(); return { w: this.w, h: this.h, free, far: this.far(), small: this.small }; }
  private scene(): Scene {
    const things = this.board.roots().flatMap(n => { const b = this.board.box(n.id); if (!b) return []; const d = this.board.drawing(n.id), k = n.collapsed ? 0.4 : 1; return [{ id: n.id, topic: n.topic, box: [b.x, b.y, b.x + b.w, b.y + b.h] as Rect, reads: (s: number) => { if (n.collapsed) return true; const z = sizes({ ...d, w: d.w / k, h: d.h / k }, s * k, this.need); return !z.length || z[Math.floor(z.length * 0.3)] >= this.need * 0.86; } }]; });
    return { things, head: (T, s) => { const t = this.board.topics().find(x => x.id === T); if (!t?.title) return; const mine = things.filter(x => x.topic === T); const top = mine.length ? Math.min(...mine.map(x => x.box[1])) : 0, x = this.headX(t), h = this.heading(t, s); return [x, top - 34 - (h.lines.length - 1) * h.sz * 1.12 - h.sz * 0.8, x + Math.max(...h.lines.map(l => l.length)) * h.sz * 0.52, top - 34 + h.sz * 0.25]; } };
  }
  /** The smallest text that counts as readable here, in screen pixels. */
  private get need() { return this.small ? 10.5 : 11 * this.far(); }
  /** Text sizes as they are painted, for tests. */ textPx(id: Id): number[] { const n = this.board.node(id), k = n?.collapsed ? 0.4 : 1, d = this.board.drawing(id); return sizes({ ...d, w: d.w / k, h: d.h / k }, this.goal.s * k, this.need); }
  /** subjects this screen has been given a view of */ private met = new Set<Id>(); /** What the class is being shown, the most important first. */ private subject: { ids: Id[]; part?: string } = { ids: [] }; private lot: { said?: string; ids: Id[] } = { ids: [] }; private later = 0;
  /** the sentence the view has gone to, and the last piece of it that is still to be taken in */ private went?: string; private due?: Entry; working = false; /** called when a sentence has been drawn */ rest = () => { };
  private settle(e: Entry) { clearTimeout(this.later); this.due = undefined; this.watch(e, [], true); }
  /** Whether a sentence is still being drawn. When it is done, the view takes in the whole of it, once. */
  busy(v: boolean) { const was = this.working; this.working = v; if (was && !v) this.rest(); if (!v && this.due) { clearTimeout(this.later); this.later = window.setTimeout(() => this.due && this.settle(this.due), 150); } }
  /**
   * The only way the view is moved, except by hand. Says what must be seen and leaves the rest to the policy in camera.ts, which also decides whether to move at all.
   * `part`: a detail to go close to. `fresh`: do not weigh the present view, choose anew.
   */
  attend(ids: Id[], o: { part?: string; instant?: boolean; ms?: number; fresh?: boolean; max?: number } = {}) {
    const roots = [...new Set(ids.map(i => this.board.rootOf(i)?.id).filter(Boolean) as Id[])]; const v = this.screen(), scene = this.scene(); const go = (c: Cam, on: Id[]) => { this.only = new Set(on); if (o.instant) { this.cam = { ...c }; this.goal = c; this.camMs = 0; this.dirty = true; } else this.fly(c, o.ms); };
    /* nothing in particular: the last thing that was talked about under this heading, or under the one before when nothing is left of it */ const T = roots.length ? this.board.node(roots[0])!.topic : this.board.view.topic; const newest = (l: Node[]) => [...l].sort((a, b) => b.rev - a.rev).map(n => n.id); let mine = this.board.roots().filter(n => n.topic === T && n.pos);
    if (!roots.length && !mine.length) { const h = !this.erased(T) && scene.head(T, 1); if (h) return go(frame([h[0], h[1], Math.max(h[2], h[0] + 640), h[3] + 420], v), []); const last = newest(this.board.roots().filter(n => n.pos))[0]; if (!last) return; mine = this.board.roots().filter(n => n.topic === this.board.node(last)!.topic); }
    const rest = [...this.recent.filter(i => mine.some(n => n.id === i)), ...newest(mine)]; const want = roots.length ? roots : rest.slice(0, 1); this.subject = { ids: want, part: o.part }; const main = scene.things.find(t => t.id === want[0]); if (!main) return;
    if (o.part) { const p = this.partBox(want[0], [o.part]); if (p) { const s = Math.min(6, (Math.min(v.free.w, v.free.h) * 0.4) / (Math.max(p[2] - p[0], p[3] - p[1]) / 2)); const c = frame(p, v, Math.max(s, frame(main.box, v).s) / v.far); return go({ ...c, s: Math.min(s, 6) }, [main.id]); } }
    const best = choose(scene, v, want, rest, o.max); if (!best) return; /* a subject is given its place when it is first shown, on every screen; what is added later finds the view there */ const met = this.met.has(main.topic); this.met.add(main.topic); if (met && !o.fresh && !o.instant && serves(scene, v, this.goal, best, want)) { this.only = new Set(scene.things.filter(t => share(t.box, this.goal, v) > 0.97).map(t => t.id)); return; }
    /* one drawing, too large to be read whole here: go to what is new in it */ if (best.ids.length === 1 && !main.reads(best.cam.s)) { const told = this.board.node(main.id)!.hl?.flatMap(h => (h.part ? [h.part] : [])) ?? [], news = told.length ? told : this.actors.get(main.id)?.news ?? []; const c = closer(main, this.partBox(main.id, news), v); if (c.s > best.cam.s * 1.08) return go(c, [main.id]); }
    go(best.cam, best.ids);
  }
  /** A subject that had drawings and has none any more. */
  private erased(T: Id) { return [...this.board.state].some(([k, n]) => k[0] === 'n' && n?.gone && n.topic === T && !(this.board.view.hidden ?? []).includes(n.id)) && this.board.roots().length > 0; }
  /** Where these parts of a drawing are on the board, the last of them if all together are too far apart to be read. */
  private partBox(id: Id, parts: string[]): Rect | undefined {
    const b = this.board.box(id), d = this.board.drawing(id); if (!b) return; const at = parts.flatMap(k => { const p = d.parts?.[k], own = d.marks.filter(m => m.part === k); const r = own.length ? bounds(own) : p && [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r]; return r && r[2] >= r[0] ? [[b.x + r[0], b.y + r[1], b.x + r[2], b.y + r[3]] as Rect] : []; }); const v = this.screen(); while (at.length > 1 && frame(at.reduce(join), v).s < 0.6) at.shift(); return at.length ? at.reduce(join) : undefined;
  }
  /** After a change: look at what changed, at what is pointed at, or, when something went away, at what is left. */
  private watch(e: Entry, changed: Id[], last = false) {
    const f = this.board.view.focus; if (f && f.seq !== this.focusSeq && f.seq >= e.rev) { this.focusSeq = f.seq; this.focus(f.ids, f.part); return; }
    if (this.frozen) return; const v = this.screen(), alive = (last ? this.lot.ids : changed).filter(i => this.board.node(i)); const lit = e.ops.filter(o => o.op === 'highlight').map(o => this.board.rootOf((o as { id: Id }).id)?.id).filter(Boolean) as Id[]; const title = e.changes.some(c => c[0][0] === 't' && !c[1]);
    const seen = this.board.roots().some(n => { const b = this.board.box(n.id); return !!b && share([b.x, b.y, b.x + b.w, b.y + b.h], this.goal, v) > 0.4; }); /* whoever has just moved the view by hand keeps it, unless nothing is left in it */ if (performance.now() - this.touchedAt < 5000 && seen) return;
    if (!alive.length && !lit.length) { /* a heading alone is nothing to go to: its first drawing is on the way */ if (title && this.working) { this.due = e; return; } if (!seen || title) this.attend([]); return; }
    /* A sentence brings its drawings piece by piece. The view goes there with the first and once more when they are all there. */ clearTimeout(this.later); if (!e.said || this.lot.said !== e.said) this.lot = { said: e.said, ids: [] }; const heavy = (i: Id) => (/^(?:equation|value|text)$/.test(this.board.node(i)?.type ?? '') ? 1 : 0); this.lot.ids = [...new Set([...this.lot.ids, ...lit, ...alive])].filter(i => this.board.node(i)).sort((a, b) => heavy(a) - heavy(b));
    /* once there, it waits until the sentence is drawn. Only a drawing that stands quite out of sight is not kept waiting, and never where stillness was asked for. */
    if (e.said && !last && this.went === e.said) { const hidden = alive.every(i => { const b = this.board.box(this.board.rootOf(i)!.id); return !b || share([b.x, b.y, b.x + b.w, b.y + b.h], this.goal, v) < 0.05; }); this.later = window.setTimeout(() => this.settle(e), this.working ? (hidden && !this.reduced ? 2500 : 20000) : 400); this.due = e; return; }
    this.went = e.said; this.due = undefined;
    this.attend(this.lot.ids);
  }
  /** The view a person joining now should get. */
  home(instant = false) { this.attend([], { instant, fresh: true }); }
  /** Shows what someone else is looking at: the same drawings, framed for this screen. Where they have gone into a detail, that detail. */
  follow(r: Rect, ms?: number) {
    const v = this.screen(); const inside = (b: Rect) => { const w = Math.min(r[2], b[2]) - Math.max(r[0], b[0]), h = Math.min(r[3], b[3]) - Math.max(r[1], b[1]); return w <= 0 || h <= 0 ? 0 : (w * h) / ((b[2] - b[0]) * (b[3] - b[1])); }; const on = this.scene().things.filter(t => inside(t.box) > 0.8).map(t => t.id); if (!on.length) { /* whoever leads has gone ahead to a drawing that has not come yet: there is nothing to see there */ if (!this.scene().things.some(t => inside(t.box) > 0.05)) return; this.only = undefined; return this.look(r, ms); }
    const f = this.board.view.focus, told = f && f.seq >= Math.max(...on.map(i => this.board.node(i)!.rev)) ? f.ids.map(i => this.board.rootOf(i)?.id).filter(i => i && on.includes(i)) as Id[] : []; const ids = [...new Set([...told, ...this.recent.filter(i => on.includes(i)), ...on.sort((a, b) => this.board.node(b)!.rev - this.board.node(a)!.rev)])]; this.attend(ids, { ms, max: v.small ? 1.6 : undefined });
  }
  /** A long heading takes a second line rather than run into the one beside it. */
  private fold(t: string, wide: number, sz: number): string[] { const L: string[] = []; for (const w of t.split(' ')) { const x = L.length ? `${L[L.length - 1]} ${w}` : w; if (L.length && x.length * sz * 0.52 <= wide) L[L.length - 1] = x; else L.push(w); } return L; }
  /** The lines of a heading and the size of its letters at this scale. */
  private heading(t: { id: Id; title: string; x: number }, s: number) { const mine = this.board.roots().filter(n => n.topic === t.id && n.pos), x = this.headX(t); const wide = Math.max(560, ...mine.map(n => { const q = this.board.box(n.id)!; return q.x + q.w - x; })), sz = Math.max(34, Math.min(90, 20 / s, (wide / t.title.length) * 1.8)); return { sz, lines: this.fold(t.title, wide, sz) }; }
  /** A heading stands over its own drawings, also after a neighbour has grown and moved them. */
  private headX(t: { id: string; x: number }) { const xs = this.board.roots().filter(n => n.topic === t.id && n.pos).map(n => n.pos!.x); return xs.length ? Math.max(t.x, Math.min(...xs)) : t.x; }
  private far() { const u = this.usable(); return Math.max(1, Math.min(1.7, u.w / 1240, u.h / 620)); }
  private usable() { const i = this.insets; return { x: i.left, y: i.top, w: Math.max(80, this.w - i.left - i.right), h: Math.max(80, this.h - i.top - i.bottom) }; }
  fly(c: Cam, ms?: number) { this.camFrom = { ...this.cam }; this.goal = c; this.camT = performance.now(); const d = Math.hypot(c.x - this.cam.x, c.y - this.cam.y) * Math.min(c.s, this.cam.s) + 500 * Math.abs(Math.log(c.s / this.cam.s)); this.camMs = this.reduced ? 1 : ms ?? Math.min(1400, 450 + d * 0.5); this.dirty = true; }
  focus(ids: Id[], part?: string) {
    /* a what-if and what it is compared with are looked at together */ const T = ids.map(i => this.board.rootOf(i)).filter(Boolean) as Node[]; const kin = part ? [] : this.board.roots().filter(n => T.some(t => t.topic === n.topic && (n.variantOf ?? n.id) === (t.variantOf ?? t.id))).map(n => n.id); this.attend([...ids, ...kin], { part });
  }
  fitAll(instant = false) { this.only = undefined; const S = this.scene(), v = this.screen(); if (!S.things.length) return; let r = S.things.map(t => t.box).reduce(join); for (const t of this.board.topics()) { const h = this.board.roots().some(n => n.topic === t.id) && S.head(t.id, frame(r, v, 1.2).s); if (h) r = join(r, h); } const c = frame(r, v, 1.2); if (instant) { this.cam = { ...c }; this.goal = c; this.camMs = 0; this.dirty = true; } else this.fly(c); }
  userCamera(c: Partial<Cam>) { this.only = undefined; this.touchedAt = performance.now(); this.camMs = 0; Object.assign(this.cam, c); this.goal = { ...this.cam }; this.dirty = true; }
  /** The part of the board on screen, and moving to a part someone else is looking at. */
  get region4(): [number, number, number, number] { const c = this.goal; return [c.x - this.w / 2 / c.s, c.y - this.h / 2 / c.s, c.x + this.w / 2 / c.s, c.y + this.h / 2 / c.s].map(v => +v.toFixed(1)) as any; }
  /** height kept free above the controls, for captions */ below = 0;
  look(r: [number, number, number, number], ms?: number) { /* an open side panel covers part of the board */ const side = this.insets.right > 200 ? this.insets.right - 20 : 0; const s = Math.min((this.w - side) / Math.max(1, r[2] - r[0]), (this.h - this.below) / Math.max(1, r[3] - r[1])); this.fly({ s, x: (r[0] + r[2]) / 2 + side / 2 / s, y: (r[1] + r[3]) / 2 + this.below / 2 / s }, ms); }
  /** After the free area of the window has changed. */
  reveal() { if (this.auto) this.attend(this.subject.ids.filter(i => this.board.node(i)), { part: this.subject.part }); }
  screenBox(id: Id) { const b = this.board.box(id); if (!b) return; const X = (v: number) => (v - this.cam.x) * this.cam.s + this.w / 2, Y = (v: number) => (v - this.cam.y) * this.cam.s + this.h / 2; return { x: X(b.x), y: Y(b.y), w: b.w * this.cam.s, h: b.h * this.cam.s }; }
  rate(id: Id, f: number) { const a = this.actors.get(id); if (a) a.rate = Math.max(0.1, Math.min(8, a.rate * f)); }
  playable(): Id[] { return [...this.actors.values()].filter(a => a.d.dur && !a.gone).map(a => a.id); }
  zoomAt(px: number, py: number, f: number) { const [x, y] = this.toBoard(px, py); const s = Math.min(60, Math.max(0.03, this.cam.s * f)); this.userCamera({ s, x: x - (px - this.w / 2) / s, y: y - (py - this.h / 2) / s }); }
  toBoard(px: number, py: number): [number, number] { return [(px - this.w / 2) / this.cam.s + this.cam.x, (py - this.h / 2) / this.cam.s + this.cam.y]; }

  // ---- playback
  clock(id: Id) { const a = this.actors.get(id); return a && a.d.dur ? { at: Math.min(a.at, a.d.dur), dur: a.d.dur, playing: a.playing } : undefined; }
  toggle(id: Id) { const a = this.actors.get(id); if (!a?.d.dur) return; if (a.playing) a.playing = false; else { if (a.at >= a.d.dur) a.at = 0; a.end = a.d.dur; a.playing = true; } a.settled = false; this.dirty = true; }
  scrub(id: Id, f: number) { const a = this.actors.get(id); if (!a?.d.dur) return; a.playing = false; a.at = Math.max(0, Math.min(1, f)) * a.d.dur; a.settled = false; a.ms = Math.min(a.ms, performance.now() - a.t0); this.dirty = true; }
  orbit(id: Id, dyaw: number, dpitch: number) { const a = this.actors.get(id), n = this.board.node(id); if (!a || !n) return; const small = n.type === 'molecule' && (this.board.evaluate(id)?.out?.atoms?.length ?? 9) <= 3; const y0 = n.type === 'axes' ? -0.62 : small ? 0 : -0.5, p0 = n.type === 'axes' ? 0.48 : small ? 0 : 0.25; a.view = { yaw: (a.view.yaw ?? y0) + dyaw, pitch: Math.max(-1.5, Math.min(1.5, (a.view.pitch ?? p0) + dpitch)) }; a.settled = false; a.d = this.board.drawing(id, a.at, a.view); this.dirty = true; }
  pausePlayback(v: boolean) { this.frozen = v; this.dirty = true; }

  // ---- picking
  pick(px: number, py: number): Hit | undefined {
    const [x, y] = this.toBoard(px, py); const g = 10 / this.cam.s;
    for (const n of this.board.roots().reverse()) {
      const a = this.actors.get(n.id), b = this.board.box(n.id); if (!a || !b || a.gone) continue; const bar = a.d.dur ? TALL / this.cam.s : 0; if (x < b.x - g || y < b.y - g || x > b.x + b.w + g || y > b.y + b.h + g + bar) continue; const lx = (x - b.x) / a.k, ly = (y - b.y) / a.k; const hit: Hit = { id: n.id, root: n.id, x: lx, y: ly };
      if (a.d.dur && y > b.y + b.h - 4 / this.cam.s) { const m = 34 / this.cam.s; if (x < b.x + m) hit.toggle = true; else hit.scrub = Math.max(0, Math.min(1, (x - b.x - m) / (b.w - m - 10 / this.cam.s))); return hit; }
      for (const h of a.d.handles ?? []) { if (h.kind === 'slider' && ly > h.y - 14 && ly < h.y + 14 && lx > h.x0 - 12 && lx < h.x1 + 12) hit.handle = h; if (h.kind === 'point' && Math.hypot(lx - h.x, ly - h.y) < 15) { hit.handle = h; if (h.id) hit.id = h.id; break; } }
      if (!hit.handle) hit.handle = a.d.handles?.find(h => h.kind === 'orbit'); let best = 1e9; for (const [k, p] of Object.entries(a.d.parts ?? {})) { const d = Math.hypot(lx - p.x, ly - p.y); if (d < p.r + 4 && p.r < best) { best = p.r; hit.part = k; } }
      if (!hit.part) for (const m of a.d.marks) if (m.part && near(m, lx, ly, 7 / Math.min(1, this.cam.s))) hit.part = m.part; const kid = hit.part?.split('.')[0]; if (kid && this.board.node(kid) && kid !== n.id) hit.id = kid; return hit;
    }
  }

  // ---- drawing
  private loop(now: number) { this.raf = requestAnimationFrame(this.loop); this.frameAt(now); }
  private last = 0;
  frameAt(now: number) {
    const dt = Math.min(0.1, (now - this.last) / 1000); if (this.camMs) { const k = (now - this.camT) / this.camMs; if (k >= 1) { this.cam = { ...this.goal }; this.camMs = 0; } else { const e = ease(k), a = this.camFrom, b = this.goal; const s = Math.exp(Math.log(a.s) + (Math.log(b.s) - Math.log(a.s)) * e); const u = Math.abs(b.s - a.s) < 1e-3 ? e : (1 / s - 1 / a.s) / (1 / b.s - 1 / a.s); this.cam = { s, x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }; } this.dirty = true; }
    let busy = false; for (const a of this.actors.values()) { if (a.playing && !this.frozen) { a.at += dt * a.rate; if (a.at >= a.end) { if (a.d.loop) a.at = 0; else { a.playing = false; if (a.end >= (a.d.dur ?? 0)) a.at = Infinity; else a.at = a.end; a.settled = false; } } else a.settled = false; } if (!a.settled) busy = true; }
    const was = this.last; this.last = now; if (!busy && !this.dirty) return; this.dirty = false; if (was && now - was < 200) { this.stats.frames.push(now - was); if (this.stats.frames.length > 1200) this.stats.frames.splice(0, 600); }
    const t = performance.now(); this.render(this.canvas.getContext('2d')!, this.w, this.h, this.canvas.width / this.w, now); this.stats.paint.push(performance.now() - t); if (this.stats.paint.length > 1200) this.stats.paint.splice(0, 600); this.onFrame?.();
  }
  private render(c: CanvasRenderingContext2D, W: number, H: number, dpr: number, now: number) {
    const pal = PALETTE[this.theme], { x, y, s } = this.cam; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalAlpha = 1; c.fillStyle = pal.bg; c.fillRect(0, 0, W, H); const X0 = W / 2 - x * s, Y0 = H / 2 - y * s; const set = (ox: number, oy: number, k = 1) => c.setTransform(dpr * s * k, 0, 0, dpr * s * k, dpr * (X0 + ox * s), dpr * (Y0 + oy * s));
    const rel = this.board.relations(); for (const r of rel) this.connector(c, r, set, pal); if (rel.length) for (const n of this.board.roots()) { const q = this.board.box(n.id); if (!q || !this.actors.has(n.id)) continue; set(q.x, q.y); c.fillStyle = pal.bg; c.fillRect(2, 2, q.w - 4, q.h - 4); } for (const r of rel) if (r.label) this.connector(c, r, set, pal, true);
    for (const t of this.board.topics()) { if (!t.title) continue; const mine = this.board.roots().filter(n => n.topic === t.id && n.pos); if (!mine.length) { /* a new subject shows its name before its first drawing; one that was cleared does not */ if (t.id !== this.board.view.topic || [...this.board.state].some(([k, v]) => k[0] === 'n' && v?.gone && v.topic === t.id && !v.hidden) && this.board.roots().length) continue; } const top = mine.length ? Math.min(...mine.map(n => n.pos!.y)) : 0, { lines, sz } = this.heading(t, s); /* half a heading at the edge says nothing */ const hx = X0 + this.headX(t) * s, hy = Y0 + (top - 34 - ((lines.length - 1) * 1.12 + 0.75) * sz) * s; if (!this.camMs && (hy < -2 || hx < -2)) continue; set(this.headX(t), top - 34); c.globalAlpha = this.only && t.id !== this.board.view.topic && !mine.some(n => this.only!.has(n.id)) ? 0.1 : 0.92; c.fillStyle = pal.ink; c.font = `560 ${sz}px ${FONT}`; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; lines.forEach((w, i) => c.fillText(w, 0, (i - lines.length + 1) * sz * 1.12)); c.globalAlpha = 1; }
    for (const a of [...this.actors.values()]) {
      const n = this.board.node(a.id); const k = Math.min(1, (now - a.t0) / a.ms); const p = this.at(a, now); if (a.gone && k >= 1) { this.actors.delete(a.id); continue; }
      const sx = X0 + p.x * s, sy = Y0 + p.y * s, dw = a.d.w * s, dh = a.d.h * s; const off = !a.gone && (sx + dw * 1.1 + 40 < 0 || sy + dh + 60 < 0 || sx > W + 40 || sy > H + 40);
      if (!a.settled) { const t = a.at; let d = a.d; if (!a.gone && n) { const ty = typeOf(n.type)!; if (Number.isFinite(t) && a.d.dur && !off) d = this.board.drawing(a.id, t, a.view); else if (a.view.yaw !== undefined) d = this.board.drawing(a.id, t, a.view); if (ty.tween && a.fromOut && k < 1) { const e = this.board.evaluate(a.id)!, o: any = { ...e.out }; for (const q of Object.keys(o)) if (typeof o[q] === 'number' && typeof a.fromOut[q] === 'number' && q !== 'points') o[q] = a.fromOut[q] + (o[q] - a.fromOut[q]) * ease(k); const g = ty.draw!({ id: a.id, label: n.label, p: e.p, out: o, t: Infinity, kids: [], ghosts: [], view: a.view, get: () => undefined }); d = g; a.shown = g.marks; } } if (!(typeOf(n?.type ?? '')?.tween && a.fromOut && k < 1)) a.shown = blend(a.from, d.marks, k, a.intro); if (d !== a.d && !a.gone) a.d = { ...a.d, marks: d.marks, handles: d.handles, parts: d.parts }; if (k >= 1 && !a.playing) { a.settled = true; a.from = new Map(); a.fromOut = undefined; } }
      if (off) continue; const ds = this.board.view.asking && !n?.pinned ? 1 : 1; set(p.x, p.y, p.k); paint(c, this.camMs ? sized(a.shown, this.grown(a, this.goal.s), this.grown(a, this.camFrom.s), ease(Math.min(1, (now - this.camT) / this.camMs))) : sized(a.shown, this.grown(a, s)), this.theme, s * p.k, ds); if (n) this.chrome(c, n, a, p, set, pal, now); if (this.only && !this.only.has(a.id) && (sx < 0 || sy < 0 || sx + dw > W || sy + dh > H)) { set(p.x, p.y, p.k); c.globalAlpha = 0.9; c.fillStyle = pal.bg; c.fillRect(-12, -12, a.d.w + 24, a.d.h + 24); c.globalAlpha = 1; }
    }
    if (this.ink.length) { set(0, 0); c.lineCap = c.lineJoin = 'round'; for (const l of this.ink) { c.strokeStyle = (pal as any)[l.c] ?? pal.yellow; c.lineWidth = 3; c.beginPath(); for (let i = 0; i < l.p.length; i += 2) i ? c.lineTo(l.p[i], l.p[i + 1]) : c.moveTo(l.p[i], l.p[i + 1]); c.stroke(); } }
  }
  private chrome(c: CanvasRenderingContext2D, n: Node, a: Actor, p: { x: number; y: number; k: number }, set: (x: number, y: number, k?: number) => void, pal: Record<string, string>, now: number) {
    const s = this.cam.s; set(p.x, p.y, p.k); const u = 1 / (s * p.k); const ring = (h: { part?: string; color?: string }, id?: Id) => { let ms_: Mark[] = []; const key = id ? (h.part ? `${id}.${h.part}` : id) : h.part; let r: number[]; if (!key) r = [0, 0, a.d.w, a.d.h]; else { const q = a.d.parts?.[key]; const ms = a.d.marks.filter(m => m.part === key || (id && !h.part && m.part?.startsWith(id + '.'))); ms_ = ms; if (ms.length) { r = bounds(ms.map(m => ({ ...m, lod: undefined, clip: undefined }) as Mark)); const q = ms.find(m => m.clip)?.clip; if (q) r = [Math.max(r[0], q[0]), Math.max(r[1], q[1]), Math.min(r[2], q[0] + q[2]), Math.min(r[3], q[1] + q[3])]; if (r[2] <= r[0] || r[3] <= r[1]) return; } else if (q) r = [q.x - q.r, q.y - q.r, q.x + q.r, q.y + q.r]; else return; } const lines = ms_.filter(m => m.t !== 'text'); const glow = lines.length > 0 && lines.every(m => m.t === 'path' && !m.close && !m.fill && m.p.length >= 4) && r[2] - r[0] > 40 && r[3] - r[1] > 40; c.strokeStyle = pal[h.color ?? 'yellow'] ?? pal.yellow; c.lineWidth = Math.max(2.6, 2.6 * u); const pad = 7 + 2 * Math.sin(now / 400) * 0; const hk = `${n.id}/${id ?? ''}/${h.part ?? ''}/${h.color ?? ''}`; const since = this.lit.get(hk) ?? now; this.lit.set(hk, since); const old = now - since > 14000 ? 0.35 : 1; if (old === 1 && !this.dimming) this.dimming = window.setTimeout(() => { this.dimming = 0; this.dirty = true; }, 14100 - (now - since)); /* a slanting line or a curve is lit along its length: a box would cover all that lies beside it */ if (glow) { paint(c, lines.map(m => ({ ...m, stroke: h.color ?? 'yellow', w: ((m as any).w ?? 2) + 13, head: 0, tail: 0, dash: undefined, o: 0.3 * old }) as Mark), this.theme, s * p.k, 1); return; } c.globalAlpha = 0.95 * old; c.beginPath(); c.roundRect(r[0] - pad, r[1] - pad, r[2] - r[0] + 2 * pad, r[3] - r[1] + 2 * pad, Math.min(14, (r[3] - r[1]) / 2 + pad)); c.stroke(); c.globalAlpha = 0.1 * old; c.fillStyle = pal[h.color ?? 'yellow'] ?? pal.yellow; c.fill(); c.globalAlpha = 1; };
    /* a ring may give an open question away */ if (!this.board.view.asking) { for (const h of n.hl ?? []) ring(h); for (const k of this.board.childrenOf(n.id)) for (const h of k.hl ?? []) ring(h, k.id); }
    if (this.selected === n.id) { c.strokeStyle = pal.blue; c.lineWidth = 1.4 * u; c.globalAlpha = 0.8; c.beginPath(); c.roundRect(-4, -4, a.d.w / (n.collapsed ? 0.4 : 1) + 8, a.d.h / (n.collapsed ? 0.4 : 1) + 8, 10); c.stroke(); c.globalAlpha = 1; }
    if (n.pinned) { set(p.x + a.d.w - 10, p.y + 10); c.fillStyle = pal.yellow; c.beginPath(); c.arc(0, 0, 4 / s, 0, 6.3); c.fill(); }
    if (a.d.dur && !n.collapsed && a.d.w * s > 150) { const over = this.hover?.root === n.id; if (a.playing || over || Number.isFinite(a.at)) { set(p.x, p.y + a.d.h + 14 / s, 1 / s); const w = a.d.w * s; const f = Math.min(1, a.at / a.d.dur); c.globalAlpha = over ? 1 : 0.45; c.fillStyle = pal.dim; c.beginPath(); if (a.playing) { c.rect(12, -5, 3.5, 10); c.rect(18.5, -5, 3.5, 10); } else { c.moveTo(12, -6); c.lineTo(22, 0); c.lineTo(12, 6); } c.fill(); c.strokeStyle = pal.faint; c.lineWidth = 3; c.lineCap = 'round'; c.beginPath(); c.moveTo(34, 0); c.lineTo(w - 10, 0); c.stroke(); c.strokeStyle = pal.dim; c.beginPath(); c.moveTo(34, 0); c.lineTo(34 + (w - 44) * f, 0); c.stroke(); if (over) { c.fillStyle = pal.ink; c.beginPath(); c.arc(34 + (w - 44) * f, 0, 5, 0, 6.3); c.fill(); } c.globalAlpha = 1; } }
  }
  /** Words too small for this screen take the room there is. An image of the board is not a screen. */
  private grown(a: Actor, s: number) { return this.plainText || a.gone ? NONE : grow({ w: a.d.w / (a.k || 1), h: a.d.h / (a.k || 1), marks: a.d.marks }, s * a.k, this.need); } private plainText = false;
  private connector(c: CanvasRenderingContext2D, r: { from: Id; to: Id; kind: string; label?: string }, set: (x: number, y: number) => void, pal: Record<string, string>, words = false) {
    const ra = this.board.rootOf(r.from), rb = this.board.rootOf(r.to); if (!ra || !rb || ra === rb) return; const a = this.board.box(ra.id), b = this.board.box(rb.id); if (!a || !b) return; const gx = Math.max(b.x - a.x - a.w, a.x - b.x - b.w), gy = Math.max(b.y - a.y - a.h, a.y - b.y - b.h); let p: number[]; if (gx >= gy) { const L = a.x < b.x, y0 = Math.max(a.y, b.y), y1 = Math.min(a.y + a.h, b.y + b.h); const m = y1 - y0 > 30 ? (y0 + y1) / 2 : undefined; p = L ? [a.x + a.w, m ?? a.y + a.h / 2, b.x, m ?? b.y + b.h / 2] : [a.x, m ?? a.y + a.h / 2, b.x + b.w, m ?? b.y + b.h / 2]; } else { const U = a.y < b.y, x0 = Math.max(a.x, b.x), x1 = Math.min(a.x + a.w, b.x + b.w); const m = x1 - x0 > 30 ? (x0 + x1) / 2 : undefined; p = U ? [m ?? a.x + a.w / 2, a.y + a.h, m ?? b.x + b.w / 2, b.y] : [m ?? a.x + a.w / 2, a.y, m ?? b.x + b.w / 2, b.y + b.h]; }
    const hz = gx >= gy; { const L = Math.hypot(p[2] - p[0], p[3] - p[1]), g = Math.min(8, L * 0.1) * Math.sign(hz ? p[2] - p[0] : p[3] - p[1]); if (hz) { p[0] += g; p[2] -= g; } else { p[1] += g; p[3] -= g; } } const d = hz ? (p[2] - p[0]) / 2 : (p[3] - p[1]) / 2; set(0, 0); if (!words) { c.strokeStyle = c.fillStyle = pal.ink; c.globalAlpha = 0.75; c.lineWidth = Math.max(2.4, 1.4 / this.cam.s); c.lineCap = 'butt'; c.beginPath(); c.moveTo(p[0], p[1]); hz ? c.bezierCurveTo(p[0] + d, p[1], p[2] - d, p[3], p[2], p[3]) : c.bezierCurveTo(p[0], p[1] + d, p[2], p[3] - d, p[2], p[3]); c.stroke(); const q = Math.sign(d) || 1; c.beginPath(); c.moveTo(p[2] + (hz ? 3 * q : 0), p[3] + (hz ? 0 : 3 * q)); for (const k of [1, -1]) c.lineTo(p[2] - (hz ? 11 * q : 7 * k), p[3] - (hz ? 7 * k : 11 * q)); c.closePath(); c.fill(); c.globalAlpha = 1; return; }
    /* what is written on the arrow is part of the statement: it is folded to the gap, never left out */ if (!r.label) return; c.font = `500 15px ${FONT}`; const room = Math.max(84, hz ? Math.abs(p[2] - p[0]) + 24 : 220), L: string[] = []; for (const w of r.label.split(' ')) { const t = L.length ? `${L[L.length - 1]} ${w}` : w; if (L.length && c.measureText(t).width <= room) L[L.length - 1] = t; else L.push(w); }
    const mx = (p[0] + p[2]) / 2 + (hz ? 0 : 12), my = (p[1] + p[3]) / 2, up = hz ? Math.min(L.length, Math.ceil(L.length / 2)) : 0; c.textAlign = hz ? 'center' : 'left'; c.textBaseline = 'alphabetic'; c.lineJoin = 'round'; c.lineWidth = 5; c.strokeStyle = pal.bg; c.fillStyle = pal.ink; c.globalAlpha = 1; L.forEach((t, i) => { const y = hz ? (i < up ? my - 14 - (up - 1 - i) * 18 : my + 25 + (i - up) * 18) : my + 5 + (i - (L.length - 1) / 2) * 18; c.strokeText(t, mx, y); c.fillText(t, mx, y); });
  }
  /** Renders the whole board, or one object, to an image. */
  async snapshot(ids?: Id[], scale = 2): Promise<Blob> { const r = this.region(ids ?? this.board.roots().map(n => n.id)) ?? [0, 0, 800, 500]; const w = r[2] - r[0] + 80, top = ids ? 26 : 100, h = r[3] - r[1] + top + 40; const k = Math.min(scale, 8000 / Math.max(w, h)); const cv = document.createElement('canvas'); cv.width = w * k; cv.height = h * k; const cam = this.cam; this.cam = { s: 1, x: r[0] - 40 + w / 2, y: r[1] - top + h / 2 }; const sel = this.selected; this.selected = undefined; this.plainText = true; try { this.render(cv.getContext('2d')!, w, h, k, performance.now() + 1e5); } finally { this.plainText = false; this.cam = cam; this.selected = sel; this.dirty = true; } return new Promise((ok, no) => cv.toBlob(b => (b ? ok(b) : no(new Error('export failed'))))); }
}
const NONE = new Map<string, never>();
function near(m: Mark, x: number, y: number, g: number): boolean {
  if (m.clip && (x < m.clip[0] || y < m.clip[1] || x > m.clip[0] + m.clip[2] || y > m.clip[1] + m.clip[3])) return false;
  if (m.t === 'path') { const p = m.p; if (p.length > 700) return false; if (m.close && m.fill) { let i = false; for (let a = 0, b = p.length - 2; a < p.length; b = a, a += 2) if (p[a + 1] > y !== p[b + 1] > y && x < ((p[b] - p[a]) * (y - p[a + 1])) / (p[b + 1] - p[a + 1]) + p[a]) i = !i; if (i) return true; } for (let i = 2; i < p.length; i += 2) { const dx = p[i] - p[i - 2], dy = p[i + 1] - p[i - 1], L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, ((x - p[i - 2]) * dx + (y - p[i - 1]) * dy) / L)) : 0; if (Math.hypot(x - p[i - 2] - t * dx, y - p[i - 1] - t * dy) < g) return true; } return false; }
  const [a, b, c, d] = bounds([{ ...m, clip: undefined, lod: undefined } as Mark]); return x > a - g && x < c + g && y > b - g && y < d + g;
}
