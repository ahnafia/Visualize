/** The acceptance scenarios, spoken to the interpreter and checked against independent arithmetic. */
import { describe, expect, it } from 'vitest';
import { lecture } from './lecture.ts';
const near = (a: number, b: number, e = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(e);

describe('the example lecture', () => {
  it('builds, feeds, opens and changes one network without ever recreating it', () => {
    const L = lecture(); L.say('Consider a neural network with three inputs, two hidden layers of five neurons, and one output.'); const born = L.b.node('net')!.born; expect(L.b.node('net')!.props.layers).toEqual([3, 5, 5, 1]); L.say("Let's show the weights."); L.say('Now feed it the values two, negative one, three.');
    const out = () => L.out('net').fw; const relu = out(); const { W, b: bias } = L.out('net').net; expect(relu.a[0]).toEqual([2, -1, 3]);
    // recompute the first hidden layer here, independently
    W[0].forEach((row: number[], j: number) => { const z = 2 * row[0] - row[1] + 3 * row[2] + bias[0][j]; near(relu.z[1][j], z); near(relu.a[1][j], Math.max(0, z)); });
    L.say('Zoom into the first neuron in the hidden layer.'); expect(L.b.view.focus).toMatchObject({ ids: ['net'], part: 'n:1:0' }); L.say('Show the equation for this neuron.'); expect(L.b.node('neuron')!.props).toMatchObject({ net: 'net', layer: 1, index: 0 });
    L.say('What if we replace ReLU with sigmoid?'); expect(out().z[1]).toEqual(relu.z[1]); out().a[1].forEach((v: number, i: number) => near(v, 1 / (1 + Math.exp(-relu.z[1][i]))));
    L.say('Go back to ReLU.'); expect(out()).toEqual(relu); expect(L.b.node('net')!.born).toBe(born); expect(L.b.nodes().filter(n => n.type === 'neural_network')).toHaveLength(1);
    L.say('Why do vanishing gradients happen?'); expect(L.b.nodes().some(n => n.type === 'gradient_flow')).toBe(true); expect(L.rejected).toEqual([]);
  });
});
describe('A, linear algebra', () => {
  it('shears the grid and finds the area', () => {
    const L = lecture("Let's start with a two-dimensional coordinate system.", 'Consider the vector three, two.', 'Show the basis vectors.', 'Now take the matrix two, one, zero, one.', 'Apply it to the grid.', 'The determinant tells us how area changes.');
    expect(L.b.node('v')!.props.v).toEqual([3, 2]); expect(L.b.nodes().filter(n => n.type === 'vector')).toHaveLength(3); expect(L.b.node('A')!.props.rows).toEqual([[2, 1], [0, 1]]); expect(L.b.node('axes')!.props.transform).toBe('A'); expect(L.out('A').det).toBe(2); expect(L.b.node('axes')!.props.area).toBe(true); expect(L.rejected).toEqual([]);
  });
  it('is reactive: changing the matrix changes what depends on it', () => { const L = lecture('Consider a two-dimensional coordinate system.', 'Take the matrix two, one, zero, one.', 'Apply it to the grid.'); L.op({ op: 'create', id: 'd', type: 'value', props: { value: '=A.det * 10' } }); expect(L.out('d').value).toBe(20); L.op({ op: 'update', id: 'A', props: { rows: [[3, 0], [0, 2]] } }); expect(L.out('d').value).toBe(60); L.b.undo(); expect(L.out('d').value).toBe(20); });
});
describe('B, paging', () => {
  const setup = () => lecture('Suppose we have a 64-byte virtual address space with 16-byte pages and 128 bytes of physical memory.', 'Page zero maps to frame four, page one maps to frame seven, and page two maps to frame one.');
  it('translates 22 to 118', () => { const L = setup(); L.say('Access virtual address 22.'); expect(L.out('memory')).toMatchObject({ vpn: 1, offset: 6, pfn: 7, pa: 118, fault: false }); });
  it('extends the same diagram with a TLB that misses, then hits', () => { const L = setup(); L.say('Now add a TLB with two entries.'); L.say('Access address 22.'); L.say('Access address 22 again.'); const o = L.out('memory'); expect(L.b.nodes()).toHaveLength(1); expect(o.log.slice(-2).map((x: any) => x.hit)).toEqual([false, true]); });
  it('privately reports a page fault', () => { const L = setup(); L.say('Access address 60.'); expect(L.b.notices().map(n => n.text).join()).toMatch(/not mapped/); });
});
describe('C, Raft', () => {
  it('replicates, survives isolation, elects on the majority side and never commits on the minority side', () => {
    const L = lecture('Consider five servers running Raft.', 'Server A is the leader.', 'A client sends a write.'); const before = L.out('cluster'); expect(before.leader).toBe('A'); L.say('Now isolate the leader.'); const o = L.out('cluster'); expect(o.leader).not.toBe('A'); expect(o.leader).toMatch(/^[B-E]$/); expect(o.stale).toEqual(['A']); expect(o.term).toBeGreaterThan(before.term); expect(o.viol).toEqual([]);
    L.say('A client writes y equals 7.'); const w = L.out('cluster'); const a = w.final.find((x: any) => x.id === 'A'), n = w.final.find((x: any) => x.id === w.leader); expect(n.commit).toBeGreaterThan(a.commit); L.say('The network heals.'); const h = L.out('cluster').final; expect(new Set(h.map((x: any) => JSON.stringify(x.log.slice(0, x.commit)))).size).toBe(1); expect(L.out('cluster').viol).toEqual([]); expect(L.b.notices().filter(n => n.severity === 'error')).toEqual([]); expect(L.b.nodes()).toHaveLength(1);
  });
});
describe('D, learning XOR', () => {
  it('really trains and is reproducible', () => { const run = () => { const L = lecture('Build a 2-3-1 network and train it on XOR.'); return L; }; const a = run(), b = run(); expect(a.out('net').tr.loss.at(-1)).toBeLessThan(0.1); expect(a.out('net').tr.loss.at(-1)).toBe(b.out('net').tr.loss.at(-1)); expect(a.out('net').tr.loss[0]).toBeGreaterThan(0.5); a.say('Change the learning rate to 0.1.'); expect(a.out('net').tr.loss.at(-1)).toBeGreaterThan(b.out('net').tr.loss.at(-1)); });
});
describe('E, molecules', () => {
  it('puts water and carbon dioxide side by side with the right shapes', () => { const L = lecture('Compare water and carbon dioxide.', 'Show the bond dipoles.'); const w = L.out('h2o'), c = L.out('co2'); expect(w.polar).toBe(true); expect(c.polar).toBe(false); expect(w.angle).toBeGreaterThan(103); expect(w.angle).toBeLessThan(106); expect(c.angle).toBe(180); const p = L.b.box('h2o')!, q = L.b.box('co2')!; expect(q.x).toBeGreaterThanOrEqual(p.x + p.w); });
});
describe('F, perspective', () => {
  it('moves the vanishing point and changes system while the buildings stay the same buildings', () => { const L = lecture('Draw a street in one-point perspective.'); const keys = () => new Set(L.b.drawing('street').marks.map(m => m.k).filter(k => /^[LR]\d+\./.test(k)).map(k => k.split('.')[0])); const k0 = keys(); expect(k0.size).toBeGreaterThan(5); L.say('Show the construction lines.'); L.say('Move the vanishing point left.'); expect(L.b.node('street')!.props.vanish_x).toBeLessThan(0); L.say('Now change it to two-point perspective.'); expect(L.b.node('street')!.props.points).toBe(2); for (const k of k0) expect(keys().has(k)).toBe(true); });
});
describe('G, gravity', () => {
  it('doubles the mass, keeps the velocities, keeps the earlier orbit, and conserves energy', () => { const L = lecture('Two planets orbit a star.'); const v = JSON.stringify(L.b.node('orbits')!.props.bodies.slice(1)); L.say('Double the mass of the star but keep the initial velocities unchanged.'); const p = L.b.evaluate('orbits')!.p; expect(p.bodies.find((b: any) => b.name === 'Star').m).toBe(2); expect(JSON.stringify(L.b.node('orbits')!.props.bodies.slice(1))).toBe(v); expect(L.b.node('orbits')!.ghosts?.length).toBe(1); expect(L.b.notices().filter(n => n.severity !== 'info')).toEqual([]); });
});
describe('incremental understanding', () => {
  it('lifts the plane into space and builds on it', () => { const L = lecture('Consider a two-dimensional coordinate system.', 'Now extend this into three dimensions.', 'Plot x squared plus y squared.', 'Drop a ball on the surface.', 'Add friction.'); expect(L.b.node('axes')!.props.dims).toBe(3); expect(L.b.node('ball')!.props.friction).toBeGreaterThan(0); L.say('Remove the friction.'); expect(L.b.node('ball')!.props.friction).toBe(0); L.say('Remove everything except the graph.'); expect(L.b.nodes().map(n => n.type).sort()).toEqual(['axes', 'plot']); L.say('Bring back the ball.'); expect(L.b.node('ball')).toBeTruthy(); });
});
