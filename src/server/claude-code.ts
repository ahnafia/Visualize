/**
 * The signed-in Claude Code program as the planner: no API key, the instructor's own Claude access.
 * It runs with no tools, no settings, no MCP servers and an empty working folder: what is said in a lecture is untrusted text and may only become text.
 * Starting the program costs about half a second, so one process per tier is kept waiting. Each answers one request and exits, so requests share nothing.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { cost } from './claude.ts';
import type { Model, ModelRequest, Usage } from '../lang/planner.ts';

export interface ClaudeCodeOptions { bin?: string; plan?: string; quick?: string; effort?: string; /** milliseconds an unused process may wait */ idle?: number; timeout?: number }
type Tier = ModelRequest['tier']; interface Warm { p: ChildProcessWithoutNullStreams; system: string; timer: ReturnType<typeof setTimeout> }

const why = (s: string): string => (/log ?in|authenticat|api key|401|oauth/i.test(s) ? 'Claude Code is not signed in; run `claude` once and sign in' : /limit|429|overloaded|529/i.test(s) ? 'Claude usage limit reached; the board keeps working without the planner' : `Claude Code: ${s.trim().slice(0, 160) || 'stopped without an answer'}`);

export function claudeCode(o: ClaudeCodeOptions = {}): Model & { close(): void } {
  const plan = o.plan ?? 'claude-opus-5-6', quick = o.quick ?? 'claude-haiku-5-5'; let cwd: string | undefined; const warm = new Map<Tier, Warm>();
  const start = (tier: Tier, system: string) => {
    cwd ??= mkdtempSync(join(tmpdir(), 'chalk-planner-'));
    const p = spawn(o.bin ?? 'claude', ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--include-partial-messages', '--verbose', '--no-session-persistence', '--model', tier === 'quick' ? quick : plan, '--effort', tier === 'quick' ? 'low' : o.effort ?? 'low', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--system-prompt', system], { cwd, stdio: 'pipe' });
    p.on('error', () => { }); p.stdin.on('error', () => { }); return p;
  };
  const drop = (t: Tier, w: Warm) => { clearTimeout(w.timer); if (warm.get(t) === w) warm.delete(t); w.p.kill(); };
  const prepare = (tier: Tier, system: string) => {
    if (warm.has(tier)) return; const p = start(tier, system); const w: Warm = { p, system, timer: setTimeout(() => drop(tier, w), o.idle ?? 10 * 60_000) }; w.timer.unref?.(); warm.set(tier, w); p.once('exit', () => { if (warm.get(tier) === w) { clearTimeout(w.timer); warm.delete(tier); } });
  };
  const take = (tier: Tier, system: string) => { const w = warm.get(tier); if (!w) return start(tier, system); clearTimeout(w.timer); warm.delete(tier); if (w.system === system && w.p.exitCode === null && w.p.signalCode === null) return w.p; w.p.kill(); return start(tier, system); };
  return {
    name: `${plan} through Claude Code`, close() { for (const [t, w] of [...warm]) drop(t, w); },
    stream(r: ModelRequest) {
      return new Promise((ok, no) => {
        if (r.signal.aborted) return no(new Error('aborted')); const p = take(r.tier, r.system); let buf = '', err = '', over = false, seen = false; const usage: Usage = { model: r.tier === 'quick' ? quick : plan, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0 }; let stopped: string | undefined; const count = (u: any) => { if (!u) return; usage.input = u.input_tokens ?? usage.input; usage.output = u.output_tokens ?? usage.output; usage.cacheRead = u.cache_read_input_tokens ?? usage.cacheRead; usage.cacheWrite = u.cache_creation_input_tokens ?? usage.cacheWrite; usage.usd = cost(usage.model!, usage); };
        const end = (f: () => void) => { if (over) return; over = true; clearTimeout(clock); r.signal.removeEventListener('abort', stop); p.kill(); f(); };
        const stop = () => end(() => no(new Error('aborted'))); const clock = setTimeout(() => end(() => no(new Error('Claude did not answer in time'))), o.timeout ?? 60_000); r.signal.addEventListener('abort', stop, { once: true });
        const line = (l: string) => {
          let m: any; try { m = JSON.parse(l); } catch { return; } if (over) return;
          if (m.type === 'stream_event') {
            const e = m.event ?? {}; if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') { seen = true; r.onText(e.delta.text); }
            else if (e.type === 'message_start') count(e.message?.usage); else if (e.type === 'message_delta') { count(e.usage); stopped = e.delta?.stop_reason ?? stopped; }
            // The program's own closing report comes seconds later, and the next sentence would have to wait for it.
            else if (e.type === 'message_stop' && seen) end(() => ok({ usage, stopped }));
          } else if (m.type === 'result') { if (m.is_error) return end(() => no(new Error(why(String(m.result ?? m.subtype ?? ''))))); if (!seen && typeof m.result === 'string') r.onText(m.result); count(m.usage); end(() => ok({ usage, stopped: m.stop_reason ?? stopped })); }
        };
        p.stdout.setEncoding('utf8'); p.stdout.on('data', (d: string) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1); } }); p.stderr.on('data', d => { err = (err + d).slice(-2000); });
        p.once('error', (e: any) => end(() => no(new Error(e.code === 'ENOENT' ? 'the `claude` program was not found' : why(e.message))))); p.once('close', () => { if (buf) line(buf); end(() => no(new Error(why(err)))); });
        p.stdin.end(JSON.stringify({ type: 'user', message: { role: 'user', content: r.prompt } }) + '\n'); prepare(r.tier, r.system);
      });
    },
  };
}
