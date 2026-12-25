/** Where a lecture lives. LocalSession: entirely in this browser. RemoteSession: on the server, shared. The interface is the same. */
import { Board } from '../core/index.ts';
import type { Entry, Op } from '../core/ir.ts';
import { Conductor, type Event, type Segment } from '../lang/conductor.ts';
import type { Model } from '../lang/planner.ts';
import type { Caps, Role, ToClient, ToServer } from '../shared/protocol.ts';
import { store } from './dom.ts';

export type Note = Event | { t: 'ready' } | { t: 'link'; up: boolean } | { t: 'cam'; r: [number, number, number, number] } | { t: 'viewers'; n: number } | { t: 'caption'; seg: Segment } | { t: 'captions'; on: boolean; past?: Segment[] } | { t: 'asked'; for: 'captions' } | { t: 'gone' } | { t: 'rejected'; why: string };
export interface Session {
  board: Board; role: Role; caps: Caps; transcript: Segment[]; readonly shared: boolean; room?: string;
  say(text: string): void; partial(text: string): void; ops(o: Op[], said?: string, group?: string): void; undo(): void; redo(): void; freeze(v: boolean): void; mic(on: boolean): void; audio(pcm: Int16Array): void; cam(r: [number, number, number, number]): void; captions(on: boolean, all?: boolean): void; askCaptions(): void; forget(): void; close(): void;
}
export class LocalSession implements Session {
  board: Board; role: Role = 'instructor'; caps: Caps; transcript: Segment[]; readonly shared = false; private mind: Conductor; private saving = 0;
  constructor(private on: (n: Note) => void, private o: { log?: Entry[]; transcript?: Segment[]; model?: Model; predict?: boolean; key?: string; onEntry: (e: Entry) => void }) {
    let log = o.log; if (!log && o.key) log = store.get<Entry[]>(o.key, []); try { this.board = Board.replay(log ?? []); } catch { this.board = new Board(); }
    this.mind = new Conductor(this.board, { model: o.model, predict: o.predict, emit: on }); this.transcript = this.mind.transcript; if (o.transcript) this.transcript.push(...o.transcript); this.caps = { asr: 'browser', ai: o.model?.name ?? null, captions: false };
    this.board.onEntry(e => { o.onEntry(e); if (o.key) { clearTimeout(this.saving); this.saving = window.setTimeout(() => store.set(o.key!, this.board.log), 800); } });
  }
  /** A planner that became available after the page opened. */
  setModel(m: Model) { this.mind.o.model = m; this.caps = { ...this.caps, ai: m.name }; this.on({ t: 'link', up: true }); }
  say(t: string) { this.mind.say(t); } partial(t: string) { this.mind.partial(t); }
  ops(o: Op[], said?: string, group?: string) { const r = this.board.transact(o, { by: 'instructor', said, group }); if (r.rejected.length) this.on({ t: 'rejected', why: r.rejected[0].why }); }
  undo() { this.board.undo(); } redo() { this.board.redo(); } freeze(v: boolean) { this.mind.setFrozen(v); } mic() { } audio() { } cam() { } captions() { } askCaptions() { }
  forget() { this.mind.close(); if (this.o.key) store.del(this.o.key); clearTimeout(this.saving); this.on({ t: 'gone' }); } close() { this.mind.close(); }
}
export class RemoteSession implements Session {
  board = new Board(); role: Role = 'student'; caps: Caps = { asr: 'none', ai: null, captions: false }; transcript: Segment[] = []; readonly shared = true; private ws?: WebSocket; private tries = 0; private done = false; private queue: ToServer[] = []; private ready = false; private wantMic = false;
  constructor(readonly room: string, private key: string | undefined, private on: (n: Note) => void, private onEntry: (e: Entry) => void) { this.open(); addEventListener('online', this.wake); document.addEventListener('visibilitychange', this.wake); }
  private wake = () => { if (!this.done && this.ws?.readyState === WebSocket.CLOSED) { this.tries = 0; this.open(); } };
  private open() {
    const ws = (this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)); ws.binaryType = 'arraybuffer';
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', room: this.room, key: this.key, since: this.board.rev } satisfies ToServer));
    ws.onmessage = ev => { const m: ToClient = JSON.parse(ev.data);
      switch (m.t) {
        case 'welcome': this.role = m.role; this.caps = m.caps; this.tries = 0; if (m.full) { this.board = Board.replay(m.log); } else for (const e of m.log) this.board.applyEntry(e); this.transcript.splice(0, Infinity, ...m.transcript); this.ready = true; this.on({ t: 'ready' }); this.on({ t: 'link', up: true }); this.on({ t: 'captions', on: m.caps.captions }); for (const q of this.queue.splice(0)) this.send(q); if (this.wantMic) this.send({ t: 'mic', on: true }); return;
        case 'entry': try { const had = this.board.rev; this.board.applyEntry(m.e); if (this.board.rev > had) this.onEntry(m.e); } catch { this.board = new Board(); ws.close(); } return;
        case 'event': if (m.e.t === 'heard') { const i = this.transcript.findIndex(s => s.id === (m.e as any).seg.id); if (i < 0) this.transcript.push(m.e.seg); } this.on(m.e); return;
        case 'caps': this.caps = m.caps; return; case 'gone': this.done = true; this.on(m); return; case 'error': this.done = true; this.on({ t: 'gone' }); return; case 'rejected': this.on({ t: 'rejected', why: m.why }); return; case 'captions': this.caps.captions = m.on; if (m.past) this.transcript.splice(0, Infinity, ...m.past); this.on(m); return; default: this.on(m as Note);
      } };
    ws.onclose = () => { this.ready = false; if (this.done) return; this.on({ t: 'link', up: false }); setTimeout(() => { if (!this.done && this.ws === ws) this.open(); }, Math.min(8000, 250 * 2 ** this.tries++) * (0.7 + Math.random() * 0.6)); };
  }
  private send(m: ToServer) { if (this.ready && this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); else if (m.t !== 'partial' && m.t !== 'cam' && m.t !== 'mic' && this.queue.length < 500) this.queue.push(m); }
  say(text: string) { this.send({ t: 'say', text }); } partial(text: string) { this.send({ t: 'partial', text }); } ops(ops: Op[], said?: string, group?: string) { this.send({ t: 'ops', ops, said, ref: group }); } undo() { this.send({ t: 'undo' }); } redo() { this.send({ t: 'redo' }); } freeze(v: boolean) { this.send({ t: 'freeze', v }); }
  mic(on: boolean) { this.wantMic = on; this.send({ t: 'mic', on }); } audio(pcm: Int16Array) { if (this.ready && this.ws?.readyState === 1 && this.ws.bufferedAmount < 400_000) this.ws.send(pcm.buffer as ArrayBuffer); } cam(r: [number, number, number, number]) { this.send({ t: 'cam', r }); } captions(on: boolean, all?: boolean) { this.send({ t: 'captions', on, ...(all ? { all } : {}) }); } askCaptions() { this.send({ t: 'ask', for: 'captions' }); } forget() { this.send({ t: 'forget' }); }
  close() { this.done = true; removeEventListener('online', this.wake); document.removeEventListener('visibilitychange', this.wake); this.ws?.close(); }
}
