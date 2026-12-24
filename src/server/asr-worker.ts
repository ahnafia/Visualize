/**
 * Speech recognition off the main thread. Two streaming recognisers hear the same audio: a small one (about 30 ms of work per chunk)
 * gives partial words and finds the end of phrases, a large one gives the accurate final text. If the large one returns nothing,
 * as it can in noise, the small one's text is used. Audio is never written anywhere.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { reconcile } from './reconcile.ts';
const sherpa = createRequire(import.meta.url)('sherpa-onnx-node'); const dir: string = workerData.models;
const load = (match: RegExp, threads: number, endpoint: boolean) => { const d = existsSync(dir) && readdirSync(dir).find(x => match.test(x)); if (!d) return; const f = (n: string) => join(dir, d, readdirSync(join(dir, d)).find(x => x.startsWith(n) && x.endsWith('.onnx'))!); return new sherpa.OnlineRecognizer({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { transducer: { encoder: f('encoder'), decoder: f('decoder'), joiner: f('joiner') }, tokens: join(dir, d, 'tokens.txt'), numThreads: threads, provider: 'cpu' }, decodingMethod: 'greedy_search', enableEndpoint: endpoint, rule1MinTrailingSilence: 8, rule2MinTrailingSilence: 0.55, rule3MinUtteranceLength: 18 }); };
const quick = load(/kroko/, 1, true), good = load(/nemotron/, 2, !quick); const main = quick ?? good;
parentPort!.postMessage({ t: 'ready', quick: !!quick, good: !!good });
interface S { q?: any; g?: any; last: string; heardAt: number; n: number; since: number; loud: number; floor: number; quietMs: number }
const streams = new Map<string, S>(); const open = (): S => ({ q: quick?.createStream(), g: good?.createStream(), last: '', heardAt: 0, n: 0, since: 0, loud: 0, floor: 1, quietMs: 0 });
/** Silence by loudness. The recognisers trail the sound by about half a second, so waiting for them to notice a pause costs that much again. In steady noise this never fires and their own end-of-phrase rule decides. */
const PAUSE = (workerData.silence ?? 0.7) * 1000; function silent(s: S, x: Float32Array) { let e = 0; for (const v of x) e += v * v; const rms = Math.sqrt(e / x.length); s.loud = Math.max(rms, s.loud * 0.997); s.floor = Math.min(Math.max(rms, 1e-5), s.floor * 1.01); const quiet = rms < Math.max(s.loud * 0.05, Math.min(s.floor * 2, s.loud * 0.2)); s.quietMs = quiet ? s.quietMs + x.length / 16 : 0; return s.quietMs >= PAUSE; } const run = (r: any, st: any) => { while (r.isReady(st)) r.decode(st); }; const text = (r: any, st: any): string => (r ? String(r.getResult(st).text ?? '').trim() : ''); const pad = new Float32Array(16000 * 0.7);
function finish(id: string, s: S, why: string) { const t0 = performance.now(); for (const [r, st] of [[quick, s.q], [good, s.g]] as const) if (r) { st.acceptWaveform({ samples: pad, sampleRate: 16000 }); run(r, st); } const a = text(good, s.g), b = text(quick, s.q); const t = reconcile(a, b); if (t) parentPort!.postMessage({ t: 'final', id, text: t, alt: a && b && a !== b ? (t === a ? b : a) : undefined, why, ms: performance.now() - t0 }); streams.set(id, open()); }
parentPort!.on('message', (m: any) => {
  if (m.t === 'open') { streams.set(m.id, open()); return; } if (m.t === 'close') { streams.delete(m.id); return; } const s = streams.get(m.id); if (!s) return; if (m.t === 'flush') { finish(m.id, s, 'stopped'); return; }
  const samples = new Float32Array(m.pcm.length); for (let i = 0; i < m.pcm.length; i++) samples[i] = m.pcm[i] / 32768; const t0 = performance.now(); s.n += samples.length;
  for (const [r, st] of [[quick, s.q], [good, s.g]] as const) if (r) { st.acceptWaveform({ samples, sampleRate: 16000 }); run(r, st); if (r === main) { const x = text(r, st); if (x && x !== s.last) { s.last = x; parentPort!.postMessage({ t: 'partial', id: m.id, text: text(good, s.g).length > x.length * 0.7 ? text(good, s.g) : x }); } } }
  const hush = silent(s, samples) && !!s.last; if (hush || main.isEndpoint(main === quick ? s.q : s.g)) { if (s.last || text(good, s.g)) finish(m.id, s, 'pause'); else streams.set(m.id, open()); } const ms = performance.now() - t0; if (ms > 400) parentPort!.postMessage({ t: 'slow', id: m.id, ms });
});
