/** The visual intermediate representation: what an intelligence may say to the board. Documented in docs/IR.md. */
export type Id = string;
/** Where a fact came from. `predicted` never reaches the shared board. */
export type Epistemic = 'stated' | 'derived' | 'assumed';
export type Side = 'right' | 'below' | 'left' | 'above';
export interface Highlight { part?: string; color?: string }
export interface Node {
  id: Id; type: string; props: Record<string, any>; label?: string; topic: Id;
  /** top-left on the board; absent for objects that live inside another object's coordinates (`props.on`) */
  pos?: { x: number; y: number }; near?: { id: Id; side: Side; /** asked for in so many words */ firm?: boolean };
  /** placed by hand: layout will never move it */ held?: boolean;
  pinned?: boolean; collapsed?: boolean; gone?: boolean; hl?: Highlight[];
  /** earlier states kept visible for comparison */ ghosts?: { props: Record<string, any>; label: string }[];
  variantOf?: Id; play?: { from: number; to?: number; rate: number; seq: number };
  epistemic: Epistemic; said?: string; born: number; rev: number;
}
export interface Relation { from: Id; to: Id; kind: string; label?: string }
export interface Topic { id: Id; title: string; x: number; at: number }
export interface View { focus?: { ids: Id[]; part?: string; seq: number }; asking?: string; /** taken off the board while the question is open, because it answers it */ hidden?: Id[]; topic: Id }

export type Op =
  | { op: 'create'; id: Id; type: string; props?: Record<string, any>; label?: string; near?: { id: Id; side?: Side }; epistemic?: Epistemic }
  | { op: 'update'; id: Id; props?: Record<string, any>; label?: string; compare?: boolean }
  | { op: 'transform'; id: Id; type: string; props?: Record<string, any>; label?: string }
  | { op: 'delete'; id: Id } | { op: 'restore'; id: Id } | { op: 'revert'; id: Id; props?: string[] }
  | { op: 'branch'; from: Id; id: Id; props?: Record<string, any>; label?: string }
  | { op: 'relate'; from: Id; to: Id; kind: string; label?: string } | { op: 'unrelate'; from: Id; to: Id }
  | { op: 'highlight'; id: Id; part?: string; color?: string; only?: boolean } | { op: 'unhighlight'; id?: Id }
  | { op: 'focus'; ids: Id[]; part?: string }
  | { op: 'play'; id: Id; from?: number; to?: number; rate?: number }
  | { op: 'pin'; id: Id; value?: boolean } | { op: 'collapse'; id: Id; value?: boolean }
  | { op: 'move'; id: Id; x?: number; y?: number; near?: { id: Id; side?: Side } }
  | { op: 'topic'; title: string; id?: Id; /** give the present topic this title instead of starting another */ rename?: boolean }
  | { op: 'ask'; text: string; hide?: Id[] } | { op: 'answered' }
  | { op: 'notice'; text: string; severity?: 'info' | 'check' | 'error' };

export interface Notice { text: string; severity: 'info' | 'check' | 'error'; id?: Id; at?: number }
export type Change = [key: string, before: any, after: any];
/** One committed transaction. The log of entries is the lecture: replaying `changes` rebuilds any moment exactly. */
export interface Entry { rev: number; kind: 'tx' | 'undo' | 'redo'; of?: number; at: number; by: string; said?: string; ops: Op[]; changes: Change[]; notices: Notice[]; ms?: number; /** entries from one utterance undo together */ group?: string }
export interface TxMeta { by: string; said?: string; /** revision the author was looking at */ base?: number; at?: number; group?: string }
