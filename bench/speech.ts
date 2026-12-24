/**
 * Speech end to end: recorded clips streamed in real time through the real server socket, on the real recognisers.
 * Latencies are from audio time (when that sound was sent) to the message reaching the client.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
import WebSocket from 'ws';
import { Board } from '../src/core/index.ts';
import { start } from '../src/server/main.ts';
import { normalize } from '../src/lang/normalize.ts';
/** What is already on the board when a clip refers to it. */
const BEFORE: Record<string, string> = { map: 'Suppose we have a 64-byte virtual address space with 16-byte pages and 128 bytes of physical memory.', relu: 'Show a neural network with layers 3, 5, 1.' }; BEFORE.map_noisy = BEFORE.map;
export interface Clip { key: string; heard: string; want: string; wer: number; firstPartial: number; finalAfterSpeech: number; boardAfterSpeech: number; types: string[] }
/** Numbers and hyphens are written one way first, so "2" for "two" is not an error. */
const words = (s: string) => normalize(s).core.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
export function wer(a: string, b: string) { const x = words(a), y = words(b); let d = y.map((_, j) => j + 1); d.unshift(0); for (let i = 1; i <= x.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= y.length; j++) { const q = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (x[i - 1] === y[j - 1] ? 0 : 1)); p = q; } } return d[y.length] / x.length; }
/** First sample louder than a tenth of the clip's peak: where speech starts and stops, not where the file does. */
function span(pcm: Int16Array): [number, number] { let pk = 0; for (const v of pcm) pk = Math.max(pk, Math.abs(v)); let a = 0, z = pcm.length - 1; while (Math.abs(pcm[a]) < pk / 10) a++; while (Math.abs(pcm[z]) < pk / 10) z--; return [a / 16, z / 16]; }
export async function speech(): Promise<Clip[] | null> {
  const dir = mkdtempSync(join(tmpdir(), 'chalk-sp-')); const s = await start({ port: 0, data: dir, model: null, quiet: true } as any); if (!(await s.hearing)) { await s.close(); rmSync(dir, { recursive: true, force: true }); return null; }
  const base = fileURLToPath(new URL('../tests/fixtures/speech/', import.meta.url)); const clips = JSON.parse(readFileSync(base + 'manifest.json', 'utf8')) as { key: string; text: string }[]; const out: Clip[] = []; const load = (k: string) => { const f = readFileSync(`${base}${k}.wav`); const at = f.indexOf('data') + 8; return new Int16Array(f.buffer.slice(f.byteOffset + at, f.byteOffset + f.length - ((f.length - at) % 2))); };
  for (const c of clips) { // one at a time: clips in parallel would compete for the recogniser and distort latency
    const { room, key } = await (await fetch(`http://127.0.0.1:${s.port}/api/rooms`, { method: 'POST' })).json() as any; const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws`); let b = new Board(); const seen: { t: number; k: string; text?: string }[] = [];
    ws.on('message', d => { const m = JSON.parse(String(d)), t = performance.now(); if (m.t === 'welcome') b = Board.replay(m.log); if (m.t === 'entry') { b.applyEntry(m.e); seen.push({ t, k: 'entry' }); } if (m.t === 'event' && (m.e.t === 'partial' || m.e.t === 'heard')) seen.push({ t, k: m.e.t, text: m.e.text ?? m.e.seg?.text }); });
    await new Promise(r => ws.on('open', r)); ws.send(JSON.stringify({ t: 'hello', room, key, since: 0 })); if (BEFORE[c.key]) ws.send(JSON.stringify({ t: 'say', text: BEFORE[c.key] })); await new Promise(r => setTimeout(r, 200)); seen.length = 0; const before = b.rev; ws.send(JSON.stringify({ t: 'mic', on: true })); await new Promise(r => setTimeout(r, 60));
    const pcm = load(c.key); const [a, z] = span(c.key.endsWith('_noisy') ? load(c.key.replace('_noisy', '')) : pcm); /* noise hides where speech ends, so the clean take of the same clip gives the times */ const t0 = performance.now(), step = 640; const spoken = Math.ceil(pcm.length / step), n = spoken + 75;
    for (let i = 0; i < n; i++) { if (i > spoken + 5 && seen.some(x => x.k === 'heard' && x.t > t0 + z)) break; const q = pcm.subarray(i * step, (i + 1) * step); const chunk = new Int16Array(step); chunk.set(q); ws.send(Buffer.from(chunk.buffer)); const due = t0 + (i + 1) * 40 - performance.now(); if (due > 0) await new Promise(r => setTimeout(r, due)); }
    await new Promise(r => setTimeout(r, 250)); const first = seen.find(x => x.k === 'partial' && x.text), fin = seen.filter(x => x.k === 'heard'), dr = seen.filter(x => x.k === 'entry'); const heard = fin.map(x => x.text).join(' ');
    out.push({ key: c.key, want: c.text, heard, wer: +wer(c.text, heard).toFixed(3), firstPartial: Math.round(first ? first.t - t0 - a : NaN), finalAfterSpeech: Math.round((fin.at(-1)?.t ?? NaN) - t0 - z), boardAfterSpeech: Math.round((dr.at(-1)?.t ?? NaN) - t0 - z), types: b.rev > before ? b.nodes().map(x => x.type) : [] }); ws.close();
  }
  await s.close(); rmSync(dir, { recursive: true, force: true }); return out;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { const r = await speech(); console.log(r ? JSON.stringify(r, null, 1) : 'No speech models. Run: npm run models'); process.exit(0); }
