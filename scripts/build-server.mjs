import { build } from 'esbuild';
await build({ entryPoints: { main: 'src/server/main.ts', 'asr-worker': 'src/server/asr-worker.ts' }, outdir: 'dist/server', outExtension: { '.js': '.mjs' }, bundle: true, platform: 'node', format: 'esm', target: 'node22', packages: 'external', sourcemap: true, logLevel: 'info' });
