/**
 * What the planner may only do on the speaker's word: take something away, send the eyes of the class somewhere, put a mark on something.
 * Such an operation quotes the words that ask for it ("asked"), and the quote is looked up in what was said. No list of words decides: it holds
 * for every phrasing, subject and language, and an operation nobody asked for has nothing to quote.
 */
import type { Node, Op } from '../core/ir.ts';

const flat = (s: string) => ` ${s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
/** Whether these words were really said, in this order. */
export const wasSaid = (quote: unknown, said: string[]): boolean => typeof quote === 'string' && flat(quote).trim() !== '' && said.some(s => flat(s).includes(flat(quote)));
/** What tells one entry of a list from another: its id and the words it carries. */
const marks = (x: any): string[] => { if (typeof x === 'string') return [x.trim().toLowerCase()].filter(Boolean); if (Array.isArray(x)) return marks(x[0]); if (!x || typeof x !== 'object') return []; return [x.id && `#${x.id}`, ...[x.label, x.text, x.name].map(w => typeof w === 'string' && w.trim().toLowerCase())].filter(Boolean) as string[]; };
/** Entries of lists that an update sends again in full and that would be gone without another in their place. */
export function lost(n: Node, props: Record<string, any>): string[] {
  const out: string[] = []; for (const [k, next] of Object.entries(props)) { const was = n.props[k]; if (!Array.isArray(was) || !Array.isArray(next) || next.length >= was.length) continue; const has = new Set(next.flatMap(marks)); out.push(...was.filter(x => { const m = marks(x); return m.length && !m.some(q => has.has(q)); }).map(x => marks(x).at(-1)!.replace(/^#/, ''))); } return out;
}
/** Why an operation may not be carried out as it stands, if it may not. `n`: the object it is about. */
export function ungrounded(op: Op, n: Node | undefined, said: string[]): string | undefined {
  if (wasSaid((op as any).asked, said)) return; const how = 'add "asked" with the exact words of the instructor that ask for it, or leave it as it is';
  if (op.op === 'delete' && n) return `this takes ${op.id} off the board. If it is to change, update it. If it is to go, ${how}`;
  if (op.op === 'highlight' || op.op === 'focus') return `this draws the eyes of the class somewhere: ${how}`;
  if (op.op === 'update' && op.props && n) { const l = lost(n, op.props); if (l.length) return `this would take away ${l.slice(0, 8).map(x => `"${x.slice(0, 30)}"`).join(', ')}. Send only what changes, or ${how}`; }
}
