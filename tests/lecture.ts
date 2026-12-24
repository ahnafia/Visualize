import { Board, type Op } from '../src/core/index.ts';
import { Conductor, type Event } from '../src/lang/conductor.ts';
import type { Model } from '../src/lang/planner.ts';
export function lecture(...said: string[]) {
  const b = new Board(); const events: Event[] = []; const rejected: string[] = []; const t = b.transact.bind(b); (b as any).transact = (...a: Parameters<typeof t>) => { const r = t(...a); rejected.push(...r.rejected.map(x => x.why)); return r; };
  const c = new Conductor(b, { emit: e => events.push(e) }); const L = { b, c, events, rejected, say: (s: string) => c.say(s), out: (id: string) => b.evaluate(id)!.out, op: (...o: Op[]) => b.transact(o, { by: 'test' }) }; for (const s of said) L.say(s); return L;
}
/** A stand-in planner that plays back fixed text. It checks the plumbing around a model, never a model's judgement. */
export const scripted = (reply: (prompt: string, tier: string) => string | string[] | Promise<string | string[]>, gap = 0): Model & { prompts: string[] } => { const prompts: string[] = []; return { name: 'scripted', prompts, async stream(r) { prompts.push(r.prompt); const x = await reply(r.prompt, r.tier); for (const part of Array.isArray(x) ? x : [x]) { if (gap) await new Promise(ok => setTimeout(ok, gap)); if (r.signal.aborted) throw new Error('aborted'); r.onText(part); } return { usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, usd: 0.001 }, stopped: 'end_turn' }; } }; };
