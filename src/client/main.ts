import '@fontsource-variable/hanken-grotesk';
import './style.css';
import { boot } from './app.ts';
import { h, store } from './dom.ts';
import { LocalSession, RemoteSession } from './session.ts';
type Mine = { room: string; at: number }; const root = document.getElementById('app')!; const u = new URL(location.href); const mine = store.get<Mine[]>('chalk:mine', []);
const create = async (): Promise<string | undefined> => { const ask = (t?: string) => fetch('/api/rooms', { method: 'POST', headers: t ? { 'x-chalk-token': t } : {} }); let r = await ask(store.get('chalk:token', undefined as any)).catch(() => undefined); if (r?.status === 401) { const t = await token(); r = await ask(t).catch(() => undefined); if (r?.ok) store.set('chalk:token', t); } if (!r?.ok) return; const { room, key } = await r.json(); store.set(`chalk:key:${room}`, key); store.set('chalk:mine', [{ room, at: Date.now() }, ...mine].slice(0, 50)); return room; };
const token = () => new Promise<string>(ok => { const i = h('input', { type: 'password', 'aria-label': 'Access code', placeholder: 'Access code', class: 'field' }); root.replaceChildren(h('form', { class: 'hello', style: 'pointer-events:auto', onsubmit: (e: Event) => { e.preventDefault(); ok(i.value); } }, h('p', { class: 'big' }, 'Chalk'), h('p', {}, 'This server asks for a code before creating a lecture.'), h('div', { class: 'dock' }, i, h('button', { type: 'submit', style: 'width:auto;padding:0 16px' }, 'Start')))); i.focus(); });
(async () => {
  let room = /^\/r\/([a-z0-9]{6,24})/.exec(u.pathname)?.[1]; const k = /^#k=([\w-]{20,})$/.exec(u.hash)?.[1]; if (room && k) { store.set(`chalk:key:${room}`, k); if (!mine.some(m => m.room === room)) store.set('chalk:mine', [{ room, at: Date.now() }, ...mine]); }
  if (!room) { const last = mine[0]; if (last && Date.now() - last.at < 3 * 3600e3 && u.searchParams.get('new') === null) room = last.room; else room = await create(); if (room) history.replaceState(null, '', `/r/${room}`); } else if (k) history.replaceState(null, '', u.pathname + u.search);
  if (!room) { const a = boot(root, { key: 'chalk:local', make: (on, onEntry) => new LocalSession(on, { key: 'chalk:local', onEntry }) }); (window as any).chalk = a; return; }
  const key = store.get<string | undefined>(`chalk:key:${room}`, undefined); const screen = u.searchParams.has('screen'), asStudent = screen || u.searchParams.has('student'); const base = `${location.origin}/r/${room}`;
  (window as any).chalk = boot(root, { key: `chalk:${room}`, screen, share: key ? { student: base, screen: `${base}?screen`, teach: `${base}#k=${key}` } : undefined, past: mine.filter(m => m.room !== room), fresh: async () => { const r = await create(); if (r) location.href = `/r/${r}`; }, make: (on, onEntry) => new RemoteSession(room!, asStudent ? undefined : key, on, onEntry) });
})();
