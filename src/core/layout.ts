/** Placement. Objects are laid out like writing on a board: rows within a topic, topics left to right. Nothing already placed moves unless it would be covered. */
import type { Id, Side } from './ir.ts';
export interface Box { id: Id; x: number; y: number; w: number; h: number; held: boolean }
export const GAP = 56, ROW = 1700;
type P = { x: number; y: number };
const hit = (a: P & { w: number; h: number }, b: Box, g: number) => a.x < b.x + b.w + g && b.x < a.x + a.w + g && a.y < b.y + b.h + g && b.y < a.y + a.h + g;
const G = GAP - 1;

export function place(s: { w: number; h: number }, boxes: Box[], tx: number, near?: { box: Box; side: Side; firm?: boolean }, last?: Box, inTopic?: Set<Id>): P {
  const free = (p: P) => !boxes.some(b => hit({ ...p, w: s.w, h: s.h }, b, G));
  const beside = (b: Box, side: Side): P => side === 'right' ? { x: b.x + b.w + GAP, y: b.y } : side === 'left' ? { x: b.x - GAP - s.w, y: b.y } : side === 'below' ? { x: b.x, y: b.y + b.h + GAP } : { x: b.x, y: b.y - GAP - s.h };
  // The screen is about twice as wide as it is high. A row that has become a long thin strip goes on underneath, where the words can stay large.
  const own = boxes.filter(b => !inTopic || inTopic.has(b.id)); const from = near?.box ?? last; if (from && own.length && (!near || near.side === 'right' && !near.firm)) {
    const e = [Math.min(tx, ...own.map(b => b.x)), Math.min(...own.map(b => b.y)), Math.max(...own.map(b => b.x + b.w)), Math.max(...own.map(b => b.y + b.h))]; const size = (p: P) => Math.min(1, 1240 / (Math.max(e[2], p.x + s.w) - Math.min(e[0], p.x)), 560 / (Math.max(e[3], p.y + s.h) - Math.min(e[1], p.y)));
    const r = beside(from, 'right'); for (let i = 0; i < 6 && !free(r); i++) { const b = boxes.find(q => hit({ ...r, w: s.w, h: s.h }, q, G)); if (b) r.x = b.x + b.w + GAP; } const now = size(r); const under = [beside(from, 'below'), { x: tx, y: e[3] + GAP }].filter(free).sort((a, b) => size(b) - size(a))[0]; if (under && now < 0.95 && size(under) > now * 1.15) return under;
  }
  if (near) {
    // The screen is wide. Unless the two share an axis (then they are about as wide as each other), what would make a tall narrow column goes beside it.
    if (near.side === 'below' && Math.abs(s.w - near.box.w) > 0.15 * near.box.w) { const own = boxes.filter(b => (!inTopic || inTopic.has(b.id)) && b.x < near.box.x + near.box.w && b.x + b.w > near.box.x); const top = Math.min(...own.map(b => b.y)), wide = Math.max(...own.map(b => b.x + b.w)) - tx; if (near.box.y + near.box.h + GAP + s.h - top > Math.max(700, 0.75 * wide)) { const p = beside(near.box, 'right'); if (p.x + s.w - tx <= ROW && free(p)) return p; } }
    const order: Side[] = [near.side, ...(['right', 'below', 'left', 'above'] as Side[]).filter(x => x !== near.side)];
    for (const side of order.slice(0, 3)) {
      const p = beside(near.box, side); if (free(p)) return p;
      // slide past whatever is in the way, but stay close enough to read as "next to"
      for (let i = 0; i < 6; i++) { const b = boxes.find(q => hit({ ...p, w: s.w, h: s.h }, q, G)); if (!b) return p; if (side === 'right') p.x = b.x + b.w + GAP; else if (side === 'below') p.y = b.y + b.h + GAP; else if (side === 'left') p.x = b.x - GAP - s.w; if (Math.hypot(p.x - near.box.x, p.y - near.box.y) > 1700) break; if (free(p)) return p; }
    }
  }
  const mine = boxes.filter(b => !inTopic || inTopic.has(b.id));
  if (!mine.length) { const p = { x: tx, y: 0 }; if (free(p)) return p; }
  if (last) { const p = beside(last, 'right'); if (p.x + s.w - tx <= ROW && free(p)) return p; }
  // otherwise the first gap in reading order that fits
  const ys = [...new Set([0, ...mine.map(b => b.y), ...mine.map(b => b.y + b.h + GAP)])].sort((a, b) => a - b);
  const xs = [...new Set([tx, ...mine.map(b => b.x + b.w + GAP)])].sort((a, b) => a - b);
  const min = last ? last.y - 1 : 0;
  for (const y of ys) if (y >= min) for (const x of xs) if (x + s.w - tx <= Math.max(ROW, s.w) && free({ x, y })) return { x, y };
  let bottom = 0; for (const b of boxes) if (b.x < tx + ROW && b.x + b.w > tx) bottom = Math.max(bottom, b.y + b.h + GAP);
  return { x: tx, y: bottom };
}
/** When something grows, push only what it now covers, in the direction that disturbs least. */
export function settle(boxes: Box[], grown: Id[]): Map<Id, P> {
  const out = new Map<Id, P>(); const by = new Map(boxes.map(b => [b.id, { ...b }])); const q = [...grown]; let guard = 0;
  while (q.length && guard++ < 600) {
    const a = by.get(q.shift()!); if (!a) continue;
    for (const b of by.values()) {
      if (b.id === a.id || b.held || grown.includes(b.id) && grown.indexOf(b.id) < grown.indexOf(a.id) || !hit(a, b, 8)) continue;
      const right = a.x + a.w + GAP - b.x, down = a.y + a.h + GAP - b.y;
      if (b.x >= a.x + 1 && right <= down * 1.5 || down <= 0) b.x += right; else b.y += down;
      out.set(b.id, { x: b.x, y: b.y }); q.push(b.id);
    }
  }
  return out;
}
