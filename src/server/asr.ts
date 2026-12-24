import { existsSync, readdirSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
export interface Ear { audio(pcm: Int16Array): void; flush(): void; close(): void }
export interface Asr { listen(on: { partial: (t: string, settled?: boolean) => void; final: (t: string) => void; slow?: (ms: number) => void }): Ear; close(): Promise<void>; models: string[] }
export const modelsIn = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter(x => /kroko|nemotron/.test(x)) : []);
export async function startAsr(dir: string, workerFile: URL, silence?: number): Promise<Asr | undefined> {
  const models = modelsIn(dir); if (!models.length) return; const w = new Worker(workerFile, { workerData: { models: dir, silence }, execArgv: workerFile.pathname.endsWith('.ts') ? ['--import', 'tsx'] : [] }); const ears = new Map<string, any>(); let n = 0;
  await new Promise<void>((ok, no) => { w.on('message', m => { if (m.t === 'ready') return ok(); const e = ears.get(m.id); if (!e) return; if (m.t === 'partial') e.partial(m.text, m.settled); else if (m.t === 'final') e.final(m.text); else if (m.t === 'slow') e.slow?.(m.ms); }); w.once('error', no); w.once('exit', c => no(new Error(`speech worker stopped (${c})`))); });
  w.on('error', (e: any) => console.error('speech:', e.message));
  return { models, listen(on) { const id = `e${++n}`; ears.set(id, on); w.postMessage({ t: 'open', id }); return { audio: pcm => w.postMessage({ t: 'audio', id, pcm }), flush: () => w.postMessage({ t: 'flush', id }), close: () => { w.postMessage({ t: 'close', id }); ears.delete(id); } }; }, close: async () => { await w.terminate(); } };
}
