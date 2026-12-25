import { sayTex } from '../speak.ts';
import { defineType, type Frame, type Kid } from '../types.ts';
import { s } from '../schema.ts';
import { bounds, plain, M, maths, spread, seg, fit, hue, niceStep, textW, type Mark, type Tag, type Color, type Handle } from '../marks.ts';
import { fn, parse, toTex, num, amount, fmt, derivative, agree, symTex } from '../expr.ts';
import * as N from '../numerics.ts';

const range = (doc: string) => s.arr(s.num(), { min: 2, max: 2, doc });
const colour = s.one(['blue', 'yellow', 'coral', 'green', 'violet', 'teal', 'ink', 'dim']);
/** Free names in an expression may be `value` objects on the board: "a*x^2" follows the slider a. */
export function boardScope(src: string, args: string[], get: (id: string) => any): Record<string, number> {
  const o: any = {}; for (const v of parse(src).vars) if (!args.includes(v)) { const d = get(v); const x = d?.out?.value; if (typeof x === 'number') o[v] = x; } return o;
}

defineType({
  type: 'value', title: 'Value', nouns: ['value', 'parameter', 'variable', 'constant', 'slider'],
  doc: 'A named number the instructor can change by voice or by dragging. Other objects read it by id inside "=" formulas or directly by name in expressions such as "a*x^2".',
  schema: { value: s.num({ req: true, say: ['value'] }), min: s.num(), max: s.num(), step: s.num(), symbol: s.str({ doc: 'TeX symbol' }), unit: s.str() },
  example: { value: 2, min: 0, max: 5, symbol: 'a' }, exports: 'value',
  compute: p => ({ out: { value: p.value, min: p.min ?? Math.min(0, p.value * 2), max: p.max ?? (p.value === 0 ? 1 : Math.max(0, p.value * 2)) } }),
  draw: ({ id, label, p, out }) => {
    const money = /^\s*(?:(?:thousand|million|billion|k|m|bn)\s*)?[$£€¥₹]\s*(?:$|[^\w\s]|\s)/i.test(p.unit ?? ''); const t = `${p.symbol ?? symTex(id)}=${money ? `\\text{${amount(out.value, p.unit).replace('−', '-')}}` : `${num(out.value)}${p.unit ? `\\ \\text{${p.unit}}` : ''}`}`; /* a single letter does not say what it stands for */ const says = label && (p.symbol ?? id).replace(/\\[a-z]+|[^A-Za-z]/g, '').toLowerCase() !== label.replace(/[^A-Za-z]/g, '').toLowerCase() ? label : ''; const f = Math.max(0, Math.min(1, (out.value - out.min) / (out.max - out.min || 1))); const x0 = 14, x1 = 214;
    const name = maths('v', t, 14, 34, 24, 'yellow'); return { w: Math.max(230, name.w + 28, says ? textW(says, 14.5) + 28 : 0), h: says ? 102 : 84, marks: [...name.marks, ...(says ? [M.text('says', 14, 90, says, 14.5, 'dim')] : []), M.line('tr', x0, 62, x1, 62, 'faint', 4), M.line('on', x0, 62, x0 + (x1 - x0) * f, 62, 'yellow', 4), M.circle('kn', x0 + (x1 - x0) * f, 62, 8, { fill: 'yellow', fo: 1 })], alt: `${label ?? id.replace(/_/g, ' ')} = ${amount(out.value, p.unit, 4)}`, handles: [{ kind: 'slider', prop: 'value', x0, x1, y: 62, min: out.min, max: out.max, step: p.step }] };
  },
});

// ---------------------------------------------------------------- coordinate space
const DW = 580, DH = 430;
defineType({
  type: 'axes', title: 'Coordinate system', nouns: ['coordinate system', 'coordinate plane', 'axes', 'graph', 'grid', 'plane', 'coordinate space', 'coordinate grid'],
  doc: 'A 2D or 3D coordinate system. Plots, vectors, points, tangents and simulations live inside it through their "on" property. Setting transform to a matrix object deforms the whole grid and everything in it that has carry:true. Change dims from 2 to 3 to lift the same plane into space.',
  schema: { dims: s.num({ int: true, min: 2, max: 3, def: 2, doc: '2 or 3' }), x: range('visible range, default [-5,5]'), y: range('fitted to plots if omitted'), z: range('fitted to surfaces if omitted'), xlabel: s.str(), ylabel: s.str(), xticks: s.bool({ doc: 'false when the axis has no units, as on a schematic' }), yticks: s.bool(), zlabel: s.str(), equal: s.bool({ doc: 'same scale on both axes; default true when there are vectors' }), grid: s.bool({ def: true }),
    transform: s.ref(['matrix'], { doc: 'matrix applied to the whole space' }), area: s.bool({ doc: 'show the unit square and what it becomes: this is what a determinant means' }), title: s.str() },
  example: { dims: 2, x: [-5, 5], y: [-4, 4] },
  compute: (p, { get }) => {
    const A = p.transform ? get(p.transform) : undefined; if (p.transform && !A?.out) throw new Error(`transform "${p.transform}" is not on the board`);
    const m = A?.out.value as number[][] | undefined; if (m && (m.length !== m[0].length || m.length !== p.dims)) throw new Error(`a ${m.length}×${m[0].length} matrix cannot transform ${p.dims}-dimensional space onto itself`);
    for (const k of ['x', 'y', 'z']) if (p[k] && p[k][0] >= p[k][1]) throw new Error(`${k} range is empty`);
    return { out: { M: m, det: m ? N.det(m) : 1 } };
  },
  draw: c => {
    const { p, out, kids } = c; const three = p.dims === 3; const tips = kids.filter(k => k.def.type === 'vector').map(k => { const f = k.p.from ?? [0, 0]; return [f[0] + k.out.image[0], f[1] + k.out.image[1]]; }); const vecOnly = !three && kids.every(k => ['vector', 'point'].includes(k.def.type)) && (tips.length > 0 || !!out.M || p.area);
    // Vectors define their own frame: symmetric, square units, and large enough for every arrow, transformed or not.
    const reach = (i: number, d: number) => { const m = Math.max(...tips.map(t => Math.abs(t[i])), 0); return m > d - 0.5 ? Math.ceil(m + 1) : d; }; const x: [number, number] = p.x ?? (vecOnly ? [-reach(0, 5), reach(0, 5)] : [-5, 5]);
    const hasVec = kids.some(k => k.def.type === 'vector') || !!out.M || p.area; const equal = p.equal ?? hasVec;
    let y: [number, number] | undefined = p.y, z: [number, number] | undefined = p.z;
    const span = (key: string) => { const v = kids.flatMap(k => k.out?.[key]?.(x) ?? []).filter(Number.isFinite).sort((a: number, b: number) => a - b); return v.length ? v : undefined; };
    if (!y && vecOnly) { const r = Math.max(reach(1, 4), Math.round((x[1] - x[0]) * 0.33)); y = [-r, r]; }
    if (!y && !three) { const v = span('ys'); if (v) { let lo = v[Math.floor(v.length * 0.02)], hi = v[Math.ceil(v.length * 0.98) - 1]; if (kids.some(k => k.out?.ground)) lo = Math.min(lo, 0); if (hi - lo < 1e-9) { lo -= 1; hi += 1; } const m = (hi - lo) * 0.12; const sp = niceStep(hi - lo + 2 * m, 6); y = [Math.floor((lo - m) / sp) * sp, Math.ceil((hi + m) / sp) * sp]; if (Math.abs(lo) < 1e-12 && y[0] < 0) y[0] = -sp * 0.5; } }
    y ??= three ? x : hasVec || equal ? [-4, 4] : [-4, 4];
    if (three) { const v = span('zs'); z ??= v ? [Math.min(0, v[0]), (v[v.length - 1] <= 3 * v[Math.floor((v.length - 1) * 0.97)] ? v[v.length - 1] : v[Math.floor((v.length - 1) * 0.97)]) || 1] : [-4, 4]; if (z[0] === z[1]) z = [z[0] - 1, z[1] + 1]; }
    z ??= [0, 1];
    const W = DW, H = three ? 540 : equal ? Math.min(560, (DW * (y[1] - y[0])) / (x[1] - x[0])) : DH;
    const X0 = 46, Y0 = p.title ? 44 : 16; const yaw = c.view.yaw ?? -0.62, pit = c.view.pitch ?? 0.48;
    const clip: [number, number, number, number] = [X0, Y0, W, H]; let F: Frame;
    if (!three) { const at = (a: number, b: number): [number, number] => [X0 + ((a - x[0]) / (x[1] - x[0])) * W, Y0 + H - ((b - y![0]) / (y![1] - y![0])) * H]; F = { at, dims: 2, x, y, z, plot: clip, carry: out.M && (v => N.matVec(out.M, v)) }; }
    else {
      const cx = X0 + W / 2, cy = Y0 + H * 0.5, S = W * 0.335; const nx = (a: number) => ((a - x[0]) / (x[1] - x[0])) * 2 - 1, ny = (a: number) => ((a - y![0]) / (y![1] - y![0])) * 2 - 1, nz = (a: number) => (((a - z![0]) / (z![1] - z![0])) * 2 - 1) * 0.72;
      const C = Math.cos(yaw), Sn = Math.sin(yaw), cp = Math.cos(pit), sp = Math.sin(pit);
      const at = (a: number, b: number, d = 0): [number, number] => { const u = nx(a), v = ny(b), w = nz(d); const rx = u * C - v * Sn, ry = u * Sn + v * C; return [cx + rx * S, cy - (w * cp + ry * sp) * S]; };
      F = { at, dims: 3, x, y, z, plot: clip, depth: (a, b, d) => { const u = nx(a), v = ny(b); return (u * Sn + v * C) * cp - nz(d) * sp; }, carry: out.M && (v => N.matVec(out.M, v)) };
    }
    const mk: Mark[] = []; const zb = three ? z[0] : 0; const sx = niceStep(x[1] - x[0], three ? 6 : 9), sy = niceStep(y[1] - y[0], three ? 6 : equal ? Math.min(((y[1] - y[0]) / (x[1] - x[0])) * 9, H / 62) : 6);
    const id = out.M; const gridc: Color = 'faint';
    if (p.grid) {
      const lines = (tag: string, o: any, T?: (v: number[]) => number[], ext = 1) => {
        const L = (k: string, a: number[], b: number[]) => { const q = T ? T(a) : a, r = T ? T(b) : b; mk.push(M.line(k, ...F.at(q[0], q[1], q[2] ?? zb), ...F.at(r[0], r[1], r[2] ?? zb), o.c, o.w, { clip: three ? undefined : clip, z: o.z, o: o.o })); };
        const mx = (x[1] - x[0]) * (ext - 1) / 2, my = (y![1] - y![0]) * (ext - 1) / 2;
        for (let i = Math.ceil((x[0] - mx) / sx); i * sx <= x[1] + mx + 1e-9; i++) L(`${tag}x${i}`, [i * sx, y![0] - my, ...(three ? [zb] : [])], [i * sx, y![1] + my, ...(three ? [zb] : [])]);
        for (let j = Math.ceil((y![0] - my) / sy); j * sy <= y![1] + my + 1e-9; j++) L(`${tag}y${j}`, [x[0] - mx, j * sy, ...(three ? [zb] : [])], [x[1] + mx, j * sy, ...(three ? [zb] : [])]);
      };
      lines('g', { c: gridc, w: 1, z: 0, o: id ? 0.55 : 1 });
      if (id && !three) lines('T', { c: 'blue', w: 1.5, z: 1, o: 0.55 }, v => N.matVec(out.M, v), 3);
    }
    const ax0 = !three && y[0] <= 0 && y[1] >= 0 ? 0 : y[0], ay0 = !three && x[0] <= 0 && x[1] >= 0 ? 0 : x[0];
    const mu = !p.grid && p.xlabel && !p.x; const tl = (v: number, st: number) => fmt(v, Math.max(0, -Math.floor(Math.log10(st) + 1e-9)));
    if (!three) {
      mk.push(M.arrow('ax', ...F.at(x[0], ax0), F.at(x[1], ax0)[0] + 10, F.at(0, ax0)[1], 'dim', 1.8, { z: 2 }), M.arrow('ay', ...F.at(ay0, y[0]), F.at(ay0, 0)[0], Y0 - 8, 'dim', 1.8, { z: 2 }));
      if (!mu) { if (p.xticks !== false) for (let i = Math.ceil(x[0] / sx); i * sx <= x[1] - sx * 0.2; i++) if (Math.abs(i * sx - ay0) > 1e-9) mk.push(M.text(`tx${i}`, F.at(i * sx, 0)[0], Math.min(Y0 + H + 17, F.at(0, ax0)[1] + 17), tl(i * sx, sx), 12.5, 'dim', 'c', { z: 6, halo: true, tick: true })); if (p.yticks !== false) for (let j = Math.ceil(y[0] / sy); j * sy <= y[1] - sy * 0.2; j++) if (Math.abs(j * sy - ax0) > 1e-9) mk.push(M.text(`ty${j}`, F.at(ay0, 0)[0] - 7, F.at(0, j * sy)[1] + 4, tl(j * sy, sy), 12.5, 'dim', 'r', { z: 2, halo: true, tick: true })); }
      if (p.xlabel) mk.push(M.text('xl', X0 + W, Math.min(Y0 + H + 36, F.at(0, ax0)[1] + 36), p.xlabel, 14.5, 'dim', 'r', { halo: true, z: 6 })); else mk.push(...maths('xn', 'x', X0 + W + 18, F.at(0, ax0)[1] + 5, 18, 'dim').marks);
      if (p.ylabel) mk.push(M.text('yl', F.at(ay0, 0)[0] + 12, Y0 + 6, p.ylabel, 14.5, 'dim', 'l', { halo: true, z: 6 })); else mk.push(...maths('yn', 'y', F.at(ay0, 0)[0] + 12, Y0 - 1, 18, 'dim').marks);
    } else {
      const o: [number, number, number] = [x[0], y[0], zb]; const e = (k: string, t: [number, number, number], l: string, n: string) => { const [a, b] = F.at(...o), [u, v] = F.at(...t); mk.push(M.arrow(k, a, b, u, v, 'dim', 1.8, { z: 2 })); const L = Math.hypot(u - a, v - b) || 1; mk.push(...(l ? [M.text(n + 'l', u + ((u - a) / L) * 14, v + ((v - b) / L) * 14 + 4, l, 14.5, 'dim', u < a ? 'r' : 'l')] : maths(n, n[0], u + ((u - a) / L) * 16, v + ((v - b) / L) * 16 + 5, 18, 'dim', 'c').marks)); };
      e('ax', [x[1], y[0], zb], p.xlabel, 'xn'); e('ay', [x[0], y[1], zb], p.ylabel, 'yn'); e('az', [x[0], y[0], z[1]], p.zlabel, 'zn');
      for (let i = Math.ceil(x[0] / sx) ; i * sx <= x[1]; i += 2) { const [a, b] = F.at(i * sx, y[0], zb); mk.push(M.text(`tx${i}`, a + 2, b + 17, tl(i * sx, sx), 11.5, 'dim', 'c')); }
      const sz = niceStep(z[1] - z[0], 5); for (let i = Math.ceil(z[0] / sz) + 1; i * sz <= z[1] * 0.98; i++) { const [a, b] = F.at(x[0], y[0], i * sz); mk.push(M.text(`tz${i}`, a - 9, b + 4, tl(i * sz, sz), 11.5, 'dim', 'r')); }
    }
    const tags: Tag[] = [];
    if (p.area && !three) {
      const T = (a: number, b: number) => F.at(...((out.M ? N.matVec(out.M, [a, b]) : [a, b]) as [number, number])); const q = [T(0, 0), T(1, 0), T(1, 1), T(0, 1)]; const u = [F.at(0, 0), F.at(1, 0), F.at(1, 1), F.at(0, 1)].flat();
      if (out.M) mk.push(M.path('unit', u, { close: true, stroke: 'dim', w: 1.4, dash: [5, 4], z: 3 }));
      mk.push(M.fill('area', q.flat(), out.det < 0 ? 'coral' : 'yellow', 0.34, { stroke: out.det < 0 ? 'coral' : 'yellow', w: 2, z: 3, part: 'area' }));
      tags.push({ k: 'areal', x: (q[0][0] + q[2][0]) / 2, y: (q[0][1] + q[2][1]) / 2, s: out.M ? `area × ${fmt(Math.abs(out.det))}${out.det < 0 ? ', flipped' : ''}` : 'area 1', color: out.det < 0 ? 'coral' : 'yellow', size: 15, r: 16, dir: [0.4, 1], part: 'area' });
    }
    const handles: Handle[] = []; const avoid: [number, number, number, number][] = mk.flatMap((m: any) => (m.t === 'text' && m.s ? [bounds([m])].map(b => [b[0], b[1], b[2] - b[0], b[3] - b[1]] as [number, number, number, number]) : m.k === 'ax' || m.k === 'ay' ? seg(m.p[0], m.p[1], m.p[2], m.p[3]) : [])); let ci = 0;
    for (const k of kids) {
      if (!k.def.drawOn) continue; const kk = { ...k, hue: k.p.color ? 0 : ci++, frame: F, get: c.get }; const ms = k.def.drawOn(kk);
      /* where two curves met before one of them moved */ let past = k.ghosts; if (k.def.type === 'crossing') { const old = [k.p.a, k.p.b].map(id => { const q = kids.find(x => x.id === id); return q && (q.rev ?? 1) >= (k.rev ?? 0) ? q.ghosts.at(-1) : undefined; }); if (old.some(Boolean)) try { const out = k.def.compute!(k.p, { ...c, get: (id: string) => { const d = c.get(id), g = id === k.p.a ? old[0] : id === k.p.b ? old[1] : undefined; return g && d ? { ...d, p: g.p, out: g.out } : d; } } as any).out; past = [{ p: k.p, out, label: '' }]; } catch { /* they did not meet before */ } }
      for (const [gi, g] of past.entries()) { const gm = k.def.drawOn({ ...kk, p: g.p, out: g.out, ghosts: [] }); if (gi === past.length - 1 && !three) for (const m of gm) if (m.k.startsWith('#')) { const t = (m as any).tag as Tag; tags.push({ ...t, s: k.def.type === 'crossing' ? `before${g.out.say ? ` (${fmt(g.out.x)}, ${fmt(g.out.y)})` : ''}` : /[\\${}]/.test(t.s) ? 'before' : `${t.s.replace(/ \([^)]*\)$/, '')} before`, color: 'dim', size: Math.min(14, t.size ?? 14), k: `${k.id}~t${m.k}`, part: k.id }); }
      for (const m of gm) if (m.t === 'path' && !m.close) { if (m.p.length <= 8) for (let i = 0; i + 3 < m.p.length; i += 2) avoid.push(...seg(m.p[i], m.p[i + 1], m.p[i + 2], m.p[i + 3])); else for (let i = 0; i < m.p.length; i += 8) if (m.p[i] === m.p[i]) avoid.push([m.p[i] - 5, m.p[i + 1] - 5, 10, 10]); }
      mk.push(...gm.filter(m => m.t !== 'text' && !m.k.startsWith('#')).map((m, i) => ({ ...m, k: `${k.id}~${gi}.${i}${m.k}`, o: (m.o ?? 1) * 0.6, clip: three ? undefined : clip, ...(m.t === 'path' ? { dash: [6, 5] } : {}) } as Mark))); }
      for (const m of ms) {
        if (m.k.startsWith('#')) { const g = m as any; tags.push({ ...g.tag, k: `${k.id}:${m.k}`, part: g.tag.part ? `${k.id}.${g.tag.part}` : k.id }); continue; }
        if (m.k.startsWith('!')) { handles.push({ ...(m as any).handle, id: k.id }); continue; }
        if (m.t === 'path' && !m.close && m.p.length <= 8) for (let i = 0; i + 3 < m.p.length; i += 2) avoid.push(...seg(m.p[i], m.p[i + 1], m.p[i + 2], m.p[i + 3]));
        else if (m.t === 'path' && !m.close) for (let i = 0; i < m.p.length; i += 8) if (m.p[i] === m.p[i]) avoid.push([m.p[i] - 5, m.p[i + 1] - 5, 10, 10]);
        mk.push({ ...m, k: `${k.id}:${m.k}`, part: m.part ? `${k.id}.${m.part}` : k.id, z: m.z ?? 5, clip: three || m.t === 'text' ? undefined : clip } as Mark);
      }
    }
    mk.push(...spread(tags, avoid.slice(0, 900), [X0, Y0, W, H]));
    if (p.title) mk.push(M.text('title', X0, 24, p.title, 18, 'ink', 'l', { weight: 600 }));
    if (three) handles.push({ kind: 'orbit' });
    return { w: X0 + W + 44, h: Y0 + H + (three ? 20 : 42), marks: mk, handles, alt: `${p.title ? p.title + ': ' : ''}${three ? '3D' : '2D'} coordinates${p.xlabel || p.ylabel ? `, ${[p.xlabel, p.ylabel].filter(Boolean).join(' across, ')}${p.ylabel ? ' up' : ' across'}` : ''}${out.M ? `, transformed (area scale ${fmt(out.det)})` : ''}${kids.map(k => { let t: string | undefined; try { t = k.def.tell?.(k); } catch { /* the picture is still right */ } return `; ${t ?? k.label ?? k.def.title}`; }).join('')}` };
  },
});
/** Label request: resolved together with every other label in the same axes so none collide. */
export const tag = (k: string, x: number, y: number, text: string, color: Color, o: Partial<Tag> = {}): Mark => ({ t: 'text', k: '#' + k, x, y, s: '', size: 1, tag: { x, y, s: text, color, ...o } } as any);
const grab = (F: Frame, prop: string, x: number, y: number): Mark => { const [bx, by] = F.at(0, 0), [ux] = F.at(1, 0), [, uy] = F.at(0, 1); const [px, py] = F.at(x, y); return { t: 'text', k: '!' + prop, x: px, y: py, s: '', size: 1, handle: { kind: 'point', prop, x: px, y: py, ax: ux - bx, bx, ay: uy - by, by } } as any; };
const col = (k: Kid): Color => k.p.color ?? hue(k.hue);

defineType({
  type: 'plot', title: 'Plot', inside: ['axes'], nouns: ['plot', 'curve', 'function', 'surface', 'parabola', 'paraboloid', 'line', 'graph'],
  doc: 'A function drawn from its expression. In 2D use expr in x; in 3D axes use expr in x and y. For parametric curves give x_expr and y_expr (and z_expr) in t. Names of value objects may appear in the expression and stay live.',
  schema: { on: s.ref(['axes'], { req: true }), expr: s.expr({ vars: 'x (and y in 3D)' }), x_expr: s.expr(), y_expr: s.expr(), z_expr: s.expr(), t: range('parameter range'), domain: range('restrict x'), color: colour, dash: s.bool(), show_label: s.bool({ doc: 'write its name on it; default yes' }), fill_to: s.ref(['plot'], { doc: 'shade the region to another plot' }) },
  example: { on: 'axes1', expr: 'x^2' }, exports: 'expr',
  compute: (p, { get }) => {
    const host = get(p.on); const three = host?.p.dims === 3;
    if (p.x_expr) { const tr = p.t ?? [0, 2 * Math.PI]; const f = (e: string | undefined) => (e ? fn(e, ['t'], boardScope(e, ['t'], get)) : () => 0); const [a, b, c] = [f(p.x_expr), f(p.y_expr), f(p.z_expr)]; const pts = Array.from({ length: 401 }, (_, i) => { const t = tr[0] + ((tr[1] - tr[0]) * i) / 400; return [a(t), b(t), c(t)]; }); return { out: { pts, ys: () => pts.map(q => q[1]), zs: () => pts.map(q => q[2]) } }; }
    if (!p.expr) throw new Error('needs expr, or x_expr and y_expr');
    const src = p.expr.replace(/^\s*[a-zA-Z](\([^)]*\))?\s*=(?!=)/, ''); const args = three ? ['x', 'y'] : ['x']; const f = fn(src, args, boardScope(src, args, get));
    if (three) { const zs = (x: number[]) => { const o: number[] = []; const yr = host!.p.y ?? x; for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) o.push(f(x[0] + ((x[1] - x[0]) * i) / 24, yr[0] + ((yr[1] - yr[0]) * j) / 24)); return o; }; return { out: { f, expr: src, three, zs } }; }
    const D = p.domain; const g = D ? (x: number) => (x < D[0] || x > D[1] ? NaN : f(x)) : f; let any = false; for (let i = 0; i <= 60 && !any; i++) any = Number.isFinite(g((host?.p.x ?? [-5, 5])[0] + (((host?.p.x ?? [-5, 5])[1] - (host?.p.x ?? [-5, 5])[0]) * i) / 60));
    return { out: { f: g, expr: src, ys: (x: number[]) => Array.from({ length: 121 }, (_, i) => g(x[0] + ((x[1] - x[0]) * i) / 120)) }, issues: any ? [] : [{ severity: 'check', text: `${src} has no real values in the visible range` }] };
  },
  tell: ({ id, p, out, label, ghosts }) => { const flat = (j: number) => out.pts && Math.max(...out.pts.map((q: number[]) => q[j])) - Math.min(...out.pts.map((q: number[]) => q[j])) < 1e-9; if (flat(0) || flat(1)) return `${label && !/\\/.test(label) ? label : id.replace(/_/g, ' ')}: ${flat(0) ? 'vertical line at x' : 'horizontal line at y'} = ${fmt(out.pts[0][flat(0) ? 0 : 1], 4)}`; const w = (q: any, o: any) => (o?.expr ? sayTex(toTex(o.expr)) : q.x_expr ? 'a curve in t' : ''); const was = ghosts.map(g => w(g.p, g.out)).filter(Boolean); return `${label && !/\\/.test(label) ? label : id.replace(/_/g, ' ')}: ${out.three ? 'z' : 'y'} equals ${w(p, out)}${was.length ? `, before: ${was.join(', then ')}` : ''}`; },
  drawOn: k => {
    const { p, out, frame: F, label } = k; const c = col(k as any); const tagged = p.show_label !== false; const name = tagged && label && !/^(plot|curve|surface)/i.test(label) ? label : undefined;
    if (out.pts) { const q = out.pts.flatMap((v: number[]) => F.at(v[0], v[1], v[2])); return [M.path('c', q, { stroke: c, w: 3, dash: p.dash ? [8, 6] : undefined }), ...(name ? [tag('l', q[q.length - 2], q[q.length - 1], name, c)] : [])]; }
    if (F.dims === 3) {
      if (!out.three) return []; const n = 40; const P: number[] = [], Q: number[] = [], V: number[] = []; const [zl, zh] = F.z;
      for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const x = F.x[0] + ((F.x[1] - F.x[0]) * i) / n, y = F.y[0] + ((F.y[1] - F.y[0]) * j) / n; let z = out.f(x, y); const inR = Number.isFinite(z) && z <= zh + (zh - zl) * 0.02 && z >= zl - (zh - zl) * 0.02; if (!Number.isFinite(z)) z = NaN; else if (!inR) z = Math.max(zl, Math.min(zh, z)); const [a, b] = F.at(x, y, z); P.push(a, b); Q.push(F.depth!(x, y, z)); V.push(Number.isFinite(z) ? (z - zl) / (zh - zl) : NaN); }
      return [{ t: 'mesh', k: 'c', nx: n, ny: n, p: P, q: Q, v: V, a: 'blue', b: 'yellow', fo: 0.9, z: 4 }, ...(tagged ? [tag('l', F.plot[0] + F.plot[2] - 70, F.plot[1] + 26, name ?? `z=${toTex(out.expr)}`, 'yellow', { math: !name, size: 20, r: 0 })] : [])];
    }
    const n = 320, q: number[] = []; const [y0, y1] = F.y, H = y1 - y0; let prev = NaN, lx = 0, ly = 0, ex = 0, ey = 0;
    for (let i = 0; i <= n; i++) { const x = F.x[0] + ((F.x[1] - F.x[0]) * i) / n; let y = out.f(x); if (Number.isFinite(y)) { if (Number.isFinite(prev) && Math.abs(y - prev) > H * 1.5 && Math.sign(y - (y0 + y1) / 2) !== Math.sign(prev - (y0 + y1) / 2)) { prev = y; q.push(NaN, NaN); continue; } prev = y; y = Math.max(y0 - H, Math.min(y1 + H, y)); if (y >= y0 && y <= y1 && i < n * 0.94) [ex, ey] = F.at(x, y); if (y > y0 + H * 0.06 && y < y1 - H * 0.05 && i > n * 0.12 && i < n * 0.94) { [lx, ly] = F.at(x, y); } } else prev = NaN; Number.isFinite(y) ? q.push(...F.at(x, y)) : q.push(NaN, NaN); }
    const o: Mark[] = [M.path('c', q, { stroke: c, w: 3, dash: p.dash ? [8, 6] : undefined, z: 6 })];
    const other = p.fill_to && k.get(p.fill_to); if (other?.out?.f) { const up: number[] = [], dn: number[] = []; for (let i = 0; i <= 160; i++) { const x = F.x[0] + ((F.x[1] - F.x[0]) * i) / 160, a = out.f(x), b = other.out.f(x); if (Number.isFinite(a) && Number.isFinite(b)) { up.push(...F.at(x, a)); dn.unshift(...F.at(x, b)); } } o.unshift(M.fill('f', [...up, ...dn], c, 0.16, { z: 3 })); }
    if (!lx) { lx = ex; ly = ey; } if (tagged && lx) o.push(tag('l', lx, ly, name ?? toTex(out.expr), c, { math: !name, size: name ? 15 : 19, dir: [0.6, -1] })); return o;
  },
});

defineType({
  type: 'vector', title: 'Vector', inside: ['axes'], nouns: ['vector', 'arrow', 'force'],
  doc: 'An arrow in 2D or 3D coordinates. With carry:true it is carried along by the matrix that transforms its axes. v may be a formula over other objects, e.g. "=add(u.v, w.v)" or "=multiply(A.value, u.v)".',
  schema: { on: s.ref(['axes'], { req: true }), v: s.arr(s.num(), { min: 2, max: 3, req: true, doc: 'components', say: ['vector', 'components'] }), from: s.arr(s.num(), { min: 2, max: 3 }), carry: s.bool({ def: true }), color: colour, components: s.bool({ doc: 'show the legs along each axis' }), show_coords: s.bool() },
  example: { on: 'axes1', v: [3, 2] }, exports: 'v, length',
  compute: (p, { get }) => { const h = get(p.on); const m = h?.out?.M; const w = p.carry && m ? N.matVec(m, p.v) : p.v; return { out: { v: p.v, image: w, length: Math.hypot(...p.v), value: p.v, ys: () => [0, w[1] * 1.1], zs: () => [0, w[2] ?? 0] } }; },
  tell: ({ id, p, out, label }) => { const v = (a: number[]) => `(${a.map(x => fmt(x)).join(', ')})`; const moved = out.image.some((x: number, i: number) => Math.abs(x - p.v[i]) > 1e-9); return `vector ${sayTex(label ?? id)} ${v(p.v)}${p.from ? ` from ${v(p.from)}` : ''}${moved ? `, carried to ${v(out.image)}` : ''}`; },
  drawOn: k => {
    const { p, out, frame: F, label, id } = k; const c = col(k as any), f = p.from ?? [0, 0, 0], w = out.image; const a = F.at(f[0], f[1], f[2] ?? 0), b = F.at(f[0] + w[0], f[1] + w[1], (f[2] ?? 0) + (w[2] ?? 0)); const o: Mark[] = [M.arrow('a', ...a, ...b, c, 3.6, { z: 7 })];
    if (p.components && F.dims === 2) o.push(M.path('legs', [...a, ...F.at(f[0] + w[0], f[1]), ...b], { stroke: c, w: 1.6, dash: [5, 4], o: 0.7 }));
    if (F.dims === 3) o.push(M.path('drop', [...b, ...F.at(f[0] + w[0], f[1] + w[1], F.z[0])], { stroke: c, w: 1.2, dash: [3, 4], o: 0.5 }));
    const nm = label ?? id; const t = /^[A-Za-z]$|\\/.test(nm) ? `${nm.length === 1 ? `\\vec{${nm}}` : nm}` : /[^\p{L}\p{N}_\s]|\S\s\S/u.test(nm) ? symTex(nm) : `\\vec{${symTex(nm.replace(/^vec(tor)?_?/, '') || 'v')}}`;
    /* an arrow named in words measures something: its name says it all */ const worded = !/\\/.test(nm) && /\S\s+\S|=/.test(nm); const coords = p.show_coords ?? (!worded && !/hat/.test(nm)); if (worded && !coords) o.push(tag('l', ...b, nm, c, { size: 16, dir: [b[0] - a[0], b[1] - a[1]] })); else o.push(tag('l', ...b, coords ? `${t}=(${w.map((x: number) => num(x, 2)).join(',\\,')})` : t, c, { math: true, size: 19, dir: [b[0] - a[0], b[1] - a[1]] }));
    if (F.dims === 2 && !(p.carry && F.carry)) o.push(grab(F, 'v', p.v[0], p.v[1])); return o;
  },
});

defineType({
  type: 'points', title: 'Points', inside: ['axes'], nouns: ['points', 'data', 'scatter plot', 'data points', 'dots'],
  doc: 'A set of points or data in axes, optionally joined or fitted with a least-squares line (computed, exports slope, intercept, r).',
  schema: { on: s.ref(['axes'], { req: true }), data: s.arr(s.arr(s.num(), { min: 2, max: 3 }), { req: true }), labels: s.arr(s.str()), join: s.bool(), fit: s.one(['none', 'linear'], { def: 'none' }), color: colour }, exports: 'slope, intercept, r', example: { on: 'axes1', data: [[1, 1], [2, 3]], fit: 'linear' },
  compute: p => { const f = p.data.length > 1 ? N.linfit(p.data) : {}; return { out: { ...f, ys: () => p.data.map((d: number[]) => d[1]), zs: () => p.data.map((d: number[]) => d[2] ?? 0) } }; },
  tell: ({ p, out, label }) => `${label ?? 'points'}: ${p.data.length > 12 ? `${p.data.length} points` : p.data.map((d: number[], i: number) => `${p.labels?.[i] ? p.labels[i] + ' ' : ''}(${d.map(x => fmt(x)).join(', ')})`).join(', ')}${p.fit === 'linear' && out.slope !== undefined ? `, fitted line with slope ${fmt(out.slope)} and correlation ${fmt(out.r)}` : ''}`,
  drawOn: k => { const { p, out, frame: F } = k; const c = col(k as any); const q = p.data.map((d: number[]) => F.at(d[0], d[1], d[2])); const o: Mark[] = q.map((a: number[], i: number) => M.circle(`p${i}`, a[0], a[1], 5, { fill: c, fo: 1, z: 7 })); if (p.join) o.push(M.path('j', q.flat(), { stroke: c, w: 2.4 })); /* joined points are a line like any other: it says its name */ if (p.join && k.label && q.length > 1 && !(p.labels ?? []).some((l: string) => l.toLowerCase().includes(k.label!.toLowerCase()))) { const e = q[q.length - 1]; o.push(tag('l', e[0], e[1], k.label, c, { size: 15, dir: [1, -0.4] })); } if (p.fit === 'linear' && out.slope !== undefined && F.dims === 2) { const [a, b] = F.x; o.push(M.line('fit', ...F.at(a, out.slope * a + out.intercept), ...F.at(b, out.slope * b + out.intercept), 'yellow', 2.4)); const m = F.at(a + (b - a) * 0.8, out.slope * (a + (b - a) * 0.8) + out.intercept); o.push(tag('ft', ...m, `y=${num(out.slope, 2)}x${out.intercept < 0 ? '' : '+'}${num(out.intercept, 2)}\\quad r=${num(out.r, 3)}`, 'yellow', { math: true, size: 16, dir: [-0.5, -1] })); } p.labels?.forEach((l: string, i: number) => q[i] && o.push(tag(`t${i}`, q[i][0], q[i][1], l, 'ink', { size: 13.5 }))); return o; },
});

defineType({
  type: 'matrix', title: 'Matrix', nouns: ['matrix', 'transformation', 'linear map'],
  doc: 'A matrix. Exports value, det, trace, inverse, eigenvalues, eigenvectors, rank for formulas. Point an axes object\'s transform at it to see what it does to space. "show" writes computed facts beside it. value may be a formula such as "=multiply(A.value,B.value)".',
  schema: { rows: s.arr(s.arr(s.num()), { req: true, doc: 'list of rows', say: ['matrix'] }), show: s.arr(s.one(['det', 'trace', 'eigen', 'inverse', 'rank']), { def: [] }) }, exports: 'value, det, trace, inverse, eigenvalues, eigenvectors, rank', example: { rows: [[2, 1], [0, 1]], show: ['det'] },
  compute: p => { const m = p.rows as number[][]; const c = m[0]?.length; if (!c || m.some(r => r.length !== c)) throw new Error('every row needs the same number of entries'); const sq = m.length === c; const e = sq && c <= 8 ? N.eigen(m) : { values: [], vectors: [], complex: [] }; return { out: { value: m, det: sq ? N.det(m) : NaN, trace: sq ? m.reduce((s, r, i) => s + r[i], 0) : NaN, inverse: sq ? N.inverse(m) : null, rank: N.rref(m).pivots.length, eigenvalues: e.values, eigenvectors: e.vectors, complex: e.complex, square: sq } }; },
  draw: ({ id, label, p, out }) => {
    const nm = symTex((label && label.length < 4 ? label : id).replace(/^matrix_?/, '') || 'A'); const m = (v: number[][]) => `\\begin{bmatrix}${v.map(r => r.map(x => num(x, 3)).join('&')).join('\\\\')}\\end{bmatrix}`; const L: string[] = [`${nm}=${m(p.rows)}`];
    for (const w of p.show) { if (w === 'det') L.push(out.square ? `\\det ${nm}=${p.rows.length === 2 ? `(${num(p.rows[0][0])})(${num(p.rows[1][1])})-(${num(p.rows[0][1])})(${num(p.rows[1][0])})=` : ''}\\textcolor{yellow}{${num(out.det)}}` : `\\det ${nm}\\ \\text{needs a square matrix}`); if (w === 'trace') L.push(`\\operatorname{tr}${nm}=${num(out.trace)}`); if (w === 'rank') L.push(`\\operatorname{rank}${nm}=${out.rank}`); if (w === 'inverse') L.push(out.inverse ? `${nm}^{-1}=${m(out.inverse)}` : `${nm}^{-1}\\ \\text{does not exist: }\\det ${nm}=0`); if (w === 'eigen') { out.eigenvalues.forEach((v: number, i: number) => L.push(`\\lambda_{${i + 1}}=${num(v, 3)}${out.eigenvectors[i] ? `\\quad \\vec{v}_{${i + 1}}=(${out.eigenvectors[i].map((x: number) => num(x, 3)).join(',\\,')})` : ''}`)); if (out.complex.length) L.push(`\\lambda=${num(out.complex[0][0], 3)}\\pm ${num(out.complex[0][1], 3)}i`); } }
    return lines(L, 26);
  },
});
export function lines(L: string[], size: number, colors: (Color | undefined)[] = [], notes: (string | undefined)[] = []) { const mk: Mark[] = []; let y = 0; L.forEach((t, i) => { const r = maths(`l${i}`, t, 0, 0, size, colors[i] ?? 'ink'); y += r.up + (i ? size * 0.55 : 0); mk.push(...r.marks.map(m => ({ ...m, y: (m as any).y + y } as Mark))); if (notes[i]) mk.push(M.text(`n${i}`, r.w + 24, y, notes[i]!, 15, 'dim')); y += r.down; }); return fit(mk, 12, { alt: L.map((t, i) => sayTex(t) + (notes[i] ? ` (${notes[i]})` : '')).join('; ') }); }

const OPS = ['integral', 'derivative', 'limit', 'sum', 'solve', 'evaluate'] as const;
defineType({
  type: 'equation', title: 'Equation', nouns: ['equation', 'formula', 'expression', 'integral', 'derivative', 'derivation', 'limit', 'sum', 'proof'],
  doc: 'Typeset mathematics. Use tex for a statement, lines for a derivation (each line may carry expr so consecutive lines are checked for equality), or compute to have the engine work out an integral, derivative, limit, sum, solution or value. Never write a computed number into tex yourself: use compute. \\class{name}{...} marks a symbol so it can be highlighted; \\textcolor{blue|yellow|coral|green|violet|teal}{...} colours it to match a diagram.',
  schema: { tex: s.str(), lines: s.arr(s.obj({ tex: s.str(), expr: s.expr({ doc: 'the same quantity as an expression, for checking' }), note: s.str() })), compute: s.obj({ kind: s.one(OPS, { req: true }), of: s.expr({ req: true }), var: s.str({ def: 'x' }), from: s.any({ doc: 'number or "inf"/"-inf"' }), to: s.any(), order: s.num({ int: true, min: 1, max: 6, def: 1 }), at: s.map(s.num()) }), size: s.num({ min: 12, max: 60, def: 28 }), title: s.str() },
  example: { compute: { kind: 'integral', of: 'exp(-x^2)', var: 'x', from: 0, to: 'inf' } }, exports: 'value (when computed)',
  compute: (p, { get }) => {
    const issues: any[] = [], assumptions: string[] = []; if (p.lines) for (let i = 1; i < p.lines.length; i++) { const a = p.lines[i - 1].expr, b = p.lines[i].expr; if (!a || !b) continue; if (agree(a, b) === false) issues.push({ severity: 'check', text: `Step ${i + 1} does not follow: ${a} and ${b} are not equal for all values.` }); }
    if (!p.compute) { if (!p.tex && !p.lines?.length) throw new Error('needs tex, lines or compute'); return { out: { lines: p.lines?.map((l: any) => l.tex ?? toTex(l.expr)) ?? [p.tex], notes: p.lines?.map((l: any) => l.note) ?? [] }, issues }; }
    const c = p.compute, v = c.var; const sc = boardScope(c.of, [v], get); const f = fn(c.of, [v], sc), /* a quantity is written with the letter the class sees for it, not the board's name for it */ T = toTex(c.of.replace(/[A-Za-z_]\w*(?!\w|\s*\()/g, (w: string) => { const s = w === v ? undefined : get(w)?.p?.symbol; return typeof s === 'string' && /^[A-Za-z]\w*$/.test(s) ? s : w; })), V = symTex(v);
    const lim = (x: any, d: number) => (x === undefined ? d : typeof x === 'number' ? x : /^-\s*(inf|∞)/i.test(x) ? -Infinity : /^\+?\s*(inf|∞)/i.test(x) ? Infinity : fn(String(x), [], {})()); const pr = /[+-]/.test(c.of) && !/^\w+\(.*\)$/.test(c.of) ? `\\left(${T}\\right)` : T; let lhs = '', value = NaN, rhs = '';
    const show = (x: number) => { const k = N.closedForm(x); if (k && !/^-?\d+$/.test(k.tex) && !Number.isInteger(x)) { if (/\\pi|\\ln|\\sqrt|^-?e/.test(k.tex)) assumptions.push('Closed form recognised numerically, to 11 digits. It is not a symbolic proof.'); return `=${k.tex}${Math.abs(+x.toFixed(4) - x) < 1e-12 ? '=' : '\\approx '}${num(x, 5)}`; } const short = +x.toPrecision(6); if (Math.abs(short - x) <= 1e-12 * Math.max(1, Math.abs(x)) && Math.abs(x) < 1e6 && Math.abs(x) >= 1e-3) return `=${num(short, 6)}`; return Number.isInteger(+x.toFixed(10)) ? `=${+x.toFixed(10)}` : `\\approx ${num(Math.abs(x) >= 1e5 ? +x.toFixed(0) : +x.toPrecision(4), 6)}`; };
    if (c.kind === 'integral') {
      if (c.from === undefined || c.to === undefined) { const r = antiderivative(c.of, v, sc); lhs = `\\int ${pr}\\,d${V}`; rhs = r ? `=${toTex(r)}+C` : ''; if (!r) issues.push({ severity: 'info', text: `No elementary antiderivative of ${c.of} was found and verified.` }); return { out: { lines: [lhs + rhs], notes: [], value: undefined, expr: r }, issues }; }
      const a = lim(c.from, 0), b = lim(c.to, 1); lhs = `\\int_{${num(a)}}^{${num(b)}} ${pr}\\,d${V}`; const q = N.integrate(f, a, b); if (!q.converged) { issues.push({ severity: 'check', text: `The integral of ${c.of} from ${c.from} to ${c.to} does not converge.` }); rhs = '\\ \\text{ diverges}'; } else { value = q.value; rhs = show(value); }
    } else if (c.kind === 'derivative') { let d = c.of; for (let i = 0; i < c.order; i++) d = derivative(d, v, sc); lhs = `\\frac{d${c.order > 1 ? `^{${c.order}}` : ''}}{d${V}${c.order > 1 ? `^{${c.order}}` : ''}}\\left[${T}\\right]`; rhs = `=${toTex(d)}`; if (c.at?.[v] !== undefined) { value = fn(d, [v], sc)(c.at[v]); rhs += `\\;\\Big|_{${V}=${num(c.at[v])}}${show(value)}`; } return { out: { lines: [lhs + rhs], notes: [], value: Number.isNaN(value) ? undefined : value, expr: d }, issues }; }
    else if (c.kind === 'limit') { const a = lim(c.to ?? c.from ?? c.at?.[v], 0); lhs = `\\lim_{${V}\\to ${num(a)}} ${pr}`; const L = N.limit(f, a); if (L.exists) { value = L.value; rhs = show(value); } else if (L.left === L.right && Math.abs(L.left) === Infinity) rhs = `=${num(L.left)}`; else { rhs = '\\ \\text{ does not exist}'; issues.push({ severity: 'info', text: `One-sided limits: ${fmt(L.left)} from the left, ${fmt(L.right)} from the right.` }); } }
    else if (c.kind === 'sum') { const a = lim(c.from, 1), b = lim(c.to, 10); lhs = `\\sum_{${V}=${num(a)}}^{${num(b)}} ${pr}`; if (Number.isFinite(b)) { if (b - a > 1e6) throw new Error('too many terms'); value = 0; for (let i = a; i <= b; i++) value += f(i); rhs = show(value); } else { const S: number[] = []; let t = 0, size = Infinity, early = NaN, late = NaN, over = false; const top = Math.max(1, ...[0, 1, 2, 3].map(i => Math.abs(f(a + i))).filter(Number.isFinite)); for (let i = a, k = 1000; S.length < 8; i++) { let x = f(i); if (!Number.isFinite(x)) { if (size < 1e-12 * top) x = 0; /* the two halves of a vanishing fraction overflowed */ else { over = !Number.isNaN(x); t = NaN; break; } } else size = Math.abs(x); if (i - a === 999) early = size; late = size; t += x; if (i - a + 1 === k) { S.push(t); k *= 2; } } const d = S.slice(1).map((x, i) => x - S[i]); const r1 = d[6] / d[5], r2 = d[5] / d[4]; const flat = late > 1e-9 && late > 0.5 * early; if (flat || over) value = NaN; else if (Math.abs(d[6]) < 1e-13) value = S[7]; else if (r1 > 0 && r1 < 0.93 && Math.abs(r1 - r2) < 0.01) value = S[7] + (d[6] * r1) / (1 - r1); if (Number.isFinite(value)) { rhs = `\\approx ${num(value, 5)}`; } else if (flat || over || r1 > 0.985 && r2 > 0.985) { rhs = '\\ \\text{ diverges}'; issues.push({ severity: 'check', text: `The series of ${c.of} does not appear to converge.` }); } else issues.push({ severity: 'info', text: `Whether the series of ${c.of} converges could not be settled numerically, so no value is shown.` }); } }
    else if (c.kind === 'solve') { const a = lim(c.from, -100), b = lim(c.to, 100); const r = N.roots(f, a, b, 8000); lhs = `${T}=0`; rhs = r.length ? `\\;\\Rightarrow\\; ${V}${r.slice(0, 6).map(x => show(+x.toFixed(11))).map((x, i) => (i ? x.replace(/^=|^\\approx /, '') : x)).join(',\\;')}` : `\\;\\text{ has no real solution in }[${num(a)},${num(b)}]`; value = r[0] ?? NaN; assumptions.push(`Roots searched on [${a}, ${b}].`); return { out: { lines: [lhs + rhs], notes: [], value, roots: r }, issues, assumptions }; }
    else { const at = c.at ?? {}; value = +fn(c.of, Object.keys(at), boardScope(c.of, Object.keys(at), get))(...(Object.values(at) as number[])); /* written by hand it reads as the subject does; the bare formula has the board's own names in it */ lhs = p.tex && !/=\s*-?[\d.]+\s*$/.test(p.tex) ? p.tex : T; rhs = show(value).replace(/(\\approx )(-?\d+\.\d+)$/, (_, a, x) => `${a}${num(+(+x).toPrecision(4))}`); }
    return { out: { lines: [lhs + rhs], notes: [], value }, issues, assumptions: [...new Set(assumptions)] };
  },
  draw: ({ p, out }) => { const d = lines(out.lines, p.size, [], out.notes); if (!p.title) return d; return { ...d, alt: `${p.title}: ${d.alt}`, h: d.h + 30, marks: [M.text('title', 12, 22, p.title, 17, 'ink', 'l', { weight: 600 }), ...d.marks.map(m => ({ ...m, y: (m as any).y + 30 } as Mark))], w: Math.max(d.w, textW(p.title, 17, 600) + 24) }; },
});
/** Term-by-term antiderivatives for common forms, accepted only if differentiating gives the integrand back. */
export function antiderivative(src: string, v: string, scope: any = {}): string | null {
  const ok = (F: string) => { try { return agree(derivative(F, v, scope), src) === true ? F : null; } catch { return null; } };
  const tryN = (n: any): string | null => {
    if (n.type === 'ParenthesisNode') return tryN(n.content); const S = n.toString(); const has = (q: any) => { let h = false; q.traverse((m: any) => { if (m.type === 'SymbolNode' && m.name === v) h = true; }); return h; };
    if (!has(n)) return `(${S})*${v}`; if (n.type === 'SymbolNode') return `${v}^2/2`;
    if (n.type === 'OperatorNode') { const a = n.args; if (n.op === '+' || (n.op === '-' && a.length === 2)) { const l = tryN(a[0]), r = tryN(a[1]); return l && r ? `${l}${n.op}(${r})` : null; } if (n.fn === 'unaryMinus') { const r = tryN(a[0]); return r && `-(${r})`; } if (n.op === '*') { if (!has(a[0])) { const r = tryN(a[1]); return r && `(${a[0]})*(${r})`; } if (!has(a[1])) { const r = tryN(a[0]); return r && `(${a[1]})*(${r})`; } } if (n.op === '/' && !has(a[1])) { const r = tryN(a[0]); return r && `(${r})/(${a[1]})`; } if (n.op === '/' && !has(a[0]) && a[1].toString() === v) return `(${a[0]})*log(${v})`; if (n.op === '^' && a[0].toString() === v && !has(a[1])) return `${v}^(${a[1]}+1)/(${a[1]}+1)`; if (n.op === '^' && a[0].toString() === 'e') { const k = linear(a[1]); return k && `e^(${a[1]})/(${k})`; } }
    if (n.type === 'FunctionNode') { const k = linear(n.args[0]); if (k) { const u = n.args[0]; const T: any = { sin: `-cos(${u})`, cos: `sin(${u})`, exp: `exp(${u})`, sinh: `cosh(${u})`, cosh: `sinh(${u})`, tan: `-log(cos(${u}))` }; if (T[n.fn.name]) return `(${T[n.fn.name]})/(${k})`; } } return null;
  };
  const linear = (n: any): string | null => { try { const f = fn(n.toString(), [v], scope); const k = f(1) - f(0); return Math.abs(f(3) - f(2) - k) < 1e-9 && Math.abs(k) > 1e-12 ? String(+k.toFixed(10)) : null; } catch { return null; } };
  const r = tryN(parse(src).node); if (!r) return null; try { const t = simplifyKeep(r); return ok(t) ?? ok(r); } catch { return ok(r); }
}
import { simplify } from '../expr.ts';
const simplifyKeep = (e: string) => simplify(e);

defineType({
  type: 'tangent', title: 'Tangent line', inside: ['axes'], nouns: ['tangent', 'tangent line', 'slope', 'secant', 'derivative line'],
  doc: 'The tangent to a plot at x. Give h to show the secant through x and x+h closing onto it (the definition of the derivative), or sweep to move the tangent along the curve. Exports slope.',
  schema: { on: s.ref(['axes'], { req: true }), plot: s.ref(['plot'], { req: true }), x: s.num({ def: 1, say: ['point', 'x'] }), h: s.num({ say: ['h', 'step'], doc: 'secant offset; play shrinks it to 0' }), sweep: range('slide x across this range on play'), color: colour }, exports: 'slope, y', example: { on: 'axes1', plot: 'f', x: 1, h: 1.5 },
  compute: (p, { get }) => { const q = get(p.plot); if (!q?.out?.expr) throw new Error(`"${p.plot}" is not a function plot`); const f = q.out.f; const at = (x: number) => (f(x + 1e-5) - f(x - 1e-5)) / 2e-5; const y = f(p.x), m = +at(p.x).toFixed(8); if (!Number.isFinite(m) || !Number.isFinite(y)) throw new Error(`${q.out.expr} has no tangent at x = ${p.x}`); const l = (f(p.x) - f(p.x - 1e-4)) / 1e-4, r = (f(p.x + 1e-4) - f(p.x)) / 1e-4; return { out: { f, at, y, slope: m, value: m, dur: p.h || p.sweep ? 6 : 0 }, issues: Math.abs(l - r) > 0.05 * (1 + Math.abs(l)) ? [{ severity: 'check', text: `${q.out.expr} has a corner at x = ${p.x}: slope ${fmt(l)} on the left, ${fmt(r)} on the right.` }] : [] }; },
  durOn: o => o.dur,
  tell: ({ p, out }) => `tangent to ${p.plot.replace(/_/g, ' ')} at x = ${fmt(p.x)}, slope ${fmt(out.slope, 3)}`,
  drawOn: k => {
    const { p, out, frame: F, t } = k; const u = Number.isFinite(t) && out.dur ? Math.min(1, t / out.dur) : 1; const c: Color = p.color ?? 'yellow'; const x = p.sweep ? p.sweep[0] + (p.sweep[1] - p.sweep[0]) * (Number.isFinite(t) ? u : 0.7) : p.x; const y = out.f(x), m = out.at(x); const L = (F.x[1] - F.x[0]) * 0.42; const [a, b] = F.at(x, y); const ln = (id: string, sl: number, cc: Color, w: number, o = {}) => M.line(id, ...F.at(x - L, y - L * sl), ...F.at(x + L, y + L * sl), cc, w, { z: 7, ...o });
    const o: Mark[] = []; if (p.h) { const h = p.h * (Number.isFinite(t) ? (1 - u) ** 2 : 1); if (Math.abs(h) > 1e-3) { const y2 = out.f(x + h), sm = (y2 - y) / h; const q = F.at(x + h, y2); o.push(ln('sec', sm, 'coral', 2.4), M.path('rr', [a, b, F.at(x + h, y)[0], b, ...q], { stroke: 'coral', w: 1.6, dash: [5, 4], z: 6 }), M.circle('q', ...q, 5.5, { fill: 'coral', fo: 1, z: 8 }), tag('sm', ...q, `\\frac{\\Delta y}{\\Delta x}=${num(sm, 3)}`, 'coral', { math: true, size: 17 })); } }
    o.push(ln('t', m, c, 3, { o: p.h && !Number.isFinite(t) ? 0.8 : 1 }), M.circle('p', a, b, 6, { fill: c, fo: 1, z: 9 }), tag('m', a, b, `\\text{slope }${num(m, 3)}`, c, { math: true, size: 18, dir: m > 0 ? [-1, -1] : [1, -1], r: 12, part: 'slope' })); return o;
  },
});
defineType({
  type: 'area', title: 'Area under a curve', inside: ['axes'], nouns: ['shading', 'shaded area', 'shaded region', 'area', 'riemann sum', 'rectangles', 'area under the curve', 'integral area'],
  doc: 'The area under a plot between from and to. With n, shows a Riemann sum with n rectangles beside the exact value; raise n to see it converge.',
  schema: { on: s.ref(['axes'], { req: true }), plot: s.ref(['plot'], { req: true }), from: s.num({ def: 0, say: ['lower limit', 'start'] }), to: s.num({ def: 1, say: ['upper limit', 'end'] }), n: s.num({ int: true, min: 0, max: 500, def: 0, say: ['rectangles', 'number of rectangles', 'n'] }), rule: s.one(['left', 'right', 'mid', 'trapezoid'], { def: 'left' }) }, exports: 'value, sum', example: { on: 'axes1', plot: 'f', from: 0, to: 2, n: 8 },
  compute: (p, { get }) => { const f = get(p.plot)?.out?.f; if (!f) throw new Error(`"${p.plot}" is not a function plot`); const q = N.integrate(f, p.from, p.to); const w = (p.to - p.from) / (p.n || 1); let S = 0; for (let i = 0; i < p.n; i++) { const a = p.from + i * w; S += w * (p.rule === 'left' ? f(a) : p.rule === 'right' ? f(a + w) : p.rule === 'mid' ? f(a + w / 2) : (f(a) + f(a + w)) / 2); } return { out: { f, value: q.value, sum: S, w, ground: true }, issues: q.converged ? [] : [{ severity: 'check', text: 'This area is not finite.' }] }; },
  tell: ({ p, out, label }) => `${label ? label + ': ' : ''}area under ${p.plot.replace(/_/g, ' ')} from ${fmt(p.from)} to ${fmt(p.to)}: ${fmt(out.value, 4)}${p.n ? `, estimated with ${p.n} rectangles as ${fmt(out.sum, 4)}` : ''}`,
  drawOn: k => { const { p, out, frame: F } = k; const c = col(k as any), f = out.f; const o: Mark[] = []; if (p.n) for (let i = 0; i < p.n; i++) { const a = p.from + i * out.w, b = a + out.w; const h1 = p.rule === 'left' ? f(a) : p.rule === 'right' ? f(b) : p.rule === 'mid' ? f(a + out.w / 2) : f(a), h2 = p.rule === 'trapezoid' ? f(b) : h1; o.push(M.fill(`r${i}`, [...F.at(a, 0), ...F.at(a, h1), ...F.at(b, h2), ...F.at(b, 0)], c, 0.28, { stroke: c, w: p.n > 60 ? 0.6 : 1.4, z: 3 })); } else { const q: number[] = [...F.at(p.from, 0)]; for (let i = 0; i <= 120; i++) { const x = p.from + ((p.to - p.from) * i) / 120; q.push(...F.at(x, f(x))); } q.push(...F.at(p.to, 0)); o.push(M.fill('a', q, c, 0.3, { z: 3 })); } /* Where the region is highest, not in its thin end. */ let mx = (p.from + p.to) / 2; if (!p.n) { let S = 0, w = 0; for (let i = 0; i <= 40; i++) { const x = p.from + ((p.to - p.from) * i) / 40, y = Math.abs(f(x)); if (Number.isFinite(y)) { S += y; w += x * y; } } if (S) mx = w / S; } const m = F.at(mx, f(mx) / 2); const who = k.label && !/\\|^area/i.test(k.label) ? plain(k.label).split(/ ?[=:(,] ?/)[0].slice(0, 28) : ''; o.push(tag('v', ...m, who && !p.n ? `${who} = ${num(out.value, 3)}` : p.n ? `S_{${p.n}}=${num(out.sum, 4)}\\quad \\text{exact }${num(out.value, 4)}` : `\\text{area}=${num(out.value, 4)}`, 'ink', who && !p.n ? { size: 15.5, dir: [0, 1], r: 30 } : { math: true, size: 17, r: 2 })); return o; },
});
defineType({
  type: 'crossing', title: 'Intersection', inside: ['axes'], nouns: ['intersection', 'equilibrium', 'crossing', 'crossing point'],
  doc: 'Where two plots meet, solved numerically and kept live as either changes. Use for equilibria, break-even points and solutions of f(x)=g(x). Exports x, y.',
  schema: { on: s.ref(['axes'], { req: true }), a: s.ref(['plot'], { req: true }), b: s.ref(['plot'], { req: true }), name: s.str({ def: '' }), coords: s.bool({ doc: 'write the numbers beside the point; by default only when both axes have numbers. false when the curves are only sketched' }), guides: s.bool({ def: true }) }, exports: 'x, y', example: { on: 'market', a: 'supply', b: 'demand', name: 'Equilibrium' },
  compute: (p, { get }) => { const f = get(p.a)?.out?.f, g = get(p.b)?.out?.f, x = get(p.on)?.p.x ?? [-5, 5]; if (!f || !g) throw new Error('needs two function plots'); const r = N.roots(q => f(q) - g(q), x[0], x[1]); const H = get(p.on)?.p; return { out: { say: p.coords ?? (H?.xticks !== false && H?.yticks !== false), roots: r.map(q => [q, f(q)]), x: r[0], y: r.length ? f(r[0]) : undefined }, issues: r.length ? [] : [{ severity: 'info', text: 'These two curves do not meet in the visible range.' }] }; },
  tell: ({ p, out }) => out.roots.length && !out.say ? `${p.name || 'intersection'} marked where ${p.a.replace(/_/g, ' ')} and ${p.b.replace(/_/g, ' ')} meet` : `${p.name || 'intersection'}: ${out.roots.length ? out.roots.slice(0, 8).map((q: number[]) => `(${fmt(q[0])}, ${fmt(q[1])})`).join(' and ') : 'none in view'}`,
  drawOn: ({ p, out, frame: F, ghosts }) => { const o: Mark[] = []; out.roots.slice(0, 8).forEach((r: number[], i: number) => { const [a, b] = F.at(r[0], r[1]); if (p.guides) o.push(M.path(`g${i}`, [F.at(0, 0)[0] < F.plot[0] ? F.plot[0] : F.at(0, 0)[0], b, a, b, a, Math.min(F.plot[1] + F.plot[3], F.at(0, 0)[1])], { stroke: 'yellow', w: 1.4, dash: [4, 4] })); o.push(M.circle(`d${i}`, a, b, 6.5, { fill: 'yellow', fo: 1, z: 8 }), ...(out.say || p.name ? [tag(`t${i}`, a, b, [p.name, out.say && `(${fmt(r[0])}, ${fmt(r[1])})`].filter(Boolean).join(' '), 'yellow', { size: 15, dir: [1, 0], r: 9 })] : [])); }); return o; },
});
