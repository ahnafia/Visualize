/**
 * Visual regression without screenshots: the renderer paints exactly the marks an object returns, so the marks are what is compared.
 * A change in any drawing shows up as a readable text diff. After an intended change: npx vitest run -u
 */
import { describe, expect, it } from 'vitest';
import { Board } from '../src/core/index.ts';
import { allTypes } from '../src/core/types.ts';
import { flaws } from '../evals/lib.ts';
import { DEV } from '../evals/dev.ts';
import { lecture } from './lecture.ts';
const r = (v: number) => Math.round(v * 2) / 2; const HOST: Record<string, any> = { dims: 2 };
/** What the examples in the documentation refer to. */
const mk = (id: string, type: string, props: any) => ({ op: 'create', id, type, props }); const plane = (id: string) => mk(id, 'axes', { dims: 2 });
const NEEDS: Record<string, (on: string) => any[]> = { tangent: a => [plane(a), mk('f', 'plot', { on: a, expr: 'sin(x)' })], area: a => [plane(a), mk('f', 'plot', { on: a, expr: 'sin(x)+2' })], crossing: a => [plane(a), mk('supply', 'plot', { on: a, expr: 'x' }), mk('demand', 'plot', { on: a, expr: '4-x' })], neuron: () => [mk('net', 'neural_network', { layers: [2, 3, 1] })], descent: a => [mk(a, 'axes', { dims: 3 }), mk('bowl', 'plot', { on: a, expr: 'x^2+y^2' })] }; NEEDS.ball = NEEDS.descent;
function example(type: string) { const b = new Board(); const d = allTypes().find(t => t.type === type)!; const on = d.example?.on as string | undefined; const need: any[] = NEEDS[type]?.(on ?? '') ?? []; if (!need.length && on) need.push({ op: 'create', id: on, type: d.inside![0], props: d.inside![0] === 'axes' ? HOST : allTypes().find(t => t.type === d.inside![0])!.example }); const x = b.transact([...need, { op: 'create', id: 'x1', type, props: d.example }] as any, { by: 'test', at: 0 }); return { b, x }; }
const print = (b: Board) => b.roots().map(n => { const d = b.drawing(n.id); const kinds: Record<string, number> = {}; for (const m of d.marks) kinds[m.t] = (kinds[m.t] ?? 0) + 1; return { type: n.type, size: [r(d.w), r(d.h)], marks: kinds, text: d.marks.filter(m => m.t === 'text' && !m.lod).slice(0, 40).map((m: any) => `${m.s} @${r(m.x)},${r(m.y)}`), alt: d.alt }; });
const self = allTypes().filter(t => { const { x } = example(t.type); return !x.rejected.length; });
it('every type draws from its own documented example', () => { const bad = allTypes().filter(t => !self.includes(t)).map(t => `${t.type}: ${example(t.type).x.rejected[0].why}`); expect(bad).toEqual([]); });
describe('each type', () => { for (const t of self) it(t.type, () => { const { b } = example(t.type); expect(flaws(b)).toEqual([]); expect(print(b)).toMatchSnapshot(); }); });
describe('each lecture script', () => { for (const c of DEV.filter(c => c.dim === 'visual')) it(c.name, () => { const L = lecture(...c.say); expect(flaws(L.b)).toEqual([]); expect(print(L.b)).toMatchSnapshot(); }); });
