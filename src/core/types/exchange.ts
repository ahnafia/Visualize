/** Messages between parties, on a clock. The times are worked out from who answers what, so nothing is ever answered before it has arrived. */
import { defineType } from '../types.ts';
import { s } from '../schema.ts';
import { M, fit, hue, textW, wrap, bounds, type Mark, type Color, type Drawing } from '../marks.ts';
import { colour } from './general.ts';

const PARTY = s.obj({ id: s.str({ req: true }), text: s.str({ req: true }), color: colour });
const MSG = s.obj({ id: s.str({ req: true }), from: s.str({ req: true }), to: s.str({ req: true, doc: 'the same as from for something a party does by itself' }), text: s.str({ doc: 'a few words' }), after: s.str({ doc: 'id of the message this one answers. It cannot leave before that one has arrived' }), lost: s.bool({ doc: 'never arrives' }), wait: s.str({ max: 40, doc: 'what the sender waited for first, such as "timeout"' }), color: colour });
const FLIGHT = 44, STEP = 38, PAUSE = 26, TOP = 40;

defineType({
  type: 'exchange', title: 'Exchange', nouns: ['exchange', 'sequence diagram', 'message sequence', 'handshake', 'protocol', 'back and forth', 'conversation'],
  doc: 'Messages passing between two or more parties as time runs down the page: network protocols, letters and offers, a call to an office, signals between organs, a trade in steps. Positions and times are computed. List messages in the order they are sent, and give "after" to every one that answers another; several sent without waiting for an answer simply follow one another. For "what if this one is lost", branch and set lost:true with set_messages: whatever answered it goes by itself. A message sent again is a new message.',
  schema: { parties: s.arr(PARTY, { req: true, min: 2, max: 6 }), messages: s.arr(MSG, { req: true, max: 30 }), title: s.str(), set_messages: s.arr(s.any(), { doc: 'patch: new or changed messages by id; "before":"id" puts a new one earlier' }), remove: s.arr(s.str(), { doc: 'patch: message ids' }) },
  example: { parties: [{ id: 'a', text: 'Buyer' }, { id: 'b', text: 'Seller' }], messages: [{ id: 'offer', from: 'a', to: 'b', text: 'offer: 90' }, { id: 'counter', from: 'b', to: 'a', text: 'counter-offer: 110', after: 'offer' }] },
  patch: (p, q) => {
    const { set_messages, remove, ...rest } = q; const L = [...(q.messages ?? p.messages)]; const fell = new Set<string>();
    for (const raw of set_messages ?? []) { const { before, ...m } = raw; const i = L.findIndex(x => x.id === m.id); if (i >= 0) { if (m.lost && !L[i].lost) fell.add(m.id); L[i] = { ...L[i], ...m }; } else { const j = before ? L.findIndex(x => x.id === before) : -1; j < 0 ? L.push(m) : L.splice(j, 0, m); } }
    const gone = new Set<string>(remove ?? []); const kept = new Set((set_messages ?? []).map((m: any) => m.id));
    // An answer to something that never came is never sent.
    for (let again = true; again;) { again = false; L.forEach((m, i) => { if (gone.has(m.id) || kept.has(m.id)) return; const to = m.after ?? (L[i - 1] && L[i - 1].to === m.from && L[i - 1].from !== m.from ? L[i - 1].id : undefined); if (to && (fell.has(to) || gone.has(to))) { gone.add(m.id); again = true; } }); }
    return set_messages || remove ? { ...rest, messages: L.filter(m => !gone.has(m.id)) } : q;
  },
  compute: p => {
    const who = new Set<string>(p.parties.map((x: any) => x.id)); if (who.size < p.parties.length) throw new Error('two parties share an id'); const at = new Map<string, any>(); const free = new Map<string, number>(); let order = 0;
    p.messages.forEach((m: any, i: number) => {
      for (const k of ['from', 'to']) if (!who.has(m[k])) throw new Error(`message "${m.id}" names "${m[k]}", which is not one of the parties`); if (at.has(m.id)) throw new Error(`two messages share the id "${m.id}"`);
      const a = m.after ? at.get(m.after) : undefined; if (m.after && !a) throw new Error(`"${m.id}" answers "${m.after}", which must stand earlier in the list`); if (a?.m.lost) throw new Error(`"${m.after}" is lost, so "${m.id}" cannot answer it`); if (a && a.m.to !== m.from) throw new Error(`"${m.after}" goes to "${a.m.to}", so "${m.from}" cannot answer it`);
      const last = p.messages[i - 1] ? at.get(p.messages[i - 1].id) : undefined;
      // Without "after", whoever was just written to is taken to be answering.
      let t = free.get(m.from) ?? 0; if (a) t = Math.max(t, a.end + PAUSE); else if (last && !last.m.lost && last.m.to === m.from) t = Math.max(t, last.end + PAUSE); else if (last && last.m.from !== m.from) t = Math.max(t, last.t + STEP); if (!a) t = Math.max(t, order); if (m.wait) t += 46;
      const self = m.from === m.to, end = self ? t : t + FLIGHT; at.set(m.id, { m, t, end, since: m.wait ? (free.get(m.from) ?? t) - STEP : undefined }); free.set(m.from, t + STEP); if (!m.after) order = t;
    });
    return { out: { at: [...at.values()], end: Math.max(0, ...[...at.values()].map(x => x.end)), value: at.size } };
  },
  draw: ({ p, out }) => {
    const P = p.parties, ix = new Map<string, number>(P.map((x: any, i: number) => [x.id, i])); const col = (i: number): Color => P[i].color ?? hue(i); const A = out.at as any[]; const at = (x: any) => ({ i: ix.get(x.m.from)!, j: ix.get(x.m.to)! });
    // Where arrows cross, words between the lines could belong to either: they go outside, at the sender's end.
    const crossed = (x: any) => { const { i, j } = at(x); return i !== j && A.some(y => { if (y === x || y.m.from === y.m.to) return false; const o = at(y); if (Math.min(i, j) !== Math.min(o.i, o.j) || Math.max(i, j) !== Math.max(o.i, o.j)) return false; return i !== o.i ? x.t < y.end && y.t < x.end : Math.abs(x.t - y.t) < STEP + 1; }); };
    const outer = (x: any) => { const { i } = at(x); return crossed(x) && (i === 0 || i === P.length - 1); };
    const X: number[] = [0]; for (let k = 1; k < P.length; k++) { let w = Math.max(250, (textW(P[k - 1].text, 17, 600) + textW(P[k].text, 17, 600)) / 2 + 40); for (const x of A) { const { i, j } = at(x); const words = textW(x.m.text ?? '', 14.5) + (x.m.lost ? 70 : 0); if (i !== j && Math.min(i, j) === k - 1 && !outer(x)) w = Math.max(w, words / Math.abs(i - j) + 56); if (i === j && i === k - 1) w = Math.max(w, Math.min(170, words) + 40); } X.push(X[k - 1] + Math.min(520, w)); }
    const m: Mark[] = [], parts: Drawing['parts'] = {}, Y = (t: number) => TOP + t, foot = Y(out.end) + 30;
    P.forEach((q: any, i: number) => { m.push(M.text(`p:${q.id}`, X[i], 12, q.text, 17, col(i), 'c', { weight: 600, part: q.id }), M.line(`l:${q.id}`, X[i], 24, X[i], foot, col(i), 2, { o: 0.75, part: q.id })); parts![q.id] = { x: X[i], y: 8, r: 40, say: [q.text.toLowerCase()] }; });
    for (const x of A) {
      const { i, j } = at(x), q = x.m, c: Color = q.color ?? (q.lost ? 'coral' : col(i)), y0 = Y(x.t), y1 = Y(x.end); const o = { part: q.id };
      if (x.since !== undefined) { const side = i === P.length - 1 ? 1 : -1, bx = X[i] + side * 14, y = Y(Math.max(0, x.since)); m.push(M.line(`w:${q.id}`, bx, y, bx, y0, 'yellow', 3), M.text(`wt:${q.id}`, bx + side * 8, (y + y0) / 2 + 5, q.wait, 14, 'yellow', side > 0 ? 'l' : 'r', { halo: true })); }
      if (i === j) { const right = i < P.length - 1 || P.length === 1 ? 1 : -1; m.push(M.circle(`d:${q.id}`, X[i], y0, 5, { fill: c, fo: 1, ...o })); wrap(q.text ?? '', 14.5, 170).forEach((s, k) => m.push(M.text(`t:${q.id}.${k}`, X[i] + right * 12, y0 + 5 + k * 18, s, 14.5, c, right > 0 ? 'l' : 'r', { halo: true, ...o }))); parts![q.id] = { x: X[i], y: y0, r: 20, say: [(q.text ?? q.id).toLowerCase()] }; continue; }
      const f = q.lost ? 0.6 : 1, d = Math.sign(X[j] - X[i]), xe = X[i] + (X[j] - X[i]) * f, ye = y0 + (y1 - y0) * f; m.push(M.arrow(`m:${q.id}`, X[i], y0, q.lost ? xe : xe - d * 2, ye, c, 2.4, { dash: q.lost ? [7, 5] : undefined, z: 3, ...o }));
      if (q.lost) m.push(M.line(`x1:${q.id}`, xe + d * 6, ye - 6, xe + d * 20, ye + 8, 'coral', 3), M.line(`x2:${q.id}`, xe + d * 20, ye - 6, xe + d * 6, ye + 8, 'coral', 3), M.text(`xl:${q.id}`, xe + d * 26, ye + 6, 'lost', 14.5, 'coral', d > 0 ? 'l' : 'r', { halo: true }));
      if (q.text) { const w = textW(q.text, 14.5); if (outer(x)) m.push(M.text(`t:${q.id}`, X[i] - d * 12, y0 + 5, q.text, 14.5, c, d > 0 ? 'r' : 'l', o)); else { const mx = (X[i] + xe) / 2, rise = (Math.abs(ye - y0) / Math.abs(xe - X[i])) * Math.min(w, Math.abs(xe - X[i])) / 2; m.push(M.text(`t:${q.id}`, mx, (y0 + ye) / 2 - rise - 5, q.text, 14.5, c, 'c', { halo: true, z: 6, ...o })); } }
      parts![q.id] = { x: (X[i] + xe) / 2, y: (y0 + ye) / 2, r: 30, say: [(q.text ?? q.id).toLowerCase()] };
    }
    if (p.title) { const [x0, y] = bounds(m); m.push(M.text('title', x0, y - 14, p.title, 18, 'ink', 'l', { weight: 600 })); }
    const name = (i: number) => P[i].text; const list = A.map((x, k) => { const { i, j } = at(x); return `${k + 1}. ${x.m.wait ? `after ${x.m.wait}, ` : ''}${i === j ? `${name(i)}: ${x.m.text ?? ''}` : `${name(i)} to ${name(j)}: ${x.m.text ?? x.m.id.replace(/_/g, ' ')}`}${x.m.lost ? ' (lost on the way)' : ''}`; });
    return fit(m, 14, { parts, alt: `${p.title ?? `Exchange between ${P.map((x: any) => x.text).join(' and ')}`}, in order of time. ${list.join('; ')}` });
  },
});
