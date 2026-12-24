/** The planner inside a claude.ai artifact: calls go through the page's `sample` capability, on the viewer's own account and with their consent. */
import type { Model } from '../lang/planner.ts';
type Sample = (input: string, o: { onText?: (x: { text: string; delta: string }) => void; signal?: AbortSignal; modelTier?: string; cache?: boolean }) => Promise<{ text: string; truncated?: boolean }>;
export async function sampleModel(): Promise<Model | undefined> {
  const c = (window as any).claude; if (typeof c?.use !== 'function') return; const sample: Sample | null = await c.use('sample').catch(() => null); if (!sample) return; let wait = 0;
  return { name: 'Claude', async stream(r) {
    if (Date.now() < wait) throw new Error('Claude is rate-limited just now. Built-in subjects still work.');
    let seen = ''; const take = (t: string) => { if (t.startsWith(seen)) { const d = t.slice(seen.length); seen = t; if (d) r.onText(d); } else if (!seen && t !== 'Thinking...') { seen = t; r.onText(t); } };
    try { const a = await sample(`${r.system}\n\n---\n\n${r.prompt}`, { signal: r.signal, modelTier: r.tier === 'quick' ? 'quick' : 'default', cache: false, onText: x => { if (!/^Thinking/.test(x.text)) take(x.text); } }); take(a.text); return { stopped: a.truncated ? 'max_tokens' : 'end_turn' }; }
    catch (e: any) { if (e?.code === 'rate_limited') wait = Date.now() + 60e3; throw new Error(e?.code === 'not_granted' ? 'Claude was not allowed for this page, so only built-in subjects are drawn.' : e?.message ?? 'Claude could not be reached.'); }
  } };
}
