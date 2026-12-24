/** The kernel's guarantees, checked on long random histories. */
import { describe, expect, it } from 'vitest';
import { allTypes, Board, type Op } from '../src/core/index.ts';
import { rng } from '../src/core/rng.ts';
import { lecture } from './lecture.ts';
const dump = (b: Board) => JSON.stringify([...b.state].filter(([, v]) => v != null).sort(([a], [c]) => (a < c ? -1 : 1)));
function wild(seed: number, n: number) {
  const r = rng(seed), b = new Board(); const pick = <T>(a: T[]) => a[Math.floor(r.u() * a.length)]; const T = ['text', 'value', 'matrix', 'diagram', 'table', 'axes', 'chart']; let k = 0;
  for (let i = 0; i < n; i++) { const ids = b.nodes().map(x => x.id); const id = pick(ids) ?? 'none'; const x = r.u(); const o: Op = x < 0.35 ? { op: 'create', id: `n${k++}`, type: pick(T) } : x < 0.5 ? { op: 'delete', id } : x < 0.6 ? { op: 'highlight', id } : x < 0.65 ? { op: 'topic', title: `T${i}` } : x < 0.72 ? { op: 'move', id, x: Math.round(r.u() * 900), y: Math.round(r.u() * 900) } : x < 0.78 ? { op: 'collapse', id } : x < 0.84 ? { op: 'relate', from: id, to: pick(ids) ?? 'none', kind: 'x' } : x < 0.9 ? { op: 'branch', from: id, id: `n${k++}` } : { op: 'pin', id }; if (o.op === 'create') o.props = structuredClone(allTypes().find(t => t.type === o.type)!.example); b.transact([o], { by: 't' }); if (r.u() < 0.12) b.undo(); if (r.u() < 0.05) b.redo(); }
  return b;
}
describe('history', () => {
  it.each([1, 2, 3, 4, 5, 6])('replays exactly, at every revision checked (seed %i)', seed => { const b = wild(seed, 160); expect(dump(Board.replay(b.log))).toBe(dump(b)); const mid = b.log[Math.floor(b.log.length / 2)].rev; const m = Board.replay(b.log, mid); for (const e of b.log) if (e.rev > mid) m.applyEntry(e); expect(dump(m)).toBe(dump(b)); });
  it.each([11, 12, 13])('undoes everything and redoes everything (seed %i)', seed => { const b = wild(seed, 80); const end = dump(b); let n = 0; while (b.undo()) n++; expect(b.nodes()).toHaveLength(0); while (n--) b.redo(); expect(dump(b)).toBe(end); });
  it('survives a round trip through the log file', () => { const b = wild(9, 100); expect(dump(Board.replay(JSON.parse(JSON.stringify(b.log))))).toBe(dump(b)); });
});
describe('layout', () => {
  it.each([21, 22, 23, 24])('never lets objects overlap (seed %i)', seed => { const r = rng(seed), b = new Board(); for (let i = 0; i < 24; i++) { const t = allTypes().filter(x => x.draw && !x.inside && x.type !== 'ink')[Math.floor(r.u() * 20)]; b.transact([{ op: 'create', id: `o${i}`, type: t.type, props: structuredClone(t.example), ...(i && r.u() < 0.5 ? { near: { id: `o${i - 1}`, side: 'right' as const } } : {}) }], { by: 't' }); } const B = b.boxes(); expect(B.length).toBeGreaterThan(12); for (const p of B) for (const q of B) if (p.id < q.id) expect(p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h, `${p.id} ${q.id}`).toBe(false); });
});
describe('safety', () => {
  it('draws every type from its own example', () => { for (const t of allTypes()) { if (t.inside) continue; const b = new Board(); const r = b.transact([{ op: 'create', id: 'x', type: t.type, props: structuredClone(t.example) }], { by: 't' }); if (r.rejected.length) { expect(r.rejected[0].why, t.type).toMatch(/not on the board|refers|needs a/); continue; } const d = b.drawing('x'); expect(d.w * d.h, t.type).toBeGreaterThan(0); expect(JSON.stringify(d), t.type).not.toMatch(/NaN|Infinity/); } });
  it('rejects circular formulas without losing the board', () => { const x = lecture(); x.op({ op: 'create', id: 'a', type: 'value', props: { value: 1 } }); x.op({ op: 'create', id: 'b', type: 'value', props: { value: '=a+1' } }); expect(x.op({ op: 'update', id: 'a', props: { value: '=b+1' } }).rejected[0].why).toMatch(/circular/); expect(x.out('b').value).toBe(2); });
  it('cannot reach outside the expression language', () => { for (const e of ['constructor', 'this', 'globalThis', 'import("fs")', 'a=>a', 'x.constructor', '[].map', '`x`', '"".constructor', 'eval("1")', 'require("fs")']) { const x = lecture(); const r = x.op({ op: 'create', id: 'v', type: 'value', props: { value: `=${e}` } }); expect(r.rejected.length || !Number.isFinite(x.out('v')?.value), e).toBeTruthy(); } });
  it('a bad operation leaves its neighbours alone', () => { const x = lecture(); const r = x.op({ op: 'create', id: 'a', type: 'text', props: { text: 'a' } }, { op: 'create', id: 'a', type: 'text', props: { text: 'again' } }, { op: 'create', id: 'b', type: 'text', props: { text: 'b' } }); expect(r.rejected).toHaveLength(1); expect(x.b.nodes().map(n => n.id)).toEqual(['a', 'b']); });
});
it('brings back only what was asked for after a clear', () => { const L = lecture('Plot sine of x', 'New topic: machines', 'Show a pendulum', 'Clear the board', 'Bring back the sine'); expect(L.b.nodes().map(n => n.type).sort()).toEqual(['axes', 'plot']); });
