/** The domain extension interface. A subject is a set of these definitions and nothing else. See docs/EXTENDING.md. */
import type { Schema } from './schema.ts';
import type { Drawing, Mark } from './marks.ts';
import type { Notice } from './ir.ts';
export interface Dep { id: string; type: string; p: any; out: any }
export interface ComputeCtx { get(id: string | undefined): Dep | undefined }
export interface Computed { out: any; issues?: Omit<Notice, 'id'>[]; assumptions?: string[] }
/** Maps an object's own coordinates to its drawing, so other objects can live inside it. */
export type Frame = { at(x: number, y: number, z?: number): [number, number]; depth?(x: number, y: number, z: number): number; dims: 2 | 3; x: [number, number]; y: [number, number]; z: [number, number]; plot: [number, number, number, number]; carry?(v: number[]): number[] };
export interface Kid { id: string; def: TypeDef; p: any; out: any; t: number; label?: string; ghosts: Ghost[]; hue: number; /** revision of its last change */ rev?: number }
export interface Ghost { p: any; out: any; label: string }
export interface DrawCtx { id: string; label?: string; p: any; out: any; t: number; kids: Kid[]; ghosts: Ghost[]; view: { yaw?: number; pitch?: number }; get(id: string): Dep | undefined }
export interface TypeDef {
  type: string; title: string; /** one or two sentences for the model: what it is and when it helps */ doc: string;
  schema: Schema; example?: any;
  /** words that name this object aloud */ nouns: string[];
  /** what formulas can read, e.g. "det, value" */ exports?: string;
  /** this object draws inside the coordinates of the object named by props.on */ inside?: string[];
  compute(p: any, ctx: ComputeCtx): Computed;
  /** Pure function of its context. Same input, same marks. */
  draw?(c: DrawCtx): Drawing;
  drawOn?(c: Kid & { frame: Frame; get: DrawCtx['get'] }): Mark[];
  /** What it shows, in words, when drawn inside another object. */ tell?(c: Kid): string;
  /** seconds of playable time when drawn inside another object */ durOn?(out: any): number;
  /** `out` is a set of plain numbers that can be interpolated: in-between frames are drawn exactly, not morphed */ tween?: boolean;
  /** For drawings that play out step by step: the time from which `after` differs from `before`. Playback goes on from there instead of starting over. */ resume?(before: any, after: any): number | undefined;
  /** Two of these side by side are read against each other: what both must then share, such as one scale. */ pair?(a: any, b: any): any;
  /** true if the drawing shows earlier versions itself */ overlay?: boolean;
  /** Runs before a patch is merged: lets a type accept shorthand such as {fail:"A"}. */ patch?(props: any, patch: any): any;
}
const reg = new Map<string, TypeDef>();
export function defineType(d: TypeDef): TypeDef { if (reg.has(d.type)) throw new Error(`type ${d.type} is already defined`); reg.set(d.type, d); return d; }
export const typeOf = (t: string) => reg.get(t);
export const allTypes = () => [...reg.values()];
