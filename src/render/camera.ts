/**
 * Where the view stands. One policy for every screen: teacher, student, projector, phone, still or moving.
 *
 *   1. Say what must be seen, the most important first.
 *   2. Take as much of it as can be read together, then its surroundings while there is room.
 *   3. Take in whole whatever the edge would cut, a heading too, if all can still be read.
 *   4. If the present view already shows that, stay.
 *
 * It is a function of the board and the screen and remembers nothing.
 */
export type Rect = [number, number, number, number];
export interface Cam { x: number; y: number; s: number }
export interface Thing { id: string; box: Rect; topic: string; /** can its words be read at this many pixels per unit */ reads: (s: number) => boolean }
export interface Scene { things: Thing[]; /** where the heading of a topic stands when the board is shown at this scale */ head: (topic: string, s: number) => Rect | undefined }
export interface Screen { w: number; h: number; /** the part no control covers */ free: { x: number; y: number; w: number; h: number }; /** a screen seen from afar shows everything larger */ far: number; small: boolean }
export interface Aim { cam: Cam; /** what the view is for */ ids: string[] }

export const join = (a: Rect, b: Rect): Rect => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
/** The view that shows a region as large as is useful. */
export function frame(r: Rect, v: Screen, max = 1.35): Cam { const u = v.free, pad = v.small ? 16 : 40; const s = Math.min(max * v.far, Math.max(0.05, Math.min(u.w / (r[2] - r[0] + pad), u.h / (r[3] - r[1] + pad)))); return { s, x: (r[0] + r[2]) / 2 + (v.w / 2 - (u.x + u.w / 2)) / s, y: (r[1] + r[3]) / 2 + (v.h / 2 - (u.y + u.h / 2)) / s }; }
const onScreen = (r: Rect, c: Cam, v: Screen): Rect => [(r[0] - c.x) * c.s + v.w / 2, (r[1] - c.y) * c.s + v.h / 2, (r[2] - c.x) * c.s + v.w / 2, (r[3] - c.y) * c.s + v.h / 2];
/** Free of the edges and of the controls. */
export function whole(r: Rect, c: Cam, v: Screen, slack = 8): boolean { const q = onScreen(r, c, v), u = v.free; return q[0] >= u.x - slack && q[2] <= u.x + u.w + slack && q[1] >= u.y - slack && q[3] <= u.y + u.h + slack; }
/** How much of it is on the screen, 0 to 1. */
export function share(r: Rect, c: Cam, v: Screen): number { const q = onScreen(r, c, v), w = Math.min(v.w, q[2]) - Math.max(0, q[0]), h = Math.min(v.h, q[3]) - Math.max(0, q[1]); return w <= 0 || h <= 0 ? 0 : (w * h) / Math.max(1e-9, (q[2] - q[0]) * (q[3] - q[1])); }
const cut = (r: Rect, c: Cam, v: Screen) => { const k = share(r, c, v); return k > 0.03 && k < 0.98; };

/** A region together with the headings that belong over it. */
function headed(ids: Thing[], scene: Scene, v: Screen, max: number): { r: Rect; cam: Cam } {
  let r = ids.map(t => t.box).reduce(join), cam = frame(r, v, max); const T = [...new Set(ids.map(t => t.topic))];
  for (let k = 0; k < 2; k++) { let q = ids.map(t => t.box).reduce(join); for (const t of T) { const h = scene.head(t, cam.s), top = scene.things.filter(x => x.topic === t); /* a heading stands over the first row; what is further down is shown without it */ if (h && ids.some(x => x.topic === t && x.box[1] <= Math.min(...top.map(y => y.box[1])) + 4 && x.box[0] < h[2] + 40)) q = join(q, h); } r = q; cam = frame(r, v, max); }
  return { r, cam };
}
/** `want`: what must be seen, the most important first. `around`: what else belongs to it, nearest first. */
export function choose(scene: Scene, v: Screen, want: string[], around: string[] = [], max = 1.35): Aim | undefined {
  const by = new Map(scene.things.map(t => [t.id, t])); const W = [...new Set(want)].map(i => by.get(i)).filter(t => !!t), A = [...new Set(around)].map(i => by.get(i)).filter(t => !!t && !W.includes(t)) as Thing[]; const L = [...W, ...A]; if (!L.length) return;
  /* what was asked for may be shown smaller than what merely stands beside it */ const least = (n: number) => (n <= Math.max(1, W.length) ? (v.small ? 0.3 : 0.45) : v.small ? 0.5 : 0.72) * v.far; const good = (ids: Thing[], s: number, n: number) => s >= least(n) && ids.every(t => t.reads(s));
  let on = [L[0]], best = headed(on, scene, v, max); /* the heading is worth some size, not all of it */ const bare = frame(L[0].box, v, max); if (best.cam.s < bare.s * 0.7 || !L[0].reads(best.cam.s) && L[0].reads(bare.s)) best = { r: L[0].box, cam: bare };
  /* everything together first: that is the view that needs no moving later */ for (let n = L.length; n > 1; n--) { const ids = L.slice(0, n), q = headed(ids, scene, v, max); if (good(ids, q.cam.s, n)) { on = ids; best = q; break; } }
  for (let k = 0; k < 8; k++) { const more = scene.things.filter(t => !on.includes(t) && cut(t.box, best.cam, v)); const tries = more.map(t => { const ids = [...on, t]; return { ids, q: headed(ids, scene, v, max) }; }).filter(x => good(x.ids, x.q.cam.s, L.length + 1) && x.q.cam.s >= best.cam.s * 0.6).sort((a, b) => b.q.cam.s - a.q.cam.s)[0]; if (!tries) break; on = tries.ids; best = tries.q; }
  return { cam: best.cam, ids: on.map(t => t.id) };
}
/** Whether the present view already does what the best one would: all of it whole and readable, nothing cut, not needlessly small. */
export function serves(scene: Scene, v: Screen, now: Cam, aim: Aim, want: string[]): boolean {
  const must = aim.ids.filter(i => want.includes(i)); const T = scene.things.filter(t => (must.length ? must : aim.ids).includes(t.id)); if (!T.length || now.s < aim.cam.s * (v.small ? 0.8 : 0.62) || now.s > 1.8 * v.far) return false;
  if (!T.every(t => whole(t.box, now, v) && t.reads(now.s))) return false; if (scene.things.some(t => cut(t.box, now, v))) return false;
  return [...new Set(T.map(t => t.topic))].every(t => { const h = scene.head(t, now.s); return !h || !cut(h, now, v) || cut(h, aim.cam, v); });
}
/** Part of a drawing that cannot be read whole on this screen: as large as reading needs, over the part that matters, and filled with the drawing rather than with empty board. */
export function closer(t: Thing, part: Rect | undefined, v: Screen, most = 1.6): Cam {
  const fit = frame(t.box, v, most).s; let s = fit; while (s < most * v.far && !t.reads(s)) s *= 1.08; const p = part ?? t.box; if (part) s = Math.max(fit, Math.min(s, frame(p, v, most).s)); const u = v.free, hw = u.w / 2 / s - 8, hh = u.h / 2 / s - 8; const mid = (c: number, lo: number, hi: number, h: number) => (hi - lo < 2 * h ? (lo + hi) / 2 : Math.max(lo + h, Math.min(hi - h, c)));
  const x = mid(part ? (p[0] + p[2]) / 2 : t.box[0], t.box[0], t.box[2], hw), y = mid(part ? (p[1] + p[3]) / 2 : t.box[1], t.box[1], t.box[3], hh); return { s, x: x + (v.w / 2 - (u.x + u.w / 2)) / s, y: y + (v.h / 2 - (u.y + u.h / 2)) / s };
}
