/** Claude behind the generic Model interface: streaming, prompt caching, cancellation, cost accounting and typed errors. */
import { readdirSync } from 'node:fs'; import { homedir } from 'node:os'; import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import type { Model, ModelRequest, Usage } from '../lang/planner.ts';

/** USD per million tokens: input, output, cache read, cache write (5 minutes, 1.25 × input). Check against current pricing before budgeting. */
const PRICE: Record<string, [number, number, number]> = { 'claude-opus-5-6': [4, 20, 0.2], 'claude-opus-5-5': [4, 20, 0.2], 'claude-sonnet-5-6': [2, 10, 0.1], 'claude-haiku-5-5': [0.1, 0.5, 0.01] };
export const cost = (model: string, u: { input: number; output: number; cacheRead: number; cacheWrite: number }) => { const [i, o, r] = PRICE[model] ?? PRICE['claude-opus-5-6']; return (u.input * i + u.output * o + u.cacheRead * r + u.cacheWrite * i * 1.25) / 1e6; };

export interface ClaudeOptions { plan?: string; quick?: string; effort?: 'low' | 'medium' | 'high'; client?: Anthropic; fallbacks?: boolean }
export function claude(o: ClaudeOptions = {}): Model {
  const client = o.client ?? new Anthropic({ maxRetries: 1, timeout: 60_000 }); const plan = o.plan ?? 'claude-opus-5-6', quick = o.quick ?? 'claude-haiku-5-5';
  return {
    name: plan,
    async stream(r: ModelRequest) {
      const model = r.tier === 'quick' ? quick : plan;
      try {
        // The system prompt is identical for every request of a lecture, so all but the first read it from the cache.
        const s = client.beta.messages.stream({
          model, max_tokens: r.tier === 'quick' ? 4000 : 16000, output_config: { effort: r.tier === 'quick' ? 'low' : o.effort ?? 'low' },
          system: [{ type: 'text', text: r.system, cache_control: { type: 'ephemeral' } }], messages: [{ role: 'user', content: r.prompt }],
          ...(r.tier === 'plan' && o.fallbacks !== false ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
        }, { signal: r.signal });
        s.on('text', d => r.onText(d)); const m = await s.finalMessage(); const u = m.usage; const usage: Usage = { model: m.model, input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, usd: 0 }; usage.usd = cost(model, usage);
        return { usage, stopped: m.stop_reason ?? undefined };
      } catch (e) {
        if (r.signal.aborted) throw e; if (e instanceof Anthropic.AuthenticationError) throw new Error('the API key was not accepted'); if (e instanceof Anthropic.PermissionDeniedError) throw new Error('this API key may not use the selected model'); if (e instanceof Anthropic.RateLimitError) throw new Error('rate limit reached; the board keeps working without the planner'); if (e instanceof Anthropic.APIConnectionError) throw new Error('no connection to the API'); if (e instanceof Anthropic.APIError) throw new Error(`API error ${e.status ?? ''}`.trim()); throw e;
      }
    },
  };
}
/** A key or token in the environment, or a sign-in left by `ant auth login`. Looks only at whether one exists; the SDK does the reading. */
export function hasCredentials(): boolean {
  const E = process.env; if (E.CHALK_MODEL === 'off') return false; if (E.ANTHROPIC_API_KEY || E.ANTHROPIC_AUTH_TOKEN || E.ANTHROPIC_PROFILE || E.ANTHROPIC_FEDERATION_RULE_ID) return true;
  const dir = E.ANTHROPIC_CONFIG_DIR || (process.platform === 'win32' && E.APPDATA ? join(E.APPDATA, 'Anthropic') : join(E.XDG_CONFIG_HOME || join(homedir(), '.config'), 'anthropic')); try { return readdirSync(join(dir, 'credentials')).some(f => f.endsWith('.json')); } catch { return false; }
}
export const fromEnv = () => { const E = process.env; return claude({ plan: E.CHALK_MODEL || undefined, quick: E.CHALK_QUICK_MODEL || undefined, effort: (E.CHALK_EFFORT as any) || undefined }); };
