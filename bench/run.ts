/** npm run bench [-- --speech] [-- --browser]. Results go to bench/results.json; the numbers in the docs come from there. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os'; import { join } from 'node:path';
import WebSocket from 'ws';
import { Board } from '../src/core/index.ts';
import { Conductor } from '../src/lang/conductor.ts';
import { start } from '../src/server/main.ts';
import { DEV } from '../evals/dev.ts';
type Row = { p50: number; p95: number; p99: number; max: number; n: number; target?: number; met?: boolean };
export const stats = (a: number[], target?: number): Row => { const s = [...a].sort((x, y) => x - y), q = (p: number) => +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2); return { p50: q(0.5), p95: q(0.95), p99: q(0.99), max: +s[s.length - 1].toFixed(2), n: s.length, ...(target ? { target, met: q(0.95) <= target } : {}) }; };
const time = (f: () => void) => { const t = performance.now(); f(); return performance.now() - t; }; const file = 'bench/results.json';
const out: any = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}; const save = (k: string, v: unknown) => { out[k] = v; out.machine = { cpu: cpus()[0].model, cores: cpus().length, node: process.version }; writeFileSync(file, JSON.stringify(out, null, 1)); console.log(k, JSON.stringify(v)); };
const flag = (k: string) => process.argv.includes('--' + k); const all = !['speech', 'browser', 'core', 'server', 'long'].some(flag);
/** A lecture's worth of sentences: every development script, in order, each under its own topic. */
const script = DEV.flatMap((c, i) => [`New topic: part ${i + 1}`, ...c.say]);
if (all || flag('core')) {
  const say: number[] = [], edit: number[] = [], undo: number[] = [], replay: number[] = [], draw: number[] = [];
  for (let k = 0; k < 4; k++) { const b = new Board(), c = new Conductor(b, { emit() {}, predict: false }); for (const s of script) { const d = time(() => c.say(s)); if (k) say.push(d); } if (k) { undo.push(...Array.from({ length: 60 }, () => time(() => b.undo()))); replay.push(time(() => Board.replay(b.log))); } }
  const b = new Board(), c = new Conductor(b, { emit() {}, predict: false }); for (const s of ['Show a network with layers 3, 5, 5, 1', 'New topic: calculus', 'Plot sine of x', 'Show the tangent at x equals 1']) c.say(s); const T = b.nodes().find(n => n.type === 'tangent')!; for (let i = 0; i < 400; i++) edit.push(time(() => { b.transact([{ op: 'update', id: T.id, props: { x: -4 + (i % 80) / 10 } }], { by: 'bench' }); b.drawing(b.rootOf(T.id)!.id); }));
  const net = b.nodes().find(n => n.type === 'neural_network')!; for (let i = 0; i < 300; i++) draw.push(time(() => { b.transact([{ op: 'update', id: net.id, props: { inputs: [i / 50, -1, 3] } }], { by: 'bench' }); b.drawing(net.id); }));
  save('sentence to board, no model', stats(say, 100)); save('drag a tangent: change, recompute, redraw', stats(edit, 16)); save('new network inputs: change, recompute, redraw', stats(draw, 16)); save('undo', stats(undo, 50)); save('replay a board', stats(replay)); }
if (all || flag('long')) { // 3 h at 12 sentences a minute = 2160 sentences, as fast as they can be processed; nothing is ever cleared, so the board only grows
  const talk = script.filter(x => !/^(?:clear the board|remove everything)/i.test(x));
  const b = new Board(), c = new Conductor(b, { emit() {}, predict: false }); const ms: number[] = []; (globalThis as any).gc?.(); const h0 = process.memoryUsage().heapUsed; for (let i = 0; i < 2160; i++) ms.push(time(() => c.say(talk[i % talk.length]))); const undo = Array.from({ length: 50 }, () => time(() => b.undo())); const at = performance.now(); const r = Board.replay(b.log); const replay = performance.now() - at; (globalThis as any).gc?.();
  save('three-hour lecture', { sentences: 2160, objects: b.nodes().length, first200: stats(ms.slice(0, 200), 100), last200: stats(ms.slice(-200), 100), undoAtEnd: stats(undo, 50), replayMs: Math.round(replay), replayIdentical: JSON.stringify(r.nodes()) === JSON.stringify(b.nodes()), logMB: +(JSON.stringify(b.log).length / 1e6).toFixed(2), heapGrowthMB: Math.round((process.memoryUsage().heapUsed - h0) / 1e6) }); }
if (all || flag('server')) {
  const dir = mkdtempSync(join(tmpdir(), 'chalk-b-')); const s = await start({ port: 0, data: dir, asr: false, model: null, quiet: true } as any); const { room, key } = await (await fetch(`http://127.0.0.1:${s.port}/api/rooms`, { method: 'POST' })).json() as any; const lat: number[] = [], own: number[] = []; let sent = 0; let got = 0;
  const join1 = (k?: string) => new Promise<WebSocket>(ok => { const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws`); ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', room, key: k, since: 0 }))); ws.on('message', d => { const m = String(d); if (m.startsWith('{"t":"welcome"')) ok(ws); else if (m.startsWith('{"t":"entry"')) { got++; (k ? own : lat).push(performance.now() - sent); } }); });
  const t = await join1(key); const N = 200; await Promise.all(Array.from({ length: N }, () => join1())); for (let i = 0; i < 60; i++) { sent = performance.now(); t.send(JSON.stringify({ t: 'ops', ops: i ? [{ op: 'update', id: 'a', props: { x: [-5, 5 + (i % 9)] } }] : [{ op: 'create', id: 'a', type: 'axes', props: {} }] })); await new Promise(r => setTimeout(r, 90)); }
  save(`one change to ${N} students (same machine, no network)`, { instructor: stats(own), students: stats(lat, 100), delivered: got, expected: 60 * (N + 1) }); await s.close(); rmSync(dir, { recursive: true, force: true }); }
if (all || flag('speech')) { const { speech } = await import('./speech.ts'); const r = await speech(); if (!r) console.log('speech: skipped, no models (npm run models)'); else save('speech, end to end', { firstPartialMs: stats(r.map(x => x.firstPartial), 250), boardAfterSpeechMs: stats(r.map(x => x.boardAfterSpeech)), wordErrorRate: +(r.reduce((a, x) => a + x.wer, 0) / r.length).toFixed(3), clips: r }); }
if (all || flag('browser')) try { save('browser', JSON.parse(execFileSync('node', ['bench/browser.cjs'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], timeout: 150e3 }))); } catch (e: any) { console.log('browser: skipped,', String(e.message).split('\n')[0]); }
process.exit(0);
