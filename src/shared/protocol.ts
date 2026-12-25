import type { Entry, Op } from '../core/ir.ts';
import type { Event, Segment } from '../lang/conductor.ts';
export type Role = 'instructor' | 'student';
export interface Caps { /** where speech is recognised */ asr: 'server' | 'browser' | 'none'; ai: string | null; captions: boolean }
export type ToServer =
  | { t: 'hello'; room: string; key?: string; since: number }
  | { t: 'say'; text: string } | { t: 'partial'; text: string } | { t: 'ops'; ops: Op[]; said?: string; ref?: string }
  | { t: 'undo' } | { t: 'redo' } | { t: 'freeze'; v: boolean } | { t: 'mic'; on: boolean } | { t: 'cam'; r: [number, number, number, number] } | { t: 'captions'; on: boolean; /** also what was said before they were on */ all?: boolean } | { t: 'ask'; for: 'captions' } | { t: 'forget' };
export type ToClient =
  | { t: 'welcome'; role: Role; room: string; caps: Caps; full: boolean; log: Entry[]; transcript: Segment[]; frozen: boolean; viewers: number }
  | { t: 'entry'; e: Entry } | { t: 'rejected'; ref?: string; why: string } | { t: 'event'; e: Event } | { t: 'cam'; r: [number, number, number, number] } | { t: 'viewers'; n: number } | { t: 'caption'; seg: Segment } | { t: 'captions'; on: boolean; /** what has been captioned so far, for students */ past?: Segment[] } | { t: 'asked'; for: 'captions' } | { t: 'caps'; caps: Caps } | { t: 'gone' } | { t: 'error'; why: string };
/** What a student may receive: no private notices, no transcript, no hint of who or what produced a change. */
export const forStudents = (e: Entry): Entry => ({ rev: e.rev, kind: e.kind, ...(e.of !== undefined ? { of: e.of } : {}), at: e.at, by: 'instructor', ops: [], changes: e.changes.map(([k, b, a]) => [k, strip(b), strip(a)]), notices: [] });
const strip = (v: any) => { if (!v || typeof v !== 'object' || !('said' in v)) return v; const { said: _, ...r } = v; return r; };
