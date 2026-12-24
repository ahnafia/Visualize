/**
 * Speech recognition off the main thread. Two streaming recognisers hear the same audio.
 *
 * The small one works in blocks of 1.28 s, which alone would show words a second late. It is cheap (30 ms per block), so several copies run,
 * each started a fraction of a block after the last: some copy finishes a block every 0.32 s, and its text is the partial result.
 * At the first short quiet moment one copy is topped up with silence, which makes it finish at once: the whole sentence is known about
 * 0.3 s after the last word, long before the pause is certain to be the end. That text is sent as a "settled" partial.
 *
 * The large one gives the accurate final text once the pause is long enough. Where it lost words, the small copies fill them in; the copies
 * also outvote each other's slips. Audio is never written anywhere.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { reconcile, vote } from './reconcile.ts';
const sherpa = createRequire(import.meta.url)('sherpa-onnx-node'); const dir: string = workerData.models;
const load = (match: RegExp, threads: number, endpoint: boolean) => { const d = existsSync(dir) && readdirSync(dir).find(x => match.test(x)); if (!d) return; const f = (n: string) => join(dir, d, readdirSync(join(dir, d)).find(x => x.startsWith(n) && x.endsWith('.onnx'))!); return new sherpa.OnlineRecognizer({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { transducer: { encoder: f('encoder'), decoder: f('decoder'), joiner: f('joiner') }, tokens: join(dir, d, 'tokens.txt'), numThreads: threads, provider: 'cpu' }, decodingMethod: 'greedy_search', enableEndpoint: endpoint, rule1MinTrailingSilence: 8, rule2MinTrailingSilence: 0.55, rule3MinUtteranceLength: 18 }); };
const quick = load(/kroko/, 1, true), good = load(/nemotron/, 2, !quick); const main = quick ?? good;
parentPort!.postMessage({ t: 'ready', quick: !!quick, good: !!good });

const BLOCK = 1.28, COPIES = 4, FLUSH = new Float32Array(16000 * 2 * BLOCK) /* two whole blocks, so a copy keeps its place in the rota */, PAD = new Float32Array(16000 * 0.7);
const PAUSE = (workerData.silence ?? 0.7) * 1000, HUSH = Math.min(200, PAUSE * 0.6);
interface S { q: any[]; g?: any; last: string; loud: number; floor: number; quietMs: number; /** copies already completed in this quiet moment */ flushed: number; next: number; /** sound heard since a copy was last topped up with silence, which its end-of-phrase rule would mistake for a pause */ clean: number }
const feed = (r: any, st: any, samples: Float32Array) => { st.acceptWaveform({ samples, sampleRate: 16000 }); let did = false; while (r.isReady(st)) { r.decode(st); did = true; } return did; };
const text = (r: any, st: any): string => (r && st ? String(r.getResult(st).text ?? '').trim() : '');
const streams = new Map<string, S>();
const open = (): S => ({ q: quick ? Array.from({ length: COPIES }, (_, k) => { const st = quick.createStream(); if (k) feed(quick, st, new Float32Array(Math.round((16000 * BLOCK * k) / COPIES))); return st; }) : [], g: good?.createStream(), last: '', loud: 0, floor: 1, quietMs: 0, flushed: 0, next: 0, clean: 1e9 });
/** Silence by loudness; the recognisers trail the sound too much to notice a pause in time. In steady noise this never fires and their own end-of-phrase rule decides. */
function listen(s: S, x: Float32Array) { let e = 0; for (const v of x) e += v * v; const rms = Math.sqrt(e / x.length); s.loud = Math.max(rms, s.loud * 0.997); s.floor = Math.min(Math.max(rms, 1e-5), s.floor * 1.01); const quiet = rms < Math.max(s.loud * 0.05, Math.min(s.floor * 2, s.loud * 0.2)); if (quiet) s.quietMs += x.length / 16; else { s.quietMs = 0; s.flushed = 0; } s.clean += x.length / 16; }
const say = (id: string, s: S, t: string, settled = false) => { if (t && (t !== s.last || settled)) { s.last = t; parentPort!.postMessage({ t: 'partial', id, text: t, settled }); } };
function finish(id: string, s: S, why: string) {
  const t0 = performance.now(); for (let k = s.flushed; k < s.q.length; k++) feed(quick, s.q[(s.next + k) % s.q.length], FLUSH); if (good) feed(good, s.g, PAD);
  const a = text(good, s.g), b = vote(s.q.map(st => text(quick, st))); const t = reconcile(a, b); if (t) parentPort!.postMessage({ t: 'final', id, text: t, alt: a && b && a !== b ? (t === a ? b : a) : undefined, why, ms: performance.now() - t0 }); streams.set(id, open());
}
parentPort!.on('message', (m: any) => {
  if (m.t === 'open') { streams.set(m.id, open()); return; } if (m.t === 'close') { streams.delete(m.id); return; } const s = streams.get(m.id); if (!s) return; if (m.t === 'flush') { finish(m.id, s, 'stopped'); return; }
  const samples = new Float32Array(m.pcm.length); for (let i = 0; i < m.pcm.length; i++) samples[i] = m.pcm[i] / 32768; const t0 = performance.now(); listen(s, samples);
  // Only the copy that has just finished a block is up to date; the others would take words back.
  for (const st of s.q) if (feed(quick, st, samples)) say(m.id, s, text(quick, st));
  // Two copies at the first sign of a pause, the rest only when it is nearly over, so that someone hears the next word undisturbed if the speaker goes on.
  if (s.quietMs >= (s.flushed < 2 ? HUSH : PAUSE * 0.7) && s.flushed < s.q.length && s.last) { const st = s.q[(s.next + s.flushed) % s.q.length]; feed(quick, st, FLUSH); s.flushed++; s.clean = 0; const v = vote(Array.from({ length: s.flushed }, (_, k) => text(quick, s.q[(s.next + k) % s.q.length]))); if (s.flushed === 1 || v !== s.last) say(m.id, s, v, true); if (s.flushed === s.q.length) s.next = (s.next + 1) % s.q.length; }
  if (good && feed(good, s.g, samples) && !quick) say(m.id, s, text(good, s.g));
  if (s.quietMs >= PAUSE && s.last || s.clean > 2500 && main.isEndpoint(quick ? s.q[0] : s.g)) { if (s.last || text(good, s.g)) finish(m.id, s, 'pause'); else streams.set(m.id, open()); }
  const ms = performance.now() - t0; if (ms > 600) parentPort!.postMessage({ t: 'slow', id: m.id, ms });
});
