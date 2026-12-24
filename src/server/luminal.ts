/**
 * Luminal, or any other service with an OpenAI-style streaming chat endpoint, behind the generic Model interface.
 * No SDK: one POST and a server-sent event stream.
 */
import type { Model, ModelRequest, Usage } from '../lang/planner.ts';

export interface ChatOptions { key: string; base?: string; plan?: string; quick?: string; /** USD per million input and output tokens, if known */ price?: [number, number]; /** extra request fields, for example to turn reasoning off */ extra?: Record<string, unknown>; fetch?: typeof fetch; name?: string }
export const LUMINAL = 'https://flash.luminal.cloud/v1';

/** Reasoning models may put their thoughts in the text. Those are not operations, and may contain braces. */
export class Thoughts {
  private buf = ''; private inside = false;
  push(d: string): string { this.buf += d; let out = ''; for (;;) { const tag = this.inside ? '</think>' : '<think>'; const i = this.buf.indexOf(tag); if (i >= 0) { if (!this.inside) out += this.buf.slice(0, i); this.buf = this.buf.slice(i + tag.length); this.inside = !this.inside; continue; } let keep = 0; for (let k = Math.min(tag.length - 1, this.buf.length); k > 0; k--) if (tag.startsWith(this.buf.slice(-k))) { keep = k; break; } if (!this.inside) out += this.buf.slice(0, this.buf.length - keep); this.buf = this.buf.slice(this.buf.length - keep); return out; } }
  end(): string { const r = this.inside ? '' : this.buf; this.buf = ''; return r; }
}
const why = (status: number, body: string): string => (status === 401 ? 'the Luminal API key was not accepted' : status === 402 ? 'the Luminal account has no credit left' : status === 403 ? 'this Luminal key may not use the selected model' : status === 404 ? 'Luminal does not know this model or address; check LUMINAL_MODEL' : status === 429 ? 'rate limit reached; the board keeps working without the planner' : `Luminal error ${status}${body ? `: ${body.slice(0, 160)}` : ''}`);

export function luminal(o: ChatOptions): Model {
  const base = (o.base ?? LUMINAL).replace(/\/+$/, ''), go = o.fetch ?? fetch; const headers = { authorization: `Bearer ${o.key}`, 'content-type': 'application/json' }; let resting = 0; let usageOk = true;
  const plan = o.plan ?? 'deepseek-slow', quick = o.quick ?? plan;
  return {
    name: o.name ?? plan,
    async stream(r: ModelRequest) {
      // Guesses about the next sentence share the request allowance with the lecture itself, so they stop first.
      if (r.tier === 'quick' && Date.now() < resting) throw new Error('waiting for the rate limit');
      const signal = AbortSignal.any([r.signal, AbortSignal.timeout(60_000)]); const model = r.tier === 'quick' ? quick : plan;
      // The system prompt comes first and never changes, so a service that caches prefixes can reuse it.
      const body = () => JSON.stringify({ model, stream: true, max_tokens: r.tier === 'quick' ? 1500 : 8000, temperature: 0.2, ...(usageOk ? { stream_options: { include_usage: true } } : {}), ...o.extra, messages: [{ role: 'system', content: r.system }, { role: 'user', content: r.prompt }] });
      let res: Response | undefined; for (let k = 0; ; k++) {
        try { res = await go(`${base}/chat/completions`, { method: 'POST', headers, body: body(), signal }); } catch (e: any) { if (r.signal.aborted) throw e; throw new Error(e?.name === 'TimeoutError' ? 'Luminal did not answer in time' : 'no connection to Luminal'); }
        if (res.ok) break; const text = await res.text().catch(() => ''); if (k < 1) { if (res.status === 400 && usageOk && /stream_options|include_usage/.test(text)) { usageOk = false; continue; } if (res.status === 429 || res.status >= 500) { const s = +(res.headers.get('retry-after') ?? NaN); resting = Date.now() + 60_000; const wait = Number.isFinite(s) ? s * 1000 : 600; if (r.tier === 'plan' && wait <= 2500) { await new Promise(ok => setTimeout(ok, wait)); if (r.signal.aborted) throw new Error('aborted'); continue; } } } throw new Error(why(res.status, text));
      }
      const usage: Usage = { model, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0 }; let stopped: string | undefined; const th = new Thoughts(), dec = new TextDecoder(); let buf = '';
      const line = (l: string) => { if (!l.startsWith('data:')) return; const d = l.slice(5).trim(); if (!d || d === '[DONE]') return; let m: any; try { m = JSON.parse(d); } catch { return; } if (m.error) throw new Error(`Luminal error: ${String(m.error.message ?? m.error).slice(0, 160)}`); const c = m.choices?.[0]; if (typeof c?.delta?.content === 'string') { const t = th.push(c.delta.content); if (t) r.onText(t); } if (c?.finish_reason) stopped = c.finish_reason; if (m.usage) { const hit = m.usage.prompt_tokens_details?.cached_tokens ?? 0; usage.input = (m.usage.prompt_tokens ?? 0) - hit; usage.cacheRead = hit; usage.output = m.usage.completion_tokens ?? 0; } };
      try { for await (const chunk of res.body as any) { buf += dec.decode(chunk, { stream: true }); let i; while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i).trimEnd()); buf = buf.slice(i + 1); } } } catch (e: any) { if (r.signal.aborted || /^Luminal error/.test(e?.message)) throw e; throw new Error('the connection to Luminal was lost'); }
      if (buf.trim()) line(buf.trim()); const rest = th.end(); if (rest) r.onText(rest); if (o.price) usage.usd = ((usage.input + usage.cacheRead) * o.price[0] + usage.output * o.price[1]) / 1e6; return { usage, stopped: stopped === 'content_filter' ? 'refusal' : stopped };
    },
  };
}
