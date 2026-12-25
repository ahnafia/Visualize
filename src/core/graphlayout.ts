/** Deterministic graph layouts: layered (Sugiyama), circle, radial, grid and force. */
export interface GN { id: string; w: number; h: number } export interface GE { from: string; to: string }
export type Pt = { x: number; y: number };
type Laid = { pos: Map<string, Pt>; bends: Map<number, Pt[]> };
/** Parts that are not connected to each other are laid out on their own and stacked, so that neither stretches or drifts away from the other. */
export function layered(ns: GN[], es: GE[], dir: 'right' | 'down', gapRank: number | number[] = 90, gapNode = 34): Laid {
  const up = new Map(ns.map(n => [n.id, n.id])); const root = (i: string): string => { while (up.get(i) !== i) i = up.get(i)!; return i; }; for (const e of es) if (up.has(e.from) && up.has(e.to)) up.set(root(e.to), root(e.from));
  const parts = new Map<string, GN[]>(); for (const n of ns) { const r = root(n.id); (parts.get(r) ?? parts.set(r, []).get(r)!).push(n); } if (parts.size < 2 || Array.isArray(gapRank)) return connected(ns, es, dir, gapRank, gapNode);
  const pos = new Map<string, Pt>(), bends = new Map<number, Pt[]>(); let at = 0, was = 0;
  for (const part of parts.values()) {
    const idx = es.map((e, i) => [e, i] as const).filter(([e]) => part.some(n => n.id === e.from)); const r = connected(part, idx.map(x => x[0]), dir, gapRank, gapNode); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of part) { const p = r.pos.get(n.id)!; x0 = Math.min(x0, p.x - n.w / 2); x1 = Math.max(x1, p.x + n.w / 2); y0 = Math.min(y0, p.y - n.h / 2); y1 = Math.max(y1, p.y + n.h / 2); } for (const b of r.bends.values()) for (const p of b) { x0 = Math.min(x0, p.x - 7); x1 = Math.max(x1, p.x + 7); y0 = Math.min(y0, p.y - 7); y1 = Math.max(y1, p.y + 7); }
    if (was) at += Math.max(was, part.length) > 1 ? gapNode + 22 : gapNode; was = part.length; const move = (p: Pt): Pt => (dir === 'right' ? { x: p.x - x0, y: p.y - y0 + at } : { x: p.x - x0 + at, y: p.y - y0 }); for (const n of part) pos.set(n.id, move(r.pos.get(n.id)!)); for (const [i, b] of r.bends) bends.set(idx[i][1], b.map(move)); at += dir === 'right' ? y1 - y0 : x1 - x0;
  }
  return { pos, bends };
}
function connected(ns: GN[], es: GE[], dir: 'right' | 'down', gapRank: number | number[], gapNode: number): Laid {
  const ids = new Map(ns.map(n => [n.id, n])); const out = new Map<string, string[]>(ns.map(n => [n.id, []])); const flip = new Set<number>(); const st = new Map<string, number>();
  es.forEach(e => out.get(e.from)?.push(e.to)); const rank = new Map<string, number>();
  const back = new Set<string>(); const dfs = (u: string) => { st.set(u, 1); for (const v of out.get(u) ?? []) { if (st.get(v) === 1) back.add(u + '>' + v); else if (!st.has(v)) dfs(v); } st.set(u, 2); }; const indeg = new Map(ns.map(n => [n.id, 0])); es.forEach(e => e.from !== e.to && indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1)); for (const n of [...ns].sort((a, b) => +(indeg.get(a.id)! > 0) - +(indeg.get(b.id)! > 0))) if (!st.has(n.id)) dfs(n.id);
  es.forEach((e, i) => back.has(e.from + '>' + e.to) && flip.add(i)); const E = es.map((e, i) => (flip.has(i) ? { from: e.to, to: e.from } : e)).map((e, i) => ({ ...e, i })).filter(e => e.from !== e.to && ids.has(e.from) && ids.has(e.to));
  for (const n of ns) rank.set(n.id, 0); for (let k = 0; k < ns.length; k++) { let ch = false; for (const e of E) if (rank.get(e.to)! < rank.get(e.from)! + 1) { rank.set(e.to, rank.get(e.from)! + 1); ch = true; } if (!ch) break; }
  // pull sources next to what they feed
  for (const n of ns) if (!E.some(e => e.to === n.id)) { const t = E.filter(e => e.from === n.id).map(e => rank.get(e.to)!); if (t.length) rank.set(n.id, Math.min(...t) - 1); }
  const R = Math.max(0, ...rank.values()); const L: string[][] = Array.from({ length: R + 1 }, () => []); for (const n of ns) L[rank.get(n.id)!].push(n.id);
  const size = new Map<string, { w: number; h: number }>(ns.map(n => [n.id, n])); const links: [string, string][] = []; const chain = new Map<number, string[]>();
  for (const e of E) { let p = e.from; const c: string[] = []; for (let r = rank.get(e.from)! + 1; r < rank.get(e.to)!; r++) { const d = `~${e.i}.${r}`; size.set(d, { w: 14, h: 14 }); L[r].push(d); links.push([p, d]); c.push(d); p = d; } links.push([p, e.to]); chain.set(e.i, flip.has(e.i) ? c.reverse() : c); }
  const up = new Map<string, string[]>(), dn = new Map<string, string[]>(); for (const [a, b] of links) { (dn.get(a) ?? dn.set(a, []).get(a)!).push(b); (up.get(b) ?? up.set(b, []).get(b)!).push(a); }
  const idx = () => new Map(L.flatMap(l => l.map((n, i) => [n, i] as const)));
  const cross = () => { const q = idx(); let c = 0; const by = new Map<number, [number, number][]>(); const rk = new Map(L.flatMap((l, r) => l.map(n => [n, r] as const))); for (const [a, b] of links) (by.get(rk.get(a)!) ?? by.set(rk.get(a)!, []).get(rk.get(a)!)!).push([q.get(a)!, q.get(b)!]); for (const v of by.values()) for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) if ((v[i][0] - v[j][0]) * (v[i][1] - v[j][1]) < 0) c++; return c; };
  let best = L.map(l => [...l]), bc = cross(); for (let it = 0; it < 12 && bc; it++) { const down = it % 2 === 0; for (let k = 0; k <= R; k++) { const r = down ? k : R - k; const q = idx(); const m = (n: string) => { const a = (down ? up : dn).get(n) ?? []; return a.length ? a.reduce((s, x) => s + q.get(x)!, 0) / a.length : q.get(n)!; }; L[r] = L[r].map(n => [n, m(n)] as const).sort((a, b) => a[1] - b[1]).map(x => x[0]); } const c = cross(); if (c < bc) { bc = c; best = L.map(l => [...l]); } }
  const H = dir === 'right'; const cs = (n: string) => (H ? size.get(n)!.h : size.get(n)!.w), ms = (n: string) => (H ? size.get(n)!.w : size.get(n)!.h); const C = new Map<string, number>(); for (const l of best) { let y = 0; for (const n of l) { C.set(n, y + cs(n) / 2); y += cs(n) + gapNode; } const mid = (y - gapNode) / 2; for (const n of l) C.set(n, C.get(n)! - mid); }
  for (let it = 0; it < 30; it++) for (const l of it % 2 ? best : [...best].reverse()) { const want = l.map(n => { const a = [...(up.get(n) ?? []), ...(dn.get(n) ?? [])]; return a.length ? a.reduce((s, x) => s + C.get(x)!, 0) / a.length : C.get(n)!; }); const y = [...want]; for (let i = 1; i < l.length; i++) y[i] = Math.max(y[i], y[i - 1] + (cs(l[i - 1]) + cs(l[i])) / 2 + gapNode); const sh = l.length ? y.reduce((s, v, i) => s + v - want[i], 0) / l.length : 0; l.forEach((n, i) => C.set(n, y[i] - sh)); }
  const pos = new Map<string, Pt>(); let m = 0; best.forEach((l, r) => { const w = Math.max(0, ...l.map(ms)); for (const n of l) pos.set(n, H ? { x: m + w / 2, y: C.get(n)! } : { x: C.get(n)!, y: m + w / 2 }); m += w + (Array.isArray(gapRank) ? gapRank[r] ?? 90 : gapRank); });
  return { pos, bends: new Map([...chain].map(([i, c]) => [i, c.map(d => pos.get(d)!)])) };
}
/** The longest loop that can be followed along the arrows, starting from its earliest node. */
export function loop(ns: GN[], es: GE[]): string[] | undefined {
  const out = new Map<string, string[]>(ns.map(n => [n.id, []])); for (const e of es) if (e.from !== e.to && out.has(e.to)) out.get(e.from)?.push(e.to); const at = new Map(ns.map((n, i) => [n.id, i])); let best: string[] = [], left = 30000;
  for (const n of ns) { const path = [n.id], on = new Set(path); const go = (u: string) => { if (left-- < 0) return; for (const v of out.get(u)!) { if (v === n.id && path.length > best.length) best = [...path]; if (on.has(v) || at.get(v)! < at.get(n.id)!) continue; path.push(v); on.add(v); go(v); path.pop(); on.delete(v); } }; go(n.id); }
  return best.length >= 3 ? best : undefined;
}
/** A cycle drawn as one: the loop itself is the ring, in order, and everything else stands outside it, next to what it touches. */
export function ring(ns: GN[], es: GE[], gap = 26): Map<string, Pt> {
  const l = loop(ns, es); if (!l) return circle(ns, undefined, gap); const by = new Map(ns.map(n => [n.id, n])); const pos = circle(l.map(i => by.get(i)!), undefined, gap); const R = Math.max(...[...pos.values()].map(p => Math.hypot(p.x, p.y))); let rest = ns.filter(n => !pos.has(n.id));
  while (rest.length) {
    const near = (n: GN) => es.flatMap(e => (e.from === n.id && pos.has(e.to) ? [pos.get(e.to)!] : e.to === n.id && pos.has(e.from) ? [pos.get(e.from)!] : [])); const n = rest.find(x => near(x).length) ?? rest[0]; rest = rest.filter(x => x !== n); const N = near(n); const sx = N.reduce((s, p) => s + p.x, 0), sy = N.reduce((s, p) => s + p.y, 0); const a0 = N.length ? (Math.hypot(sx, sy) > 1 ? Math.atan2(sy, sx) : Math.atan2(N[0].y, N[0].x)) : Math.PI / 2; let put: Pt | undefined;
    for (let k = 0; k < 6 && !put; k++) for (const da of [0, 0.3, -0.3, 0.6, -0.6, 0.95, -0.95, 1.4, -1.4]) { const r = R + 70 + k * 60 + (Math.abs(Math.cos(a0 + da)) * n.w) / 2; const p = { x: r * 1.12 * Math.cos(a0 + da), y: r * Math.sin(a0 + da) }; if ([...pos].every(([i, q]) => Math.abs(p.x - q.x) > (n.w + by.get(i)!.w) / 2 + 26 || Math.abs(p.y - q.y) > (n.h + by.get(i)!.h) / 2 + 26)) { put = p; break; } }
    pos.set(n.id, put ?? { x: 0, y: R + 80 + pos.size * 60 });
  }
  return pos;
}
export function circle(ns: GN[], r?: number, gap = 26): Map<string, Pt> { const R = r ?? Math.max(110, (ns.reduce((s, n) => s + Math.hypot(n.w, n.h) + gap, 0)) / (2 * Math.PI)); return new Map(ns.map((n, i) => { const a = -Math.PI / 2 + (2 * Math.PI * i) / ns.length; return [n.id, { x: R * Math.cos(a) * 1.12, y: R * Math.sin(a) }]; })); }
export function radial(ns: GN[], hub: string): Map<string, Pt> { const rest = ns.filter(n => n.id !== hub); const m = circle(rest, Math.max(170, (rest.reduce((s, n) => s + Math.hypot(n.w, n.h) + 16, 0)) / (2 * Math.PI) + 20)); m.set(hub, { x: 0, y: 0 }); return m; }
export function force(ns: GN[], es: GE[]): Map<string, Pt> {
  const p = circle(ns); const id = ns.map(n => n.id); const K = 60 + ns.reduce((s, n) => s + n.w, 0) / ns.length;
  for (let it = 0; it < 260; it++) { const F = new Map(id.map(i => [i, { x: 0, y: 0 }])); for (let i = 0; i < id.length; i++) for (let j = i + 1; j < id.length; j++) { const a = p.get(id[i])!, b = p.get(id[j])!; let dx = a.x - b.x, dy = a.y - b.y; const d = Math.hypot(dx, dy) || 1; const f = (K * K) / d / d; dx *= f; dy *= f; F.get(id[i])!.x += dx; F.get(id[i])!.y += dy; F.get(id[j])!.x -= dx; F.get(id[j])!.y -= dy; }
    for (const e of es) { const a = p.get(e.from), b = p.get(e.to); if (!a || !b || a === b) continue; const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, f = d / K; F.get(e.from)!.x += dx * f; F.get(e.from)!.y += dy * f; F.get(e.to)!.x -= dx * f; F.get(e.to)!.y -= dy * f; }
    const T = 24 * (1 - it / 260) + 0.4; for (const i of id) { const f = F.get(i)!, l = Math.hypot(f.x, f.y) || 1, m = Math.min(l * 0.1, T); const q = p.get(i)!; q.x += (f.x / l) * m; q.y += (f.y / l) * m; } }
  for (let it = 0; it < 60; it++) for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) { const a = p.get(id[i])!, b = p.get(id[j])!; const ox = (ns[i].w + ns[j].w) / 2 + 24 - Math.abs(a.x - b.x), oy = (ns[i].h + ns[j].h) / 2 + 24 - Math.abs(a.y - b.y); if (ox > 0 && oy > 0) { if (ox < oy) { const s = a.x < b.x ? -1 : 1; a.x += (s * ox) / 2; b.x -= (s * ox) / 2; } else { const s = a.y < b.y ? -1 : 1; a.y += (s * oy) / 2; b.y -= (s * oy) / 2; } } }
  return p;
}
/** Where a ray from the centre of a box towards q leaves the box. */
export function edgeOf(c: Pt, w: number, h: number, q: Pt, round = false, pad = 5): Pt { const dx = q.x - c.x, dy = q.y - c.y; if (!dx && !dy) return c; if (round) { const a = w / 2 + pad, b = h / 2 + pad, k = 1 / Math.sqrt((dx * dx) / (a * a) + (dy * dy) / (b * b)); return { x: c.x + dx * k, y: c.y + dy * k }; } const k = Math.min((w / 2 + pad) / Math.abs(dx || 1e-9), (h / 2 + pad) / Math.abs(dy || 1e-9)); return { x: c.x + dx * k, y: c.y + dy * k }; }
