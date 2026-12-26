/**
 * Any service or local program with an OpenAI-style chat endpoint, behind the generic Model interface.
 * No SDK: one POST and a server-sent event stream. Nothing here knows a particular model: what a service refuses is left out and asked again.
 */
import type { Model, ModelRequest, Usage } from '../lang/planner.ts';

export interface ChatOptions { /** a model on your own machine often needs none */ key?: string; base: string; plan: string; /** what messages call the service */ service?: string; timeout?: number; quick?: string; /** USD per million input and output tokens, if known */ price?: [number, number]; /** extra request fields, for example to turn reasoning off */ extra?: Record<string, unknown>; fetch?: typeof fetch; name?: string }

/** Reasoning models may put their thoughts in the text. Those are not operations, and may contain braces. */
export class Thoughts {
  private buf = ''; private inside = false;
  push(d: string): string { this.buf += d; let out = ''; for (;;) { const tag = this.inside ? '</think>' : '<think>'; const i = this.buf.indexOf(tag); if (i >= 0) { if (!this.inside) out += this.buf.slice(0, i); this.buf = this.buf.slice(i + tag.length); this.inside = !this.inside; continue; } let keep = 0; for (let k = Math.min(tag.length - 1, this.buf.length); k > 0; k--) if (tag.startsWith(this.buf.slice(-k))) { keep = k; break; } if (!this.inside) out += this.buf.slice(0, this.buf.length - keep); this.buf = this.buf.slice(this.buf.length - keep); return out; } }
  end(): string { const r = this.inside ? '' : this.buf; this.buf = ''; return r; }
}
class Failed extends Error { }
const why = (who: string, status: number, body: string): string => (status === 401 ? `the ${who} API key was not accepted` : status === 402 ? `the ${who} account has no credit left` : status === 403 ? `this ${who} key may not use the selected model` : status === 404 ? `${who} does not know this model or address; check the model name and the base address` : status === 429 ? 'rate limit reached; the board keeps working without the planner' : `${who} error ${status}${body ? `: ${body.slice(0, 160)}` : ''}`);

export function chat(o: ChatOptions): Model {
  const base = o.base.replace(/\/+$/, ''), go = o.fetch ?? fetch, who = o.service ?? 'model service'; const headers: Record<string, string> = { ...(o.key ? { authorization: `Bearer ${o.key}` } : {}), 'content-type': 'application/json' }; let resting = 0;
  const plan = o.plan, quick = o.quick ?? plan; /** optional fields this service has refused */ const refused = new Set<string>();
  return {
    name: o.name ?? plan,
    async stream(r: ModelRequest) {
      // Guesses about the next sentence share the request allowance with the lecture itself, so they stop first.
      if (r.tier === 'quick' && Date.now() < resting) throw new Error('waiting for the rate limit');
      const signal = AbortSignal.any([r.signal, AbortSignal.timeout(o.timeout ?? 60_000)]); const model = r.tier === 'quick' ? quick : plan;
      // The system prompt comes first and never changes, so a service that caches prefixes can reuse it.
      const body = () => { const most = r.tier === 'quick' ? 1500 : 8000; const optional = Object.entries({ max_tokens: most, ...(refused.has('max_tokens') ? { max_completion_tokens: most } : {}), temperature: 0.2, stream_options: { include_usage: true } }).filter(([k]) => !refused.has(k)); return JSON.stringify({ model, stream: true, ...Object.fromEntries(optional), ...o.extra, messages: [{ role: 'system', content: r.system }, { role: 'user', content: r.prompt }] }); };
      /** The optional field a refusal is about, if it names one that was sent and that the user did not ask for. */ const about = (text: string) => ['stream_options', 'temperature', 'max_tokens', 'max_completion_tokens'].find(k => !refused.has(k) && !(o.extra && k in o.extra) && (k !== 'max_completion_tokens' || refused.has('max_tokens')) && (new RegExp(`\\b${k}\\b`).test(text) || k === 'stream_options' && /include_usage/.test(text)));
      let res: Response | undefined; for (let k = 0; ;) {
        try { res = await go(`${base}/chat/completions`, { method: 'POST', headers, body: body(), signal }); } catch (e: any) { if (r.signal.aborted) throw e; throw new Error(e?.name === 'TimeoutError' ? `${who} did not answer in time` : `no connection to ${who} at ${base}`); }
        if (res.ok) break; const text = await res.text().catch(() => ''); const field = res.status === 400 || res.status === 422 ? about(text) : undefined; if (field) { refused.add(field); continue; } if (k++ < 1) { if (res.status === 429 || res.status >= 500) { const s = +(res.headers.get('retry-after') ?? NaN); resting = Date.now() + 60_000; const wait = Number.isFinite(s) ? s * 1000 : 600; if (r.tier === 'plan' && wait <= 2500) { await new Promise(ok => setTimeout(ok, wait)); if (r.signal.aborted) throw new Error('aborted'); continue; } } } throw new Error(why(who, res.status, text));
      }
      const usage: Usage = { model, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0 }; let stopped: string | undefined; const th = new Thoughts(), dec = new TextDecoder(); let buf = '';
      const line = (l: string) => { if (!l.startsWith('data:')) return; const d = l.slice(5).trim(); if (!d || d === '[DONE]') return; let m: any; try { m = JSON.parse(d); } catch { return; } if (m.error) throw new Failed(`${who} error: ${String(m.error.message ?? m.error).slice(0, 160)}`); const c = m.choices?.[0]; const said = c?.delta?.content ?? c?.message?.content; if (typeof said === 'string') { const t = th.push(said); if (t) r.onText(t); } if (c?.finish_reason) stopped = c.finish_reason; if (m.usage) { const hit = m.usage.prompt_tokens_details?.cached_tokens ?? 0; usage.input = (m.usage.prompt_tokens ?? 0) - hit; usage.cacheRead = hit; usage.output = m.usage.completion_tokens ?? 0; } };
      /* some answer in one piece although a stream was asked for */ if (/application\/json/.test(res.headers.get('content-type') ?? '')) buf = `data: ${JSON.stringify(await res.json())}`; else try { for await (const chunk of res.body as any) { buf += dec.decode(chunk, { stream: true }); let i; while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i).trimEnd()); buf = buf.slice(i + 1); } } } catch (e: any) { if (r.signal.aborted || e instanceof Failed) throw e; throw new Error(`the connection to ${who} was lost`); }
      if (buf.trim()) line(buf.trim()); const rest = th.end(); if (rest) r.onText(rest); if (o.price) usage.usd = ((usage.input + usage.cacheRead) * o.price[0] + usage.output * o.price[1]) / 1e6; return { usage, stopped: stopped === 'content_filter' ? 'refusal' : stopped };
    },
  };
}
