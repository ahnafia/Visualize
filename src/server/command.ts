/**
 * Any agent or model that can be run as a command, as the planner: it is given the instructions and the request, and whatever it prints is read for operations.
 * No shell is involved. What is said in a lecture is untrusted text, and this side can only see to its own part: an empty working folder, and an answer that can become nothing but board operations.
 * Whether the program has tools of its own is decided by the command, so it must be one that switches them off.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import type { Model, ModelRequest } from '../lang/planner.ts';
import { Thoughts } from './chat.ts';

export interface CommandOptions { /** the program and its arguments. {model} and {prompt} are filled in; without {prompt} the text goes to its standard input */ command: string; plan?: string; quick?: string; timeout?: number }
/** Splits a command line into words the way a shell would, with quotes and nothing else: no variables, no pipes. */
export function words(s: string): string[] { const out: string[] = []; let w = '', on = false, q = ''; for (const c of s) { if (q) { if (c === q) q = ''; else w += c; } else if (c === '"' || c === "'") { q = c; on = true; } else if (/\s/.test(c)) { if (on) out.push(w); w = ''; on = false; } else { w += c; on = true; } } if (q) throw new Error(`CHALK_COMMAND has an open ${q}`); if (on) out.push(w); return out; }

export function command(o: CommandOptions): Model {
  const all = words(o.command); if (!all.length) throw new Error('CHALK_COMMAND is empty'); if (!o.plan && all.some(w => w.includes('{model}'))) throw new Error('CHALK_COMMAND uses {model}, so CHALK_MODEL must name one'); const inArgs = all.some(w => w.includes('{prompt}')); let cwd: string | undefined;
  return {
    name: o.plan ? `${o.plan} through ${all[0]}` : all[0],
    stream(r: ModelRequest) {
      return new Promise((ok, no) => {
        if (r.signal.aborted) return no(new Error('aborted')); cwd ??= mkdtempSync(join(tmpdir(), 'chalk-planner-')); const text = `${r.system}\n\n${r.prompt}\n`, model = (r.tier === 'quick' ? o.quick : undefined) ?? o.plan ?? ''; /* filled in as functions, so that nothing in a lecture is read as a pattern, and in one pass, so that a lecture cannot name a blank */ const [bin, ...args] = all.map(w => w.replace(/\{(model|prompt)\}/g, (_, k) => (k === 'model' ? model : text)));
        const p = spawn(bin, args, { cwd, stdio: 'pipe', env: { ...process.env, NO_COLOR: '1' } }); const th = new Thoughts(); let err = '', over = false, seen = false;
        const end = (f: () => void) => { if (over) return; over = true; clearTimeout(clock); r.signal.removeEventListener('abort', stop); if (p.exitCode === null) p.kill(); f(); };
        const stop = () => end(() => no(new Error('aborted'))); const clock = setTimeout(() => end(() => no(new Error(`${bin} did not answer in time`))), o.timeout ?? 60_000); r.signal.addEventListener('abort', stop, { once: true });
        const say = (t: string) => { if (t && !over) { seen ||= !!t.trim(); r.onText(t); } };
        p.stdout.setEncoding('utf8'); p.stdout.on('data', (d: string) => say(th.push(d))); p.stderr.on('data', d => { err = (err + d).slice(-2000); }); p.stdin.on('error', () => { });
        p.once('error', (e: any) => end(() => no(new Error(e.code === 'ENOENT' ? `the program "${bin}" was not found` : `${bin}: ${e.message}`))));
        p.once('close', code => { say(th.end()); end(() => (code || !seen ? no(new Error(`${bin}: ${err.trim().slice(-160) || (code ? `stopped with code ${code}` : 'stopped without an answer')}`)) : ok({}))); });
        p.stdin.end(inArgs ? '' : text);
      });
    },
  };
}
