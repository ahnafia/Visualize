/**
 * What "it", "that one", "the other one" and "as it was" can point at.
 * One account of what was last drawn, changed, marked and taken back, with the values that were replaced. The planner reads it; nothing else guesses.
 */
import type { Board } from '../core/board.ts';
import type { Change, Entry, Id, Node } from '../core/ir.ts';

const cut = (v: unknown, n: number): string => { const s = typeof v === 'string' ? `"${v}"` : JSON.stringify(v) ?? 'nothing'; return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** How a list is told apart: by id, else by the words of the entry. */
const nameOf = (x: any): string | undefined => { if (Array.isArray(x)) { const c = x[0]; return String(c?.text ?? c?.value ?? c ?? ''); } return x && typeof x === 'object' ? x.id ?? (x.from !== undefined && x.to !== undefined ? `${x.from}→${x.to}` : undefined) ?? x.label ?? x.text ?? x.name : undefined; };
/** What a property was and what it became, entry by entry for lists. */
function differ(k: string, was: any, is: any): string[] {
  if (Array.isArray(was) && Array.isArray(is) && [...was, ...is].every(x => nameOf(x) !== undefined)) {
    const A = new Map(was.map(x => [nameOf(x)!, x])), B = new Map(is.map(x => [nameOf(x)!, x])); const o: string[] = [];
    for (const [n, x] of A) if (!B.has(n)) o.push(`${k} "${n}" removed, was ${cut(x, 150)}`); for (const [n, x] of B) { const y = A.get(n); if (y === undefined) o.push(`${k} "${n}" added`); else if (!eq(x, y)) { const f = x && typeof x === 'object' && !Array.isArray(x) ? [...new Set([...Object.keys(x), ...Object.keys(y)])].filter(q => !eq(x[q], y[q])) : []; o.push(f.length ? `${k} "${n}": ${f.map(q => `${q} ${cut(y[q], 40)} → ${cut(x[q], 40)}`).join(', ')}` : `${k} "${n}": ${cut(y, 90)} → ${cut(x, 90)}`); } }
    if (!o.length && !eq(was, is)) o.push(`${k} reordered, was ${was.map(nameOf).join(', ').slice(0, 140)}`); return o;
  }
  if (was && is && typeof was === 'object' && typeof is === 'object' && !Array.isArray(was)) return [...new Set([...Object.keys(was), ...Object.keys(is)])].filter(q => !eq(was[q], is[q])).map(q => `${k}.${q} ${cut(was[q], 50)} → ${cut(is[q], 50)}`);
  return [`${k} ${cut(was, 120)} → ${cut(is, 80)}`];
}
/** One sentence can take several entries. The first state and the last are what count. */
function merge(es: Entry[]): Map<Id, [Node | null, Node | null]> { const m = new Map<Id, [any, any]>(); for (const e of es) for (const [k, a, z] of e.changes as Change[]) if (k[0] === 'n') { const id = k.slice(2), had = m.get(id); m.set(id, [had ? had[0] : a, z]); } return m; }

/** The last things that happened to the board, newest first. */
export function history(b: Board, most = 6): string[] {
  const off = new Set<number>(); for (const e of b.log) { if (e.kind === 'undo') off.add(e.of!); if (e.kind === 'redo') off.delete(e.of!); }
  const steps: { said: string; es: Entry[]; back: boolean }[] = []; for (let i = b.log.length - 1; i >= 0 && steps.length <= most; i--) { const e = b.log[i]; if (e.kind !== 'tx') continue; const top = steps.at(-1); if (top && (e.group ? top.es[0].group === e.group : e.said && top.said === e.said)) top.es.unshift(e); else steps.push({ said: e.said ?? '', es: [e], back: off.has(e.rev) }); }
  const out: string[] = []; for (const s of steps.slice(0, most)) {
    const L: string[] = []; for (const [id, [a, z]] of merge(s.es)) { const on = a && !(a as any).gone, now = z && !(z as any).gone; if (!on && now) L.push(`${a ? 'brought back' : 'drew'} ${id}`); else if (on && !now) L.push(`removed ${id}`); else if (on && now) { const p = [...new Set([...Object.keys(a!.props), ...Object.keys(z!.props)])].filter(k => !eq(a!.props[k], z!.props[k])).flatMap(k => differ(k, a!.props[k], z!.props[k])); if (a!.type !== z!.type) p.unshift(`${a!.type} → ${z!.type}`); if (p.length) L.push(`changed ${id}: ${p.slice(0, 6).join('; ')}${p.length > 6 ? `; and ${p.length - 6} more` : ''}`); else if (!eq(a!.hl, z!.hl) && z!.hl) L.push(`marked ${id}${z!.hl.map(h => (h.part ? ` part ${h.part}` : '')).join()}`); } }
    if (L.length) out.push(`${s.back ? '(taken back again) ' : ''}${s.said ? `"${s.said.slice(0, 100)}": ` : ''}${L.join('. ').slice(0, 700)}`);
  }
  return out;
}
/** What the speaker most likely has in mind: what is marked, and the drawings and parts in the order they were last talked about. */
export function pointing(b: Board): string {
  const marked = b.nodes().flatMap(n => (n.hl ?? []).map(h => `${n.id}${h.part ? ` part ${h.part}` : ''}`)); const seen: Id[] = [];
  for (let i = b.log.length - 1; i >= 0 && seen.length < 4; i--) for (const [k, a, z] of [...b.log[i].changes].reverse() as Change[]) { if (k === 'view' && z?.focus && z.focus.seq !== a?.focus?.seq) { for (const id of z.focus.ids) if (b.node(id) && !seen.includes(id)) seen.push(id); } else if (k[0] === 'n' && b.node(k.slice(2)) && !(a && z && eq(a.props, z.props) && !!a.gone === !!z.gone && eq(a.hl, z.hl)) && !seen.includes(k.slice(2))) seen.push(k.slice(2)); }
  return `${seen.length ? `Last talked about, newest first: ${seen.slice(0, 4).join(', ')}` : ''}${marked.length ? `\nMarked: ${marked.join(', ')}` : ''}`;
}
