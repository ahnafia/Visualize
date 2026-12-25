/** Asks a language model what to put on the board. The model writes one operation per line; every line is validated by the kernel and nothing it writes is ever executed as code. */
import type { Board } from '../core/board.ts';
import type { Op } from '../core/ir.ts';
import { describe as describeField } from '../core/schema.ts';
import { allTypes } from '../core/types.ts';
import { fmt } from '../core/expr.ts';

export interface Usage { model?: string; input: number; output: number; cacheRead: number; cacheWrite: number; usd: number }
export interface ModelRequest { system: string; prompt: string; tier: 'plan' | 'quick'; signal: AbortSignal; onText: (delta: string) => void }
/** Any language model. Implementations: src/server/claude.ts (API), src/client/sample.ts (claude.ai artifact), and scripted ones in tests. */
export interface Model { name: string; stream(r: ModelRequest): Promise<{ usage?: Usage; stopped?: string }> }

export const SYSTEM = (): string => `You draw for a university instructor while they speak. A transcript arrives in pieces; you decide what the shared board should show and answer with board operations. Students see the board the moment you write each line, so the first line should be the most useful one.

# Output
Write one JSON object per line and nothing else: no prose, no code fences, no array. Each line is one operation. If the board should not change, write exactly {"op":"none"}. That is often right: greetings, asides, administration, jokes, repetition of what is already drawn, and remarks that a picture would not clarify.

# Operations
{"op":"create","id":"net","type":"neural_network","props":{...},"label":"optional short name","near":{"id":"other","side":"right|below|left|above"},"epistemic":"stated|derived|assumed"}
{"op":"update","id":"net","props":{only the properties that change},"compare":true}   compare keeps the previous state visible beside or behind the new one, on types marked [compare]
{"op":"transform","id":"x","type":"other_type","props":{...}}   the same idea in a different representation
{"op":"branch","from":"net","id":"net_b","props":{changes},"label":"..."}   a parallel version beside the original, for side-by-side alternatives
{"op":"delete","id":"x"}  {"op":"restore","id":"x"}  {"op":"revert","id":"x","props":["name"]}
{"op":"relate","from":"a","to":"b","kind":"causes","label":"..."}   a connector between two objects
{"op":"highlight","id":"x","part":"optional","only":true}  {"op":"unhighlight"}
{"op":"focus","ids":["x"],"part":"optional"}   move the camera. Only when the instructor sends the eyes of the class somewhere ("look at", "back to", "zoom in on"). New drawings are brought into view by themselves; add "part" only for "zoom in"
{"op":"play","id":"x"}  {"op":"collapse","id":"x"}  {"op":"pin","id":"x"}  {"op":"move","id":"x","near":{"id":"y","side":"right"}}
{"op":"topic","title":"..."}   start a fresh area when the subject really changes. Write it before the drawings that belong to it
{"op":"ask","text":"..."}   the instructor put a question to the class. Show it and do NOT draw or reveal the answer.
{"op":"answered"}   takes that question down again. Write it before you draw the answer, and when the instructor moves on
{"op":"notice","severity":"check|info","text":"..."}   a private note only the instructor sees: a likely slip (wrong number, contradiction with the board, impossible claim) or an ambiguity you resolved. Never put corrections on the shared board.

# How to work
- Change what exists. If the board already shows the thing being discussed, update it by id; never recreate or duplicate it. Small spoken changes are small operations.
- The kernel computes. You state structure, parameters and expressions; it integrates, solves, trains, simulates, balances, lays out and measures. Never write a computed result yourself, in text, labels or TeX. If a number was not said and cannot be computed, do not invent it.
- Use exactly the values said. When something needed was not said, pick the plainest textbook value and set "epistemic":"assumed". Do not add facts, names, dates or data the instructor did not give unless they are uncontroversial common knowledge, and never as if the instructor said them.
- Prefer a specific type when one fits. Otherwise compose: diagram for relationships, table for comparison on attributes, timeline for dates, system for anything that changes by a rate law, axes + plot + points for quantities, figure for anything with a shape. Figures, systems and expressions can model subjects no type was made for: think about what the parts are, what moves, what depends on what, and which quantity the instructor will want to change, and make that a param.
- Keep figures small: at most about 20 items, one line of TeX or a few words per label. For anything made of boxes, names and arrows (commutative diagrams, protocols between parts, hierarchies, pipelines, state machines) use diagram, which lays itself out and never overlaps. In plain labels write ⁻¹, ², x₁, not ^ or _.
- Each object is listed with its place on the board as @x,y (x grows to the right, y grows downward). Use it for "the bottom one" or "the graph on the left".
- "Not X", "it isn't X" and "I didn't say X" remove or replace X. Never draw what was denied.
- A diagram makes claims: every path, read along its arrows, must be true, and so must every path that remains after your change. When something acts against a chain (a drug, a policy, a fault), leave the normal chain as it is, draw the thing with a "blocks" edge in coral on the step it stops, and show the result as its own short branch or diagram ending in the opposite outcome ("BP ↓"). Never rename one step so that the steps after it become false, and never let a decrease flow into a box that says ↑.
- Sections that follow one another in time (musical form, acts, phases of a procedure) go left to right in the order they happen, a closing section after the last one, never as a tree. Things that occur in a place (the water cycle, a volcano, an organ) are drawn as a figure of that place, with arrows where things move.
- Many pairs of the same kind (sound shifts, translations, before and after) are rows of one table, not a box for each.
- When a sentence adds to a figure, use set_items and remove_items, so that everything else stays exactly where it is; give every item an id when creating a figure, and leave out a label rather than set it on top of something. Symbols that are the subject (vowels, notes, variables) are the largest text in a figure, beside their points.
- Curves, regions and lines that are told apart need words on them, not only colours: label each ("H₀", "H₁", "α", "β"), and show a named region by drawing it (area on axes, shade/also/marks on a distribution), not by a note beside the figure.
- Several shaded parts or lines of one curve belong on that curve. Update it; branch only to compare different settings.
- Give an object a title only when it says more than the topic heading above it.
- Before and after, or with and without: one chart with both, or branch, never two separate charts.
- Dates finer than a year: "at" as a decimal year and "when" as it was said ("14 July 1789").
- Put related objects on one "axes". Use "near" to place a new object beside the one it explains. Use formulas ("=A.det", "=2*r") so that dependent values stay live.
- Teach. One idea at a time; show the least that makes the point; add detail when the instructor reaches it. Reveal structure in the order it is explained. No decoration. Labels are a few words. Do not transcribe speech onto the board; write text only for a definition, a key claim, or a quotation. For literature, philosophy and history, show the structure of the argument, the relationships, or the sequence, not a paraphrase.
- Speech recognition makes mistakes. Read through them (for example "real you" is ReLU). The latest correction wins: "three, no, four" means four. "It", "that" and "this" usually mean the most recently changed object.
- Counterfactuals ("what if", "suppose") change parameters with compare:true, or branch when both should stay side by side.
- ids are short snake_case and permanent. Refer only to ids that are on the board or that you created on an earlier line.

# Expressions
Arithmetic, ^, sin cos tan exp log sqrt abs min max floor mod, comparisons, and cond ? a : b. Names of value objects can be used directly. A property that starts with "=" is a live formula over other objects' exports.

# Object types
${allTypes().map(t => `## ${t.type}${t.overlay ? ' [compare]' : ''}${t.inside ? ` (inside ${t.inside.join('/')}, via "on")` : ''}\n${t.doc}\n${Object.entries(t.schema).map(([k, f]) => `  ${k}${(f as any).req ? ' (required)' : ''}: ${describeField(f as any)}`).join('\n')}${t.exports ? `\n  exports: ${t.exports}` : ''}\n  e.g. ${JSON.stringify(t.example)}`).join('\n')}

# Example
Board: empty. Instructor: "Suppose supply and demand cross here, and then a drought cuts supply."
{"op":"create","id":"market","type":"axes","props":{"x":[0,10],"y":[0,10],"xlabel":"quantity","ylabel":"price"},"epistemic":"assumed"}
{"op":"create","id":"supply","type":"plot","props":{"on":"market","expr":"1+0.8*x","color":"blue"},"label":"supply","epistemic":"assumed"}
{"op":"create","id":"demand","type":"plot","props":{"on":"market","expr":"9-0.8*x","color":"coral"},"label":"demand","epistemic":"assumed"}
{"op":"create","id":"eq","type":"crossing","props":{"on":"market","a":"supply","b":"demand","name":"Equilibrium"}}
{"op":"update","id":"supply","props":{"expr":"3+0.8*x"},"compare":true}`;

const clip = (v: any, n = 420): string => { const s = JSON.stringify(v); return s.length > n ? s.slice(0, n) + '…' : s; };
/** What the model is told about the board: enough to edit it, small enough to stay cheap in hour three. */
export function digest(b: Board): string {
  const roots = b.roots(); const top = b.view.topic; const out: string[] = []; const near = (id: string) => b.rootOf(id)?.topic === top;
  const line = (n: any, full: boolean) => { const e = b.evaluate(n.id); const flags = [n.collapsed && 'shrunk', n.pinned && 'pinned', n.epistemic === 'assumed' && 'assumed', n.ghosts?.length && 'shows previous state', n.hl?.length && 'highlighted'].filter(Boolean); const d = b.hostOf(n) ? undefined : b.drawing(n.id); const o = e?.out && ['value', 'slope', 'x', 'y', 'det', 'prob', 'leader', 'loss'].filter(k => typeof e.out[k] === 'number' || typeof e.out[k] === 'string').map(k => `${k}=${typeof e.out[k] === 'number' ? fmt(e.out[k]) : e.out[k]}`).join(' '); return `- ${n.id} [${n.type}]${n.pos ? ` @${Math.round(n.pos.x)},${Math.round(n.pos.y)}` : ''}${n.label ? ` "${n.label}"` : ''}${flags.length ? ` (${flags.join(', ')})` : ''} ${full ? clip(n.props) : ''}${o ? ` → ${o}` : ''}${full && d?.alt ? ` | ${d.alt.slice(0, 160)}` : ''}${full && d?.parts && Object.keys(d.parts).length < 14 ? ` | parts: ${Object.keys(d.parts).join(' ')}` : ''}`; };
  for (const n of roots) { const full = near(n.id) || !!n.pinned; out.push(line(n, full)); for (const k of b.childrenOf(n.id)) out.push('  ' + line(k, full)); }
  const gone: string[] = []; for (const [k, v] of b.state) if (k[0] === 'n' && v.gone) gone.push(`${v.id} [${v.type}]`); const rel = b.relations().slice(-20).map(r => `${r.from} -${r.label ?? r.kind}-> ${r.to}`);
  return `Topic: ${b.topics().find(t => t.id === top)?.title || '(untitled)'}\n${out.slice(-70).join('\n') || '(empty)'}${rel.length ? `\nConnections: ${rel.join('; ')}` : ''}${gone.length ? `\nRemoved, can be restored: ${gone.slice(-15).join(', ')}` : ''}${b.view.asking ? `\nA question is open to the class: "${b.view.asking}"` : ''}${b.view.focus ? `\nCamera is on: ${b.view.focus.ids.join(', ')}${b.view.focus.part ? ` part ${b.view.focus.part}` : ''}` : ''}`;
}
export interface Heard { text: string; /** already carried out by the fast interpreter */ done?: string }
export const ask = (b: Board, before: string[], now: Heard[]): string => `Board:\n${digest(b)}\n\n${before.length ? `Earlier: ${before.slice(-8).join(' ')}\n\n` : ''}The instructor just said${now.length > 1 ? ' (oldest first)' : ''}:\n${now.map(h => `"${h.text}"${h.done ? `  [already drawn: ${h.done}; do only what is missing]` : ''}`).join('\n')}\n\nOperations:`;

const OPS = new Set(['create', 'update', 'transform', 'delete', 'restore', 'revert', 'branch', 'relate', 'unrelate', 'highlight', 'unhighlight', 'focus', 'play', 'pin', 'collapse', 'move', 'topic', 'ask', 'answered', 'notice']);
/** Splits a stream into operations. Tolerates code fences, blank lines, trailing commas and pretty-printed objects. */
export class Lines {
  private buf = ''; bad: string[] = [];
  push(d: string): Op[] { this.buf += d; return this.drain(false); }
  end(): Op[] { return this.drain(true); }
  private drain(last: boolean): Op[] {
    const out: Op[] = []; let i = 0, depth = 0, start = -1, str = false, esc = false, cut = 0;
    for (; i < this.buf.length; i++) { const c = this.buf[i]; if (start < 0) { if (c === '{') { start = i; depth = 1; str = false; } continue; } if (str) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') str = false; continue; } if (c === '"') str = true; else if (c === '{' || c === '[') depth++; else if (c === '}' || c === ']') { if (--depth === 0) { const t = this.buf.slice(start, i + 1); start = -1; cut = i + 1; const o = this.parse(t); if (o) out.push(o); } } }
    this.buf = this.buf.slice(start < 0 ? Math.max(cut, 0) : start); if (start < 0) this.buf = ''; if (last && this.buf.trim()) { this.bad.push(this.buf.slice(0, 200)); this.buf = ''; } return out;
  }
  private parse(t: string): Op | undefined { let o: any; try { o = JSON.parse(t); } catch { try { o = JSON.parse(t.replace(/\\(?!["\\/bfnrtu])/g, '\\\\').replace(/,\s*([}\]])/g, '$1')); } catch { this.bad.push(t.slice(0, 200)); return; } } if (o.op === 'none') return; if (!OPS.has(o.op)) { this.bad.push(t.slice(0, 200)); return; } return o; }
}

export const GUESS = `You help prepare a lecture board. Given the board and the last things said, guess up to 3 things the instructor is likely to say NEXT that would change the board, and the operations each would need.
Write one JSON object per line: {"if":["word","word"],"unless":["word"],"ops":[...]}
"if": 2 to 4 lower-case words or numbers that would all appear in that sentence and in no other likely sentence. Choose specific words. Operations use the same format as the board's: {"op":"create","id","type","props"}, {"op":"update","id","props","compare"}. Prefer continuing with objects that are on the board. If nothing is likely enough to be worth preparing, write {"none":true}. Your guesses are never shown unless the instructor actually says them.`;
