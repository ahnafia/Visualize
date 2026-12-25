/** Which language model plans the drawings. CHALK_PROVIDER decides; otherwise whichever service has a key, Claude first. */
import type { Model } from '../lang/planner.ts';
import { fromEnv as claudeFromEnv, hasCredentials } from './claude.ts';
import { claudeCode } from './claude-code.ts';
import { luminal } from './luminal.ts';
export const NO_MODEL = 'No planner. Put LUMINAL_API_KEY or ANTHROPIC_API_KEY in .env (or run `ant auth login`), or set CHALK_PROVIDER=claude-code to use a signed-in Claude Code.';
export function planner(E: Record<string, string | undefined> = process.env): Model | undefined {
  if (E.CHALK_MODEL === 'off') return; const want = E.CHALK_PROVIDER?.toLowerCase(); if (want && !['luminal', 'claude', 'anthropic', 'claude-code'].includes(want)) throw new Error(`CHALK_PROVIDER is "${want}"; use luminal, claude or claude-code`);
  if (want === 'claude-code') return claudeCode({ plan: E.CHALK_MODEL || undefined, quick: E.CHALK_QUICK_MODEL || undefined, effort: E.CHALK_EFFORT || undefined, bin: E.CHALK_CLAUDE_BIN || undefined });
  if (want !== 'luminal' && hasCredentials()) return claudeFromEnv(); if (want === 'claude' || want === 'anthropic' || !E.LUMINAL_API_KEY) return;
  const p = E.LUMINAL_PRICE?.split(',').map(Number); let extra: Record<string, unknown> | undefined; if (E.LUMINAL_EXTRA) try { extra = JSON.parse(E.LUMINAL_EXTRA); } catch { throw new Error('LUMINAL_EXTRA must be a JSON object'); }
  return luminal({ key: E.LUMINAL_API_KEY, base: E.LUMINAL_BASE_URL || undefined, plan: E.LUMINAL_MODEL || undefined, quick: E.LUMINAL_QUICK_MODEL || undefined, extra, price: p?.length === 2 && p.every(Number.isFinite) ? [p[0], p[1]] : undefined });
}
