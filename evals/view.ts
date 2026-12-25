/**
 * npm run eval:view -- --logs=folder [--only=turns-dev] [--case=words] [--tag=name] [--shots=folder] [--workers=4] [--sample=5]  (every fifth lecture: about a minute)
 * What each person would have on their screen. Replays lectures kept by `npm run eval -- --logs=folder` through the real server into real
 * browser windows, waits after each sentence until the view is still, and looks at what is in it. Needs `npm run build` and Playwright.
 * It measures the camera only: whether a drawing can be read in itself is judged by src/core/inspect.ts.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Entry } from '../src/core/index.ts';
import { start } from '../src/server/main.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const arg = (k: string) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=').slice(1).join('='); const logs = arg('logs'); if (!logs) { console.error('Give --logs=folder, as written by npm run eval -- --logs=folder'); process.exit(1); }
const only = arg('only'), pick = arg('case'), shots = arg('shots'), run = arg('run') ?? '0'; if (shots) mkdirSync(shots, { recursive: true });
interface Seat { name: string; w: number; h: number; q: string; reduced?: boolean; touch?: boolean }
/** Two rooms: only one person teaches in each, and everyone else follows that view. */
const ROOMS: Seat[][] = [
  [{ name: 'instructor', w: 1440, h: 900, q: '' }, { name: 'student', w: 1280, h: 800, q: '?student' }, { name: 'projector', w: 1920, h: 1080, q: '?screen' }, { name: 'phone', w: 390, h: 844, q: '?student', touch: true }],
  [{ name: 'reduced', w: 1112, h: 834, q: '', reduced: true }, { name: 'phone-wide', w: 844, h: 390, q: '?student', touch: true }],
];
/** What is wrong with the view, for the drawings this sentence changed (`ids`). Runs in the page. */
const look = (ids: string[]) => {
  const { stage } = (window as any).chalk, b = stage.board, c = stage.cam, W = innerWidth, H = innerHeight; const bad: string[] = []; const X = (v: number) => (v - c.x) * c.s + W / 2, Y = (v: number) => (v - c.y) * c.s + H / 2;
  const roots = b.roots().filter((n: any) => n.pos); if (!roots.length) return bad; const T = b.view.topic;
  /* what stands in front of the board */ const over = ['.dock', '.banner', '.cap', '.top .pill'].flatMap(q => [...document.querySelectorAll<HTMLElement>(q)]).filter(e => !e.hidden && getComputedStyle(e).opacity !== '0').map(e => e.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0);
  const box = (id: string) => { const q = b.box(id); return { x0: X(q.x), y0: Y(q.y), x1: X(q.x + q.w), y1: Y(q.y + q.h) }; }; const share = (q: any) => { const w = Math.min(W, q.x1) - Math.max(0, q.x0), h = Math.min(H, q.y1) - Math.max(0, q.y0); return w <= 0 || h <= 0 ? 0 : (w * h) / ((q.x1 - q.x0) * (q.y1 - q.y0)); };
  if (!roots.some((n: any) => { const q = box(n.id), w = Math.min(W, q.x1) - Math.max(0, q.x0), h = Math.min(H, q.y1) - Math.max(0, q.y0); return share(q) > 0.4 || w > 0 && h > 0 && w * h > 0.25 * W * H; })) return ['empty: no drawing in view'];
  const main = [...new Set(ids.filter(i => b.node(i)).map(i => b.rootOf(i).id))] as string[]; let seen = 0;
  for (const id of main) {
    const q = box(id), s = share(q), n = b.node(id); if (s < 0.97) { /* too large to be read whole on this screen is a reason; anything else is a cut */ const D = b.drawing(id), z = Math.min((W - 20) / D.w, (H - 40) / D.h), sizes = D.marks.filter((m: any) => m.t === 'text' && !m.lod).map((m: any) => m.size); const least = sizes.length ? Math.min(...sizes) : 20; if (s > 0) seen++; if (main.length === 1 || s > 0.04) bad.push(z * least < 9 && s > 0.2 ? 'large: only part of a drawing that does not fit' : s <= 0.04 ? 'missed: what changed is not in view' : 'cut: what changed is sliced by the edge'); continue; } seen++;
    const area = (q.x1 - q.x0) * (q.y1 - q.y0); if (over.some(r => { const w = Math.min(r.right, q.x1) - Math.max(r.left, q.x0), h = Math.min(r.bottom, q.y1) - Math.max(r.top, q.y0); return w > 0 && h > 0 && w * h > Math.min(0.06 * area, 0.4 * r.width * r.height); })) bad.push('covered: a control lies over what changed');
    const t = stage.textPx?.(id) ?? b.drawing(id).marks.filter((m: any) => m.t === 'text' && !m.lod && m.s.trim()).map((m: any) => m.size * c.s * (n.collapsed ? 0.4 : 1)).sort((a: number, z: number) => a - z); if (t.length && t[Math.floor(t.length * 0.3)] < 9) bad.push('tiny: text under 9 px');
  }
  /* the first view of a subject is what the class starts from: in the middle, not in a corner */ const born = roots.filter((n: any) => n.topic === T); if (main.length && !bad.length && born.length && born.every((n: any) => main.includes(n.id))) { const q = born.map((n: any) => box(n.id)), mx = (Math.min(...q.map((r: any) => r.x0)) + Math.max(...q.map((r: any) => r.x1))) / 2, my = (Math.min(...q.map((r: any) => r.y0)) + Math.max(...q.map((r: any) => r.y1))) / 2; if (Math.abs(mx - W / 2) > 0.2 * W || Math.abs(my - H / 2) > 0.22 * H) bad.push('aside: a new subject stands in a corner'); }
  if (main.length > 1 && !seen) bad.push('missed: what changed is not in view');
  for (const n of roots) { if (main.includes(n.id)) continue; const s = share(box(n.id)); if (s > 0.04 && s < 0.97) { bad.push(stage.only && !stage.only.has(n.id) ? 'neighbour: a slice of another drawing, dimmed' : 'neighbour: a slice of another drawing'); break; } }
  for (const t of b.topics()) { if (!t.title || t.id !== T) continue; const own = roots.filter((n: any) => n.topic === t.id); if (!own.length) continue; const top = Math.min(...own.map((n: any) => n.pos.y)), x = Math.max(t.x, Math.min(...own.map((n: any) => n.pos.x))); const y0 = Y(top - 76), y1 = Y(top - 30), x0 = X(x), x1 = X(x + t.title.split(' ')[0].length * 19); if (x1 > 0 && x0 < W && y1 > 0 && y0 < H && (y0 < -4 * c.s || x0 < -2)) bad.push('heading: sliced by the edge'); }
  return [...new Set(bad)];
};
/** Counts how often the view starts to move, and remembers where it stood before. */
const spy = () => { const w = window as any, m = (w.__m = { n: 0, why: [] as string[] }), s = w.chalk.stage, go = s.fly.bind(s); /* a move is a decision to go somewhere else: frames dropped on a busy machine are not moves */ s.fly = (c: any, ms?: number) => { const g = s.goal; if (Math.abs(c.x - g.x) * c.s > 3 || Math.abs(c.y - g.y) * c.s > 3 || Math.abs(c.s / g.s - 1) > 0.01) { m.n++; m.why.push((new Error().stack ?? '').split('\n').slice(2, 7).map(l => l.trim().split(' ')[1]).join('<')); } go(c, ms); }; };
/** Was all of this already in view, whole and readable, with nothing cut? Then there was no reason to move. */
const fine = (a: { cam: any; ids: string[] }) => { const { stage } = (window as any).chalk, b = stage.board, c = a.cam, W = innerWidth, H = innerHeight, i = stage.insets; const small = stage.small; return a.ids.length > 0 && c.s >= (small ? 0.6 : 0.66) && c.s <= 2.4 && b.roots().filter((n: any) => n.pos).every((n: any) => { const q = b.box(n.id), x0 = (q.x - c.x) * c.s + W / 2, x1 = (q.x + q.w - c.x) * c.s + W / 2, y0 = (q.y - c.y) * c.s + H / 2, y1 = (q.y + q.h - c.y) * c.s + H / 2; const inside = x0 >= 0 && x1 <= W && y0 >= i.top - 10 && y1 <= H - i.bottom + 10, out = x1 <= 0 || x0 >= W || y1 <= 0 || y0 >= H; return inside || out && !a.ids.includes(n.id); }); };

const files = readdirSync(logs).filter(f => f.endsWith(`.${run}.json`) && (!only || f.startsWith(only)) && (!pick || f.includes(pick))).sort().filter((_, i) => i % +(arg('sample') ?? 1) === 0); const data = mkdtempSync(join(tmpdir(), 'chalk-view-')); const srv = await start({ port: 0, data, model: null, asr: false, quiet: true }); const url = `http://127.0.0.1:${srv.port}`; const browser = await chromium.launch();
type Row = { set: string; name: string; seat: string; step: number; said: string; bad: string[]; moves: number; needless: boolean; why?: string[] }; const rows: Row[] = []; const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const lecture = async (f: string, seats: Seat[]) => {
  const { log, marks } = JSON.parse(readFileSync(join(logs, f), 'utf8')) as { log: Entry[]; marks: number[] }; const { room, key } = srv.rooms.create(), R = srv.rooms.get(room)!; const open: { s: Seat; p: any; ctx: any }[] = [];
  for (const s of seats) { const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, reducedMotion: s.reduced ? 'reduce' : 'no-preference', hasTouch: !!s.touch, isMobile: !!s.touch }); const p = await ctx.newPage(); await p.addInitScript('globalThis.__name = f => f'); await p.goto(`${url}/r/${room}${s.q}${s.q ? '' : `#k=${key}`}`); await p.waitForFunction(() => (window as any).chalk?.stage); await p.evaluate(spy); open.push({ s, p, ctx }); }
  let i = 0, step = 0; for (const to of marks) { const blank = !R.board.roots().length;
    const part: Entry[] = []; while (i < log.length && log[i].rev <= to) part.push(log[i++]); step++; if (!part.length) continue; const ids = [...new Set(part.flatMap(e => e.changes.filter(([k, a, z]: any) => k[0] === 'n' && z && !z.gone && (!a || a.gone || JSON.stringify([a.props, a.label]) !== JSON.stringify([z.props, z.label]))).map(([k]) => k.slice(2))))];
    const was = await Promise.all(open.map(o => o.p.evaluate(() => { const w = window as any; w.__m.n = 0; w.__m.why = []; return { ...w.chalk.stage.cam }; })));
    /* as in a lecture, the board says when a sentence is being drawn and when it is done */ const busy = (v: boolean) => Promise.all(open.map(o => o.p.evaluate((v: boolean) => (window as any).chalk.stage.busy?.(v), v))); await busy(true);
    for (const [k, e] of part.entries()) { if (k) await wait(Math.min(350, Math.max(0, e.at - part[k - 1].at))); R.board.applyEntry(e); } await wait(60); await busy(false); await wait(2300);
    await Promise.all(open.map(async (o, k) => { const bad: string[] = await o.p.evaluate(look, ids), moves: number = await o.p.evaluate(() => (window as any).__m.n), needless = moves > 0 && !blank && part[0].kind === 'tx' && await o.p.evaluate(fine, { cam: was[k], ids }); rows.push({ why: moves > 1 ? await o.p.evaluate(() => (window as any).__m.why) : undefined, set: f.startsWith('turns-heldout') ? 'heldout' : 'dev', name: f.replace(/^turns-(?:dev|heldout)-|\.\d+\.json$/g, ''), seat: o.s.name, step, said: part.find(e => e.said)?.said ?? part[0].kind, bad, moves, needless }); if (shots && (bad.length || arg('all'))) await o.p.screenshot({ path: join(shots, `${f.replace(/\.json$/, '')}-${step}-${o.s.name}.png`) }); }));
  }
  for (const o of open) await o.ctx.close();
};
const jobs = files.flatMap(f => ROOMS.map(r => [f, r] as const)); await Promise.all(Array.from({ length: +(arg('workers') ?? 4) }, async () => { for (let j; (j = jobs.shift());) try { await lecture(j[0], j[1]); } catch (e: any) { console.error(`${j[0]}: ${e.message}`); } })); await browser.close(); await srv.close(); rmSync(data, { recursive: true, force: true });
const sum = (l: Row[]) => { const by: Record<string, number> = {}; for (const r of l) for (const b of r.bad) by[b.split(':')[0]] = (by[b.split(':')[0]] ?? 0) + 1; const hard = l.filter(r => r.bad.some(b => !/^neighbour|^large/.test(b))).length; return { views: l.length, good: +((100 * (l.length - hard)) / Math.max(1, l.length)).toFixed(1), by, moves: +(l.reduce((a, r) => a + r.moves, 0) / Math.max(1, l.length)).toFixed(2), restless: l.filter(r => r.moves > 2).length, needless: l.filter(r => r.needless).length }; };
const out: any = { at: new Date().toISOString(), lectures: files.length }; if (arg('rows')) writeFileSync(arg('rows')!, JSON.stringify(rows)); for (const set of ['dev', 'heldout']) { const l = rows.filter(r => r.set === set); if (!l.length) continue; const seats = Object.fromEntries([...new Set(l.map(r => r.seat))].map(s => [s, sum(l.filter(r => r.seat === s))])); out[set] = { all: sum(l), seats }; console.log(`\n${set}: ${JSON.stringify(sum(l))}`); for (const [s, v] of Object.entries(seats)) console.log(`  ${s.padEnd(11)} ${JSON.stringify(v)}`); if (set === 'dev' && arg('list')) for (const r of l.filter(r => r.bad.some(b => !/^neighbour|^large/.test(b)))) console.log(`  ✗ ${r.seat} ${r.name} #${r.step} “${r.said.slice(0, 60)}” ${r.bad.join(' | ')}`); }
mkdirSync('evals/results', { recursive: true }); writeFileSync(`evals/results/view-${arg('tag') ?? 'latest'}.json`, JSON.stringify(out, null, 1)); process.exit(0);
