import { existsSync, readFileSync } from 'node:fs';
/** Minimal .env reader: KEY=value lines, optional quotes, no expansion. Real environment variables win. */
export function loadEnv(file = '.env') { if (!existsSync(file)) return; for (const l of readFileSync(file, 'utf8').split(/\r?\n/)) { const m = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(l); if (!m || l.trim().startsWith('#')) continue; const v = m[2].replace(/^(["'])(.*)\1$/, '$2'); if (v && process.env[m[1]] === undefined) process.env[m[1]] = v; } }
