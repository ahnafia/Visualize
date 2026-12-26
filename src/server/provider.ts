/** Which language model plans the drawings. CHALK_PROVIDER decides; otherwise an address or command that was given, and then whichever ready-made service has a key. */
import type { Model } from '../lang/planner.ts';
import { chat } from './chat.ts';
import { fromEnv as claudeFromEnv, hasCredentials } from './claude.ts';
import { claudeCode } from './claude-code.ts';
import { command } from './command.ts';
import { luminal } from './luminal.ts';
type Env = Record<string, string | undefined>;
const KNOWN = ['api', 'command', 'luminal', 'claude', 'anthropic', 'claude-code'];
export const NO_MODEL = 'No planner. In .env, set CHALK_BASE_URL and CHALK_MODEL for any OpenAI-style service or local model, or CHALK_COMMAND for any command-line agent. See docs/MODELS.md.';
/** The settings of a chat service that can be given for any of them, under the names that begin with `pre`. */
const tuning = (E: Env, pre: string) => { const p = E[`${pre}_PRICE`]?.split(',').map(Number); let extra: Record<string, unknown> | undefined; if (E[`${pre}_EXTRA`]) { try { extra = JSON.parse(E[`${pre}_EXTRA`]!); } catch { /* said below */ } if (!extra || typeof extra !== 'object' || Array.isArray(extra)) throw new Error(`${pre}_EXTRA must be a JSON object`); } return { extra, price: p?.length === 2 && p.every(Number.isFinite) ? [p[0], p[1]] as [number, number] : undefined }; };
export function planner(E: Env = process.env): Model | undefined {
  if (E.CHALK_MODEL === 'off') return; const want = E.CHALK_PROVIDER?.toLowerCase() || (E.CHALK_BASE_URL ? 'api' : E.CHALK_COMMAND ? 'command' : undefined); if (want && !KNOWN.includes(want)) throw new Error(`CHALK_PROVIDER is "${want}"; use api or command for any model, or use luminal, claude or claude-code`);
  const plan = E.CHALK_MODEL || undefined, quick = E.CHALK_QUICK_MODEL || undefined, s = Number(E.CHALK_TIMEOUT), timeout = s > 0 ? s * 1000 : undefined;
  if (want === 'api') { if (!E.CHALK_BASE_URL || !plan) throw new Error('CHALK_PROVIDER=api needs CHALK_BASE_URL and CHALK_MODEL'); return chat({ key: E.CHALK_API_KEY || undefined, base: E.CHALK_BASE_URL, plan, quick, timeout, ...tuning(E, 'CHALK') }); }
  if (want === 'command') { if (!E.CHALK_COMMAND) throw new Error('CHALK_PROVIDER=command needs CHALK_COMMAND'); return command({ command: E.CHALK_COMMAND, plan, quick, timeout }); }
  if (want === 'claude-code') return claudeCode({ plan, quick, effort: E.CHALK_EFFORT || undefined, bin: E.CHALK_CLAUDE_BIN || undefined });
  if (want !== 'luminal' && hasCredentials()) return claudeFromEnv(); if (want === 'claude' || want === 'anthropic' || !E.LUMINAL_API_KEY) return;
  return luminal({ key: E.LUMINAL_API_KEY, base: E.LUMINAL_BASE_URL || undefined, plan: E.LUMINAL_MODEL || undefined, quick: E.LUMINAL_QUICK_MODEL || undefined, ...tuning(E, 'LUMINAL') });
}
