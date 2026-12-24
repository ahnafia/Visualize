import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { startAsr } from './asr.ts';
import { fromEnv, hasCredentials } from './claude.ts';
import { loadEnv } from './env.ts';
import { Rooms } from './rooms.ts';

export interface Settings { port?: number; host?: string; data?: string; models?: string; dev?: boolean; asr?: boolean; model?: import('../lang/planner.ts').Model | null; quiet?: boolean }
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
export async function start(o: Settings = {}) {
  const E = process.env; const say = (...a: any[]) => { if (!o.quiet) console.log(...a); }; const here = fileURLToPath(new URL('.', import.meta.url)); const bundled = !import.meta.url.endsWith('.ts'); const root = resolve(here, bundled ? '../..' : '../..');
  const model = o.model === null ? undefined : o.model ?? (hasCredentials() ? fromEnv() : undefined); const dir = resolve(root, o.models ?? E.CHALK_MODELS ?? 'models');
  const deps: import('./rooms.ts').Deps = { dir: resolve(root, o.data ?? E.CHALK_DATA ?? 'data'), model, predict: E.CHALK_PREDICT !== 'off' }; const rooms = new Rooms(deps);
  // The models take several seconds to load; the board is usable meanwhile.
  const hearing = o.asr === false || E.CHALK_ASR === 'off' ? Promise.resolve(undefined) : startAsr(dir, new URL(bundled ? './asr-worker.mjs' : './asr-worker.ts', import.meta.url), E.CHALK_PAUSE ? +E.CHALK_PAUSE : undefined).catch((e: any) => { console.error('Speech recognition could not start:', e.message); return undefined; });
  void hearing.then(a => { deps.asr = a; rooms.refresh(); say(`  speech   ${a ? 'ready: ' + a.models.join(' + ') : 'browser only (run npm run models for on-device recognition)'}`); }); const days = +(E.CHALK_RETENTION_DAYS ?? 0); rooms.sweep(days); const timer = setInterval(() => rooms.sweep(days), 600e3); timer.unref();
  const pub = join(root, 'dist/client'); let vite: any; if (o.dev) vite = await (await import('vite')).createServer({ root, server: { middlewareMode: true }, appType: 'spa' });
  const token = E.CHALK_CREATE_TOKEN; const made: number[] = [];
  const http = createServer((q: IncomingMessage, r: ServerResponse) => {
    const u = new URL(q.url ?? '/', 'http://x'); r.setHeader('X-Content-Type-Options', 'nosniff'); r.setHeader('Referrer-Policy', 'no-referrer'); r.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()');
    if (u.pathname === '/healthz') { r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify({ ok: true, speech: deps.asr?.models ?? [], planner: model?.name ?? null })); return; }
    if (u.pathname === '/api/rooms' && q.method === 'POST') { if (token && q.headers['x-chalk-token'] !== token) { r.writeHead(401).end(); return; } const now = Date.now(); while (made[0] < now - 60e3) made.shift(); if (made.length > 60) { r.writeHead(429).end(); return; } made.push(now); r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(rooms.create())); return; }
    if (vite) { vite.middlewares(q, r); return; } if (q.method !== 'GET' && q.method !== 'HEAD') { r.writeHead(405).end(); return; }
    let f = normalize(join(pub, decodeURIComponent(u.pathname))); if (!f.startsWith(pub) || !existsSync(f) || statSync(f).isDirectory()) f = join(pub, 'index.html'); if (!existsSync(f)) { r.writeHead(503, { 'Content-Type': 'text/plain' }).end('Not built yet. Run: npm run build'); return; }
    if (f.endsWith('.html')) r.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws: wss:; media-src 'self' blob:; worker-src 'self' blob:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'"); r.setHeader('Content-Type', MIME[extname(f)] ?? 'application/octet-stream'); r.setHeader('Cache-Control', /\/assets\//.test(f) ? 'public, max-age=31536000, immutable' : 'no-cache'); createReadStream(f).pipe(r);
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20, perMessageDeflate: { threshold: 4096 } });
  http.on('upgrade', (q, sock, head) => { const u = new URL(q.url ?? '/', 'http://x'); if (u.pathname !== '/ws') { if (!vite) sock.destroy(); return; } const og = q.headers.origin; if (og && new URL(og).host !== q.headers.host) { sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; } wss.handleUpgrade(q, sock, head, ws => { const to = setTimeout(() => ws.close(1008), 10e3); ws.once('message', d => { clearTimeout(to); let m: any; try { m = JSON.parse(String(d)); } catch { ws.close(1007); return; } const room = m?.t === 'hello' && rooms.get(String(m.room)); if (!room) { ws.send(JSON.stringify({ t: 'error', why: 'no such lecture' })); ws.close(1000); return; } room.join(ws, typeof m.key === 'string' ? m.key : undefined, +m.since || 0); }); ws.on('error', () => { }); (ws as any).alive = true; ws.on('pong', () => { (ws as any).alive = true; }); }); });
  const beat = setInterval(() => { for (const c of wss.clients as any) { if (!c.alive) { c.terminate(); continue; } c.alive = false; c.ping(); } }, 25e3); beat.unref();
  await new Promise<void>((ok, no) => { http.once('error', no); http.listen(o.port ?? +(E.PORT ?? 4173), o.host ?? E.HOST ?? '127.0.0.1', ok); }); const port = (http.address() as any).port; say(`Chalk is at http://localhost:${port}`); say(`  planner  ${model?.name ?? 'off: set ANTHROPIC_API_KEY in .env. Built-in subjects work without it.'}`);
  return { port, rooms, hearing, close: async () => { clearInterval(timer); clearInterval(beat); rooms.close(); for (const c of wss.clients) c.terminate(); http.closeAllConnections(); await new Promise(r => http.close(r)); await vite?.close(); await (await hearing)?.close(); } };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) { loadEnv(); start({ dev: process.argv.includes('--dev') }).then(s => { const bye = () => s.close().then(() => process.exit(0)); process.on('SIGINT', bye); process.on('SIGTERM', bye); }, e => { console.error(e.message); process.exit(1); }); }
