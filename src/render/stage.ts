import type { Board } from '../core/board.ts';
import type { Entry, Id, Node } from '../core/ir.ts';
import { bounds, type Drawing, type Handle, type Mark } from '../core/marks.ts';
import { typeOf } from '../core/types.ts';
import { blend, ease, type Shown } from './blend.ts';
import { paint } from './paint.ts';
import { FONT, PALETTE, type Theme } from './theme.ts';

interface Actor {
  id: Id; from: Map<string, Mark>; d: Drawing; key: string; t0: number; ms: number; intro: boolean; x: number; y: number; fx: number; fy: number; k: number; fk: number; gone?: boolean; type: string; /** what it was before it left, in case it comes straight back: a sentence revised while it is being spoken removes and redraws */ was?: { d: Drawing; playing: boolean };
  /** parts that the last change touched */ news?: string[];
  /** play clock, in seconds of the object's own time */ at: number; playing: boolean; rate: number; end: number; playSeq: number; shown: Shown[]; view: { yaw?: number; pitch?: number }; fromOut?: any; settled: boolean;
}
export interface Hit { id: Id; root: Id; part?: string; handle?: Handle; x: number; y: number; scrub?: number; toggle?: boolean }
interface Cam { x: number; y: number; s: number }
const TALL = 44;

export class Stage {
  cam: Cam = { x: 380, y: 250, s: 1 }; private goal: Cam = { ...this.cam }; private camFrom: Cam = { ...this.cam }; private camT = 0; private camMs = 0;
  theme: Theme = 'dark'; hover?: Hit; selected?: Id; frozen = false; reduced = false; /** let the camera follow changes */ auto = true; insets = { top: 24, bottom: 110, left: 28, right: 28 };
  private actors = new Map<Id, Actor>(); private dirty = true; private touchedAt = -1e9; private focusSeq = 0; private recent: Id[] = []; /** on a small screen: what the view was framed for; neighbours cut off by the edge step back */ private only?: Set<Id>; private raf = 0; ink: { p: number[]; c: string }[] = [];
  /** frame statistics for the performance panel and benchmarks */ stats = { frames: [] as number[], paint: [] as number[] };
  onFrame?: () => void;
  constructor(readonly canvas: HTMLCanvasElement, public board: Board) { this.resize(); this.loop = this.loop.bind(this); this.raf = requestAnimationFrame(this.loop); }
  destroy() { cancelAnimationFrame(this.raf); }
  /** Too narrow for a landscape board: phones, and tablets held upright. */ get small() { return this.w <= 640 || this.h > this.w * 1.15; }
  get w() { return this.canvas.clientWidth || innerWidth; } get h() { return this.canvas.clientHeight || innerHeight; }
  resize() { const r = Math.min(3, devicePixelRatio || 1); this.canvas.width = Math.round(this.w * r); this.canvas.height = Math.round(this.h * r); this.dirty = true; }
  invalidate() { this.dirty = true; }
  setBoard(b: Board) { this.board = b; this.actors.clear(); this.sync(undefined, true); this.fitAll(true); }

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
    if (e?.ops.some(o => o.op === 'highlight')) this.lit.clear(); this.dirty = true; if (changed.length) this.recent = [...new Set([...changed, ...this.recent])].filter(i => this.board.node(i)).slice(0, 12); if (!instant && e && this.auto) { this.direct(e, changed); this.settle(e); }
  }
  private lastOut = new Map<Id, any>(); private lit = new Map<string, number>(); private dimming = 0; held?: Id;
  private at(a: Actor, now: number) { const k = ease((now - a.t0) / Math.min(a.ms, 700)); return { x: a.fx + (a.x - a.fx) * k, y: a.fy + (a.y - a.fy) * k, k: a.fk + (a.k - a.fk) * k }; }

  // ---- camera
  private region(ids: Id[]): [number, number, number, number] | undefined { let r: [number, number, number, number] | undefined; for (const id of ids) { const b = this.board.box(id); if (!b) continue; r = r ? [Math.min(r[0], b.x), Math.min(r[1], b.y), Math.max(r[2], b.x + b.w), Math.max(r[3], b.y + b.h)] : [b.x, b.y, b.x + b.w, b.y + b.h]; } return r; }
  private lot: { said?: string; ids: Id[] } = { ids: [] };
  /** Moves only when it must: if what changed is already readable on screen, the camera stays still. */
  private direct(e: Entry, changed: Id[]) {
    const f = this.board.view.focus; if (f && f.seq !== this.focusSeq && f.seq >= e.rev) { this.focusSeq = f.seq; this.focus(f.ids, f.part, e.by === 'planner'); return; }
    if (performance.now() - this.touchedAt < 5000 || this.frozen) return;
    const ids = changed.filter(i => this.board.node(i)); if (!ids.length) return; const near = ids.flatMap(i => { const n = this.board.node(i)!; return n.near && this.board.node(n.near.id) ? [this.board.rootOf(n.near.id)!.id] : []; });
    /* One sentence can bring several drawings, one after the other: judge by all of them, or the last small one takes the view away from the main one. */
    if (!e.said || this.lot.said !== e.said) this.lot = { said: e.said, ids: [] }; this.lot.ids = [...new Set([...this.lot.ids.filter(i => this.board.node(i)), ...ids])]; const lot = this.lot.ids.map(i => this.board.rootOf(i)!.id), main = lot.find(i => !/^(?:equation|value|text)$/.test(this.board.node(i)!.type)); const both = this.headed(this.region(lot)!), wideLot = this.frame(both); let keep = main ? [main] : ids; if (wideLot.s < 0.6) for (const i of [...new Set([...e.changes.filter(c => c[0][0] === 'n' && !c[1]).map(c => this.board.rootOf(c[0].slice(2))?.id), ...ids])]) if (i && !keep.includes(i) && this.board.node(i) && this.frame(this.headed(this.region([...keep, i])!)).s >= 0.55) keep = [...keep, i]; const need = wideLot.s >= 0.6 ? both : this.headed(this.region(keep)!); const s = this.goal.s; const all = this.topicArea(); const whole = all && this.frame(all);
    // While everything in this topic fits comfortably, show all of it; after that, keep still or go to what changed.
    if (whole && whole.s >= (this.h < 620 ? 0.8 : 0.72) && e.changes.some(c => c[0][0] === 'n' && !c[1])) { this.fly(whole); return; } if (s > 0.5 && s < 1.7 && this.visible(need, this.goal)) return;
    const wide = this.headed(this.region([...new Set([...ids, ...near])])!); const c = this.frame(wide); const all4 = this.frame(need); if (c.s >= 0.62 && this.visible(need, c)) return this.fly(c);
    // On a phone, several changed things may only fit when none can be read. Then go to the one the sentence was about.
    const first = ids.length > 1 && all4.s < 0.45 ? e.ops.map(o => this.board.rootOf((o as any).id ?? '')?.id).find(i => i && ids.includes(i)) : undefined; this.fly(first ? this.frame(this.region([first])!) : all4);
  }
  /** Nothing of the lecture may be left on screen after an undo or a removal, or the layout may have moved the newest drawing away. Then go to where the lecture is. */
  private settle(e: Entry) {
    if (this.frozen || performance.now() - this.touchedAt < 5000 && e.kind === 'tx' || e.kind === 'tx' && !e.changes.some(c => c[0][0] === 'n' && JSON.stringify((c[1] as any)?.props) !== JSON.stringify((c[2] as any)?.props))) return; if (e.kind === 'undo' && e.changes.some(c => c[0][0] === 'n' && c[1] && !c[2])) return this.home(); const all = this.board.roots().filter(n => n.topic === this.board.view.topic); if (!all.length) { const t = this.board.topics().find(x => x.id === this.board.view.topic); if (e.kind !== 'tx' && t?.title) this.fly(this.frame([t.x, -76, t.x + 640, 380])); return; }
    const seen = (id: Id) => { const b = this.board.box(id); if (!b) return false; const X = (v: number) => (v - this.goal.x) * this.goal.s + this.w / 2, Y = (v: number) => (v - this.goal.y) * this.goal.s + this.h / 2; const w = Math.min(this.w, X(b.x + b.w)) - Math.max(0, X(b.x)), h = Math.min(this.h, Y(b.y + b.h)) - Math.max(0, Y(b.y)); return w > 0 && h > 0 && w * h > 0.45 * Math.min(b.w * b.h * this.goal.s ** 2, this.w * this.h * 0.8); };
    const last = this.recent.find(i => all.some(n => n.id === i)); if (last ? seen(last) : all.some(n => seen(n.id))) return; this.home();
  }
  /** The view a person joining now should get: all of the current topic if it can be read, otherwise the newest part of it. */
  home(instant = false) {
    const all = this.topicArea(); if (!all) return this.fitAll(instant); let c = this.frame(all); if (c.s < 0.6) { const T = this.board.roots().filter(n => n.topic === this.board.view.topic); const ids = [...this.recent.filter(i => T.some(n => n.id === i)), ...T.sort((a, b) => b.rev - a.rev).map(n => n.id)]; c = this.frame(this.headed(this.region([ids[0]])!)); for (const i of [...new Set(ids)].slice(1, 5)) { const d = this.frame(this.headed(this.region([ids[0], i])!)); if (d.s < 0.62) break; c = d; } }
    if (instant) { this.aim(c); this.cam = { ...c }; this.goal = c; this.camMs = 0; this.dirty = true; } else this.fly(c);
  }
  /** Shows what someone else is looking at. A small upright screen cannot show a wide view legibly, so it gets the drawing being talked about instead. */
  follow(r: [number, number, number, number], ms?: number) {
    this.only = undefined; if (!this.small) return this.look(r, ms); const on = this.board.roots().filter(n => { const b = this.board.box(n.id); if (!b) return false; const w = Math.min(r[2], b.x + b.w) - Math.max(r[0], b.x), h = Math.min(r[3], b.y + b.h) - Math.max(r[1], b.y); return w > 0 && h > 0 && w * h > 0.4 * Math.min(b.w * b.h, (r[2] - r[0]) * (r[3] - r[1])); }).map(n => n.id); if (!on.length) return this.look(r, ms);
    const ids = [...this.recent.filter(i => on.includes(i)), ...on.sort((a, b) => this.board.node(b)!.rev - this.board.node(a)!.rev)]; let take = 1, c = this.frame(this.region([ids[0]])!, 1.6); for (let k = 2; k <= on.length; k++) { const d = this.frame(this.region([...new Set(ids)].slice(0, k))!, 1.6); if (d.s < Math.min(0.62, c.s * 0.9)) break; c = d; take = k; } this.only = new Set([...new Set(ids)].slice(0, take)); this.dirty = true; if (c.s < 0.62) c = this.near(ids[0], c); if (Math.abs(c.s - this.goal.s) + Math.hypot(c.x - this.goal.x, c.y - this.goal.y) > 0.5) this.fly(c, ms);
  }
  /** One drawing is too large to be read whole on this screen: go to the part that changed last, with what surrounds it. */
  private near(id: Id, c: Cam): Cam {
    const a = this.actors.get(id), b = this.board.box(id), ps = this.board.drawing(id).parts ?? {}; const on = (a?.news ?? []).map(k => ps[k]).filter(Boolean); if (!b || !on.length || a!.k !== 1) return c; let r = [Infinity, Infinity, -Infinity, -Infinity]; for (const p of on) r = [Math.min(r[0], b.x + p.x - p.r), Math.min(r[1], b.y + p.y - p.r), Math.max(r[2], b.x + p.x + p.r), Math.max(r[3], b.y + p.y + p.r)]; const f = this.frame(r, 0.85); if (f.s <= c.s * 1.1) return c;
    const u = this.usable(), hw = u.w / 2 / f.s - 10, hh = u.h / 2 / f.s - 10; const mid = (v: number, lo: number, hi: number, h: number) => (hi - lo < 2 * h ? (lo + hi) / 2 : Math.max(lo + h, Math.min(hi - h, v))); const cx = mid((r[0] + r[2]) / 2, b.x, b.x + b.w, hw), cy = mid((r[1] + r[3]) / 2, b.y, b.y + b.h, hh); return { s: f.s, x: cx + (this.w / 2 - (u.x + u.w / 2)) / f.s, y: cy + (this.h / 2 - (u.y + u.h / 2)) / f.s };
  }
  /** Takes in the title when the region starts at the top of the topic. */
  private headed(r: [number, number, number, number]): [number, number, number, number] { const T = this.board.view.topic, t = this.board.topics().find(x => x.id === T); if (!t?.title) return r; const top = Math.min(...this.board.roots().filter(n => n.topic === T && n.pos).map(n => n.pos!.y)); return r[1] > top + 4 || r[0] > t.x + 60 ? r : [Math.min(r[0], t.x), r[1] - 76, Math.max(r[2], t.x + t.title.length * 19), r[3]]; }
  private usable() { const i = this.insets; return { x: i.left, y: i.top, w: Math.max(80, this.w - i.left - i.right), h: Math.max(80, this.h - i.top - i.bottom) }; }
  private visible(r: number[], c: Cam) { const u = this.usable(); const X = (v: number) => (v - c.x) * c.s + this.w / 2, Y = (v: number) => (v - c.y) * c.s + this.h / 2; return X(r[0]) >= u.x - 6 && X(r[2]) <= u.x + u.w + 6 && Y(r[1]) >= u.y - 6 && Y(r[3]) <= u.y + u.h + 6; }
  /** Everything under the current topic, with its title. */
  private topicArea() { const t = this.board.view.topic; const r = this.region(this.board.roots().filter(n => n.topic === t).map(n => n.id)); return r && this.headed(r); }
  private frame(r: number[], max = 1.35): Cam { const u = this.usable(); const s = Math.min(max, Math.max(0.05, Math.min(u.w / (r[2] - r[0] + 40), u.h / (r[3] - r[1] + 40)))); return { s, x: (r[0] + r[2]) / 2 + (this.w / 2 - (u.x + u.w / 2)) / s, y: (r[1] + r[3]) / 2 + (this.h / 2 - (u.y + u.h / 2)) / s }; }
  /** What the view is for. A neighbour of which only a slice would show steps back, so nothing looks cut off by mistake. */
  private aim(c: Cam) { if (this.small) return; const share = (id: Id) => { const b = this.board.box(id); if (!b) return 0; const X = (v: number) => (v - c.x) * c.s + this.w / 2, Y = (v: number) => (v - c.y) * c.s + this.h / 2; const w = Math.min(this.w, X(b.x + b.w)) - Math.max(0, X(b.x)), h = Math.min(this.h, Y(b.y + b.h)) - Math.max(0, Y(b.y)); return w <= 0 || h <= 0 ? 0 : Math.max((w * h) / (b.w * b.h * c.s ** 2), (w * h) / (this.w * this.h) / 0.45); }; const all = this.board.roots().map(n => [n.id, share(n.id)] as const); this.only = all.some(x => x[1] >= 0.75) ? new Set(all.filter(x => x[1] >= 0.75).map(x => x[0])) : undefined; }
  fly(c: Cam, ms?: number) { this.aim(c); this.camFrom = { ...this.cam }; this.goal = c; this.camT = performance.now(); const d = Math.hypot(c.x - this.cam.x, c.y - this.cam.y) * Math.min(c.s, this.cam.s) + 500 * Math.abs(Math.log(c.s / this.cam.s)); this.camMs = this.reduced ? 1 : ms ?? Math.min(1400, 450 + d * 0.5); this.dirty = true; }
  focus(ids: Id[], part?: string, gently = false) {
    const roots = [...new Set(ids.map(i => this.board.rootOf(i)?.id).filter(Boolean))] as Id[]; if (!roots.length) return; const r = this.region(roots)!; const b = this.board.box(roots[0])!; const q = part && this.board.drawing(roots[0]).parts?.[part];
    if (q) { const u = this.usable(); const s = Math.min(gently ? Math.max(1.6, Math.min(3, this.goal.s * 1.5)) : 6, (Math.min(u.w, u.h) * 0.4) / q.r); const X = b.x + q.x, Y = b.y + q.y; this.fly({ s, x: X, y: Y + (this.insets.bottom - this.insets.top) / 2 / s }, 1300); } else { const q = this.frame(r, 1.6), t = this.frame(this.headed(r), 1.6); this.fly(t.s >= q.s * 0.6 ? t : q); }
  }
  fitAll(instant = false) { this.only = undefined; const r = this.region(this.board.roots().map(n => n.id)); if (!r) return; if (this.board.topics().some(t => t.title)) r[1] -= 76; const c = this.frame(r, 1.2); if (instant) { this.cam = { ...c }; this.goal = c; this.camMs = 0; this.dirty = true; } else this.fly(c); }
  userCamera(c: Partial<Cam>) { this.only = undefined; this.touchedAt = performance.now(); this.camMs = 0; Object.assign(this.cam, c); this.goal = { ...this.cam }; this.dirty = true; }
  /** The part of the board on screen, and moving to a part someone else is looking at. */
  get region4(): [number, number, number, number] { const c = this.goal; return [c.x - this.w / 2 / c.s, c.y - this.h / 2 / c.s, c.x + this.w / 2 / c.s, c.y + this.h / 2 / c.s].map(v => +v.toFixed(1)) as any; }
  look(r: [number, number, number, number], ms?: number) { /* an open side panel covers part of the board */ const side = this.insets.right > 200 ? this.insets.right - 20 : 0; const s = Math.min((this.w - side) / Math.max(1, r[2] - r[0]), this.h / Math.max(1, r[3] - r[1])); this.fly({ s, x: (r[0] + r[2]) / 2 + side / 2 / s, y: (r[1] + r[3]) / 2 }, ms); }
  /** After the free area of the window has changed. */
  reveal() { const all = this.topicArea(); if (!all || !this.auto || this.visible(all, this.goal)) return; const c = this.frame(all); if (c.s >= 0.55) this.fly(c); }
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
    const rel = this.board.relations(); for (const r of rel) this.connector(c, r, set, pal); if (rel.length) for (const n of this.board.roots()) { const q = this.board.box(n.id); if (!q || !this.actors.has(n.id)) continue; set(q.x, q.y); c.fillStyle = pal.bg; c.fillRect(2, 2, q.w - 4, q.h - 4); }
    for (const t of this.board.topics()) { if (!t.title) continue; const mine = this.board.roots().filter(n => n.topic === t.id && n.pos); if (!mine.length) { if (t.id !== this.board.view.topic) continue; } const top = mine.length ? Math.min(...mine.map(n => n.pos!.y)) : 0, wide = Math.max(560, ...mine.map(n => { const q = this.board.box(n.id)!; return q.x + q.w - t.x; })), sz = Math.max(34, Math.min(90, 20 / s, (wide / t.title.length) * 1.8)); set(t.x, top - 34); c.globalAlpha = this.only && t.id !== this.board.view.topic && !mine.some(n => this.only!.has(n.id)) ? 0.1 : 0.92; c.fillStyle = pal.ink; c.font = `560 ${sz}px ${FONT}`; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillText(t.title, 0, 0); c.globalAlpha = 1; }
    for (const a of [...this.actors.values()]) {
      const n = this.board.node(a.id); const k = Math.min(1, (now - a.t0) / a.ms); const p = this.at(a, now); if (a.gone && k >= 1) { this.actors.delete(a.id); continue; }
      const sx = X0 + p.x * s, sy = Y0 + p.y * s, dw = a.d.w * s, dh = a.d.h * s; const off = !a.gone && (sx + dw * 1.1 + 40 < 0 || sy + dh + 60 < 0 || sx > W + 40 || sy > H + 40);
      if (!a.settled) { const t = a.at; let d = a.d; if (!a.gone && n) { const ty = typeOf(n.type)!; if (Number.isFinite(t) && a.d.dur && !off) d = this.board.drawing(a.id, t, a.view); else if (a.view.yaw !== undefined) d = this.board.drawing(a.id, t, a.view); if (ty.tween && a.fromOut && k < 1) { const e = this.board.evaluate(a.id)!, o: any = { ...e.out }; for (const q of Object.keys(o)) if (typeof o[q] === 'number' && typeof a.fromOut[q] === 'number' && q !== 'points') o[q] = a.fromOut[q] + (o[q] - a.fromOut[q]) * ease(k); const g = ty.draw!({ id: a.id, label: n.label, p: e.p, out: o, t: Infinity, kids: [], ghosts: [], view: a.view, get: () => undefined }); d = g; a.shown = g.marks; } } if (!(typeOf(n?.type ?? '')?.tween && a.fromOut && k < 1)) a.shown = blend(a.from, d.marks, k, a.intro); if (d !== a.d && !a.gone) a.d = { ...a.d, marks: d.marks, handles: d.handles, parts: d.parts }; if (k >= 1 && !a.playing) { a.settled = true; a.from = new Map(); a.fromOut = undefined; } }
      if (off) continue; const ds = this.board.view.asking && !n?.pinned ? 1 : 1; set(p.x, p.y, p.k); paint(c, a.shown, this.theme, s * p.k, ds); if (n) this.chrome(c, n, a, p, set, pal, now); if (this.only && !this.only.has(a.id) && (sx < 0 || sy < 0 || sx + dw > W || sy + dh > H)) { set(p.x, p.y, p.k); c.globalAlpha = 0.9; c.fillStyle = pal.bg; c.fillRect(-12, -12, a.d.w + 24, a.d.h + 24); c.globalAlpha = 1; }
    }
    if (this.ink.length) { set(0, 0); c.lineCap = c.lineJoin = 'round'; for (const l of this.ink) { c.strokeStyle = (pal as any)[l.c] ?? pal.yellow; c.lineWidth = 3; c.beginPath(); for (let i = 0; i < l.p.length; i += 2) i ? c.lineTo(l.p[i], l.p[i + 1]) : c.moveTo(l.p[i], l.p[i + 1]); c.stroke(); } }
  }
  private chrome(c: CanvasRenderingContext2D, n: Node, a: Actor, p: { x: number; y: number; k: number }, set: (x: number, y: number, k?: number) => void, pal: Record<string, string>, now: number) {
    const s = this.cam.s; set(p.x, p.y, p.k); const u = 1 / (s * p.k); const ring = (h: { part?: string; color?: string }, id?: Id) => { const key = id ? (h.part ? `${id}.${h.part}` : id) : h.part; let r: number[]; if (!key) r = [0, 0, a.d.w, a.d.h]; else { const q = a.d.parts?.[key]; const ms = a.d.marks.filter(m => m.part === key || (id && !h.part && m.part?.startsWith(id + '.'))); if (ms.length) { r = bounds(ms.map(m => ({ ...m, lod: undefined, clip: undefined }) as Mark)); const q = ms.find(m => m.clip)?.clip; if (q) r = [Math.max(r[0], q[0]), Math.max(r[1], q[1]), Math.min(r[2], q[0] + q[2]), Math.min(r[3], q[1] + q[3])]; if (r[2] <= r[0] || r[3] <= r[1]) return; } else if (q) r = [q.x - q.r, q.y - q.r, q.x + q.r, q.y + q.r]; else return; } c.strokeStyle = pal[h.color ?? 'yellow'] ?? pal.yellow; c.lineWidth = Math.max(2.6, 2.6 * u); const pad = 7 + 2 * Math.sin(now / 400) * 0; const hk = `${n.id}/${id ?? ''}/${h.part ?? ''}/${h.color ?? ''}`; const since = this.lit.get(hk) ?? now; this.lit.set(hk, since); const old = now - since > 14000 ? 0.35 : 1; if (old === 1 && !this.dimming) this.dimming = window.setTimeout(() => { this.dimming = 0; this.dirty = true; }, 14100 - (now - since)); c.globalAlpha = 0.95 * old; c.beginPath(); c.roundRect(r[0] - pad, r[1] - pad, r[2] - r[0] + 2 * pad, r[3] - r[1] + 2 * pad, Math.min(14, (r[3] - r[1]) / 2 + pad)); c.stroke(); c.globalAlpha = 0.1 * old; c.fillStyle = pal[h.color ?? 'yellow'] ?? pal.yellow; c.fill(); c.globalAlpha = 1; };
    for (const h of n.hl ?? []) ring(h); for (const k of this.board.childrenOf(n.id)) for (const h of k.hl ?? []) ring(h, k.id);
    if (this.selected === n.id) { c.strokeStyle = pal.blue; c.lineWidth = 1.4 * u; c.globalAlpha = 0.8; c.beginPath(); c.roundRect(-4, -4, a.d.w / (n.collapsed ? 0.4 : 1) + 8, a.d.h / (n.collapsed ? 0.4 : 1) + 8, 10); c.stroke(); c.globalAlpha = 1; }
    if (n.pinned) { set(p.x + a.d.w - 10, p.y + 10); c.fillStyle = pal.yellow; c.beginPath(); c.arc(0, 0, 4 / s, 0, 6.3); c.fill(); }
    if (a.d.dur && !n.collapsed && a.d.w * s > 150) { const over = this.hover?.root === n.id; if (a.playing || over || Number.isFinite(a.at)) { set(p.x, p.y + a.d.h + 14 / s, 1 / s); const w = a.d.w * s; const f = Math.min(1, a.at / a.d.dur); c.globalAlpha = over ? 1 : 0.45; c.fillStyle = pal.dim; c.beginPath(); if (a.playing) { c.rect(12, -5, 3.5, 10); c.rect(18.5, -5, 3.5, 10); } else { c.moveTo(12, -6); c.lineTo(22, 0); c.lineTo(12, 6); } c.fill(); c.strokeStyle = pal.faint; c.lineWidth = 3; c.lineCap = 'round'; c.beginPath(); c.moveTo(34, 0); c.lineTo(w - 10, 0); c.stroke(); c.strokeStyle = pal.dim; c.beginPath(); c.moveTo(34, 0); c.lineTo(34 + (w - 44) * f, 0); c.stroke(); if (over) { c.fillStyle = pal.ink; c.beginPath(); c.arc(34 + (w - 44) * f, 0, 5, 0, 6.3); c.fill(); } c.globalAlpha = 1; } }
  }
  private connector(c: CanvasRenderingContext2D, r: { from: Id; to: Id; kind: string; label?: string }, set: (x: number, y: number) => void, pal: Record<string, string>) {
    const ra = this.board.rootOf(r.from), rb = this.board.rootOf(r.to); if (!ra || !rb || ra === rb) return; const a = this.board.box(ra.id), b = this.board.box(rb.id); if (!a || !b) return; const gx = Math.max(b.x - a.x - a.w, a.x - b.x - b.w), gy = Math.max(b.y - a.y - a.h, a.y - b.y - b.h); let p: number[]; if (gx >= gy) { const L = a.x < b.x, y0 = Math.max(a.y, b.y), y1 = Math.min(a.y + a.h, b.y + b.h); const m = y1 - y0 > 30 ? (y0 + y1) / 2 : undefined; p = L ? [a.x + a.w, m ?? a.y + a.h / 2, b.x, m ?? b.y + b.h / 2] : [a.x, m ?? a.y + a.h / 2, b.x + b.w, m ?? b.y + b.h / 2]; } else { const U = a.y < b.y, x0 = Math.max(a.x, b.x), x1 = Math.min(a.x + a.w, b.x + b.w); const m = x1 - x0 > 30 ? (x0 + x1) / 2 : undefined; p = U ? [m ?? a.x + a.w / 2, a.y + a.h, m ?? b.x + b.w / 2, b.y] : [m ?? a.x + a.w / 2, a.y, m ?? b.x + b.w / 2, b.y + b.h]; }
    set(0, 0); c.strokeStyle = c.fillStyle = pal.dim; c.globalAlpha = 0.8; c.lineWidth = Math.max(1.8, 1.2 / this.cam.s); c.setLineDash([2, 7]); c.lineCap = 'round'; c.beginPath(); c.moveTo(p[0], p[1]); const hz = gx >= gy, d = hz ? (p[2] - p[0]) / 2 : (p[3] - p[1]) / 2; hz ? c.bezierCurveTo(p[0] + d, p[1], p[2] - d, p[3], p[2], p[3]) : c.bezierCurveTo(p[0], p[1] + d, p[2], p[3] - d, p[2], p[3]); c.stroke(); c.setLineDash([]); c.beginPath(); c.arc(p[2], p[3], 4.5, 0, 6.3); c.fill();
    if (r.label) { c.font = `500 15px ${FONT}`; const lw = c.measureText(r.label).width / 2 + 4, boxes = this.board.roots().map(n => this.board.box(n.id)!).filter(Boolean); let mx = 0, my = 0, ok = false; for (const k of [0.5, 0.35, 0.65, 0.2, 0.8]) { const j = 1 - k, B = (a: number, b: number, e: number, f: number) => j * j * j * a + 3 * j * j * k * b + 3 * j * k * k * e + k * k * k * f; mx = hz ? B(p[0], p[0] + d, p[2] - d, p[2]) : B(p[0], p[0], p[2], p[2]); my = (hz ? B(p[1], p[1], p[3], p[3]) : B(p[1], p[1] + d, p[3] - d, p[3])) - (hz ? 10 : 0); if (!boxes.some(q => mx + lw > q.x && mx - lw < q.x + q.w && my + 4 > q.y && my - 13 < q.y + q.h)) { ok = true; break; } } if (!ok) { c.globalAlpha = 1; return; } c.textAlign = 'center'; c.lineWidth = 6; c.strokeStyle = pal.bg; c.globalAlpha = 1; c.strokeText(r.label, mx, my); c.fillStyle = pal.dim; c.fillText(r.label, mx, my); } c.globalAlpha = 1;
  }
  /** Renders the whole board, or one object, to an image. */
  async snapshot(ids?: Id[], scale = 2): Promise<Blob> { const r = this.region(ids ?? this.board.roots().map(n => n.id)) ?? [0, 0, 800, 500]; const w = r[2] - r[0] + 80, h = r[3] - r[1] + 140; const k = Math.min(scale, 8000 / Math.max(w, h)); const cv = document.createElement('canvas'); cv.width = w * k; cv.height = h * k; const cam = this.cam; this.cam = { s: 1, x: r[0] - 40 + w / 2, y: r[1] - 100 + h / 2 }; const sel = this.selected; this.selected = undefined; try { this.render(cv.getContext('2d')!, w, h, k, performance.now() + 1e5); } finally { this.cam = cam; this.selected = sel; this.dirty = true; } return new Promise((ok, no) => cv.toBlob(b => (b ? ok(b) : no(new Error('export failed'))))); }
}
function near(m: Mark, x: number, y: number, g: number): boolean {
  if (m.clip && (x < m.clip[0] || y < m.clip[1] || x > m.clip[0] + m.clip[2] || y > m.clip[1] + m.clip[3])) return false;
  if (m.t === 'path') { const p = m.p; if (p.length > 700) return false; if (m.close && m.fill) { let i = false; for (let a = 0, b = p.length - 2; a < p.length; b = a, a += 2) if (p[a + 1] > y !== p[b + 1] > y && x < ((p[b] - p[a]) * (y - p[a + 1])) / (p[b + 1] - p[a + 1]) + p[a]) i = !i; if (i) return true; } for (let i = 2; i < p.length; i += 2) { const dx = p[i] - p[i - 2], dy = p[i + 1] - p[i - 1], L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, ((x - p[i - 2]) * dx + (y - p[i - 1]) * dy) / L)) : 0; if (Math.hypot(x - p[i - 2] - t * dx, y - p[i - 1] - t * dy) < g) return true; } return false; }
  const [a, b, c, d] = bounds([{ ...m, clip: undefined, lod: undefined } as Mark]); return x > a - g && x < c + g && y > b - g && y < d + g;
}
