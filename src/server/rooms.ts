/** One lecture: the authoritative board, everyone connected to it, and its log on disk. */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { WebSocket } from 'ws';
import { Board } from '../core/index.ts';
import type { Entry } from '../core/ir.ts';
import { Conductor, type Segment } from '../lang/conductor.ts';
import type { Model } from '../lang/planner.ts';
import { forStudents, type Caps, type Role, type ToClient, type ToServer } from '../shared/protocol.ts';
import type { Asr, Ear } from './asr.ts';

const ID = /^[a-z0-9]{6,24}$/; const sha = (s: string) => createHash('sha256').update(s).digest(); const lines = <T>(f: string): T[] => { if (!existsSync(f)) return []; const o: T[] = []; for (const l of readFileSync(f, 'utf8').split('\n')) if (l) try { o.push(JSON.parse(l)); } catch { break; /* the process died while writing this line */ } return o; };
interface Peer { ws: WebSocket; role: Role; ear?: Ear; budget: number; at: number }
export interface Deps { dir: string; model?: Model; asr?: Asr; predict: boolean }
export class Room {
  readonly board: Board; readonly mind: Conductor; private peers = new Set<Peer>(); private captions = false; /** when students could read along: [from, to) pairs */ private open: [number, number][] = []; private cam?: [number, number, number, number]; private touched = Date.now(); private dir: string;
  constructor(readonly id: string, private keyHash: string, private d: Deps) {
    this.dir = join(d.dir, id); const log = lines<Entry>(join(this.dir, 'log.ndjson')); let b: Board; try { b = Board.replay(log); } catch { b = new Board(); for (const e of log) { try { b.applyEntry(e); } catch { break; } } } this.board = b;
    this.mind = new Conductor(this.board, { model: d.model, predict: d.predict, emit: e => { if (e.t === 'control') this.all({ t: 'event', e }); else if (e.t === 'status') { this.staff({ t: 'event', e }); this.all({ t: 'event', e: { t: 'status', thinking: e.thinking, frozen: e.frozen, queue: 0 } }, 'student'); } else this.staff({ t: 'event', e }); if (e.t === 'heard') { this.append('transcript.ndjson', e.seg); if (this.captions && e.seg.text) this.all({ t: 'caption', seg: { id: e.seg.id, text: e.seg.text, at: e.seg.at, by: '' } }, 'student'); } } }); this.mind.transcript.push(...lines<Segment>(join(this.dir, 'transcript.ndjson'))); const was = lines<{ open: [number, number | null][] }>(join(this.dir, 'captions.ndjson')).at(-1)?.open ?? []; this.open = was.map(([a, b]) => [a, b ?? Infinity]); this.captions = was.some(([, b]) => b === null);
    this.board.onEntry(e => { this.append('log.ndjson', e); const s = JSON.stringify({ t: 'entry', e } satisfies ToClient), v = JSON.stringify({ t: 'entry', e: forStudents(e) } satisfies ToClient); for (const p of this.peers) this.raw(p, p.role === 'instructor' ? s : v); });
  }
  private append(f: string, o: unknown) { try { appendFileSync(join(this.dir, f), JSON.stringify(o) + '\n'); } catch (e: any) { this.staff({ t: 'event', e: { t: 'notice', severity: 'error', text: `This lecture is not being saved: ${e.message}` } }); } }
  owns(key?: string) { return !!key && timingSafeEqual(sha(key), Buffer.from(this.keyHash, 'hex')); }
  private raw(p: Peer, s: string) { if (p.ws.readyState !== 1) return; if (p.ws.bufferedAmount > 8e6) { p.ws.close(1013, 'too slow; reconnect to catch up'); return; } p.ws.send(s); }
  private all(m: ToClient, role?: Role) { const s = JSON.stringify(m); for (const p of this.peers) if (!role || p.role === role) this.raw(p, s); } private staff(m: ToClient) { this.all(m, 'instructor'); }
  get caps(): Caps { return { asr: this.d.asr ? 'server' : 'browser', ai: this.d.model?.name ?? null, captions: this.captions }; } get idle() { return this.peers.size ? 0 : Date.now() - this.touched; }
  /** What students may read back: only what was said while captions were on, or was shared on purpose. */
  private readable(): Segment[] { return this.mind.transcript.filter(s => s.text && this.open.some(([a, b]) => s.at >= a && s.at < b)).slice(-600).map(s => ({ id: s.id, text: s.text, at: s.at, by: '' })); }
  private setCaptions(on: boolean, all: boolean) { const now = Date.now(); if (on && all) this.open = [[0, Infinity]]; else if (on && !this.captions) this.open.push([now, Infinity]); else if (!on && this.captions) for (const o of this.open) o[1] = Math.min(o[1], now); this.captions = on; this.append('captions.ndjson', { open: this.open.map(([a, b]) => [a, b === Infinity ? null : b]) }); this.staff({ t: 'captions', on }); this.all({ t: 'captions', on, past: on ? this.readable() : [] }, 'student'); }
  private askedAt = 0; private liveAt = 0;
  /** Captions follow speech as it is spoken, a few times a second. */
  private live(text: string) { if (!this.captions || !text || Date.now() - this.liveAt < 250) return; this.liveAt = Date.now(); this.all({ t: 'caption', seg: { id: 'live', text, at: this.liveAt, by: '' } }, 'student'); }
  private count() { const n = [...this.peers].filter(p => p.role === 'student').length; this.all({ t: 'viewers', n }); }
  join(ws: WebSocket, key: string | undefined, since: number) {
    const role: Role = this.owns(key) ? 'instructor' : 'student'; const p: Peer = { ws, role, budget: 200, at: Date.now() }; this.peers.add(p); const full = !(since > 0 && since <= this.board.rev); const log = full ? this.board.log : this.board.log.filter(e => e.rev > since);
    this.raw(p, JSON.stringify({ t: 'welcome', role, room: this.id, caps: role === 'instructor' ? this.caps : { asr: 'none', ai: null, captions: this.captions }, full, log: role === 'instructor' ? log : log.map(forStudents), transcript: role === 'instructor' ? this.mind.transcript : this.captions ? this.readable() : [], frozen: this.mind.frozen, viewers: 0 } satisfies ToClient)); if (this.cam && role === 'student') this.raw(p, JSON.stringify({ t: 'cam', r: this.cam } satisfies ToClient)); this.count();
    ws.on('message', (data, bin) => { this.touched = Date.now(); if (bin) { if (p.role === 'instructor' && p.ear && (data as Buffer).length <= 64000 && (data as Buffer).length % 2 === 0) { const b = data as Buffer; const pcm = new Int16Array(b.length / 2); for (let i = 0; i < pcm.length; i++) pcm[i] = b.readInt16LE(i * 2); p.ear.audio(pcm); } return; } p.budget = Math.min(200, p.budget + ((Date.now() - p.at) / 1000) * 60); p.at = Date.now(); if (--p.budget < 0) return; let m: ToServer; try { m = JSON.parse(String(data)); } catch { return; } this.handle(p, m); });
    ws.on('close', () => { p.ear?.close(); this.peers.delete(p); this.touched = Date.now(); this.count(); });
  }
  private handle(p: Peer, m: ToServer) {
    if (m.t === 'ask' && p.role === 'student') { /* the instructor decides; one request is enough for a while */ if (!this.captions && Date.now() - this.askedAt > 60e3) { this.askedAt = Date.now(); this.staff({ t: 'asked', for: 'captions' }); } return; }
    if (p.role !== 'instructor') return; const M = this.mind;
    switch (m.t) {
      case 'say': if (typeof m.text === 'string') M.say(m.text.slice(0, 2000)); return; case 'partial': if (typeof m.text === 'string') { M.partial(m.text.slice(0, 2000)); this.live(m.text.slice(0, 2000)); } return;
      case 'ops': { if (!Array.isArray(m.ops) || m.ops.length > 200) return; const r = this.board.transact(m.ops, { by: 'instructor', said: m.said, group: typeof m.ref === 'string' ? m.ref.slice(0, 40) : undefined }); if (r.rejected.length) this.raw(p, JSON.stringify({ t: 'rejected', ref: m.ref, why: r.rejected[0].why } satisfies ToClient)); return; }
      case 'undo': this.board.undo(); return; case 'redo': this.board.redo(); return; case 'freeze': M.setFrozen(!!m.v); this.all({ t: 'event', e: { t: 'control', c: { do: m.v ? 'freeze' : 'resume' } } }, 'student'); return;
      case 'mic': if (m.on && this.d.asr) p.ear ??= this.d.asr.listen({ partial: (t, settled) => { M.partial(t, settled); this.live(t); }, final: t => M.say(t), slow: ms => this.staff({ t: 'event', e: { t: 'notice', severity: 'info', text: `Speech recognition is running behind (${Math.round(ms)} ms per chunk).` } }) }); else if (!m.on && p.ear) { const e = p.ear; p.ear = undefined; e.flush(); setTimeout(() => e.close(), 1500); } return;
      case 'cam': if (Array.isArray(m.r) && m.r.length === 4 && m.r.every(Number.isFinite)) this.all({ t: 'cam', r: (this.cam = m.r) }, 'student'); return; case 'captions': this.setCaptions(!!m.on, m.all === true); return;
      case 'forget': this.all({ t: 'gone' }); this.mind.close(); for (const q of this.peers) q.ws.close(1000); rmSync(this.dir, { recursive: true, force: true }); this.onForget?.(); return;
    }
  }
  tellCaps() { this.staff({ t: 'caps', caps: this.caps }); }
  onForget?: () => void; close() { this.mind.close(); for (const p of this.peers) p.ws.close(1001); }
}
export class Rooms {
  private open = new Map<string, Room>(); constructor(private d: Deps) { mkdirSync(d.dir, { recursive: true }); }
  create(): { room: string; key: string } { const A = 'abcdefghjkmnpqrstuvwxyz23456789'; const room = [...randomBytes(8)].map(b => A[b % A.length]).join(''), key = randomBytes(24).toString('base64url'); mkdirSync(join(this.d.dir, room), { recursive: true }); writeFileSync(join(this.d.dir, room, 'meta.json'), JSON.stringify({ key: sha(key).toString('hex'), at: Date.now() })); return { room, key }; }
  get(id: string): Room | undefined { if (!ID.test(id)) return; let r = this.open.get(id); if (!r) { const f = join(this.d.dir, id, 'meta.json'); if (!existsSync(f)) return; r = new Room(id, JSON.parse(readFileSync(f, 'utf8')).key, this.d); r.onForget = () => this.open.delete(id); this.open.set(id, r); } return r; }
  /** Unload lectures nobody is in; delete those older than the retention period. */
  sweep(days: number) { for (const [id, r] of this.open) if (r.idle > 30 * 60e3) { r.close(); this.open.delete(id); } if (days > 0) for (const id of readdirSync(this.d.dir)) { if (!ID.test(id) || this.open.has(id)) continue; const m = join(this.d.dir, id, 'log.ndjson'), f = existsSync(m) ? m : join(this.d.dir, id, 'meta.json'); if (existsSync(f) && Date.now() - statSync(f).mtimeMs > days * 864e5) rmSync(join(this.d.dir, id), { recursive: true, force: true }); } }
  /** Speech recognition has finished loading, or failed to. */
  refresh() { for (const r of this.open.values()) r.tellCaps(); }
  close() { for (const r of this.open.values()) r.close(); }
}
