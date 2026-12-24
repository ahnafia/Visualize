import { defineConfig } from 'vite';
// MathJax reads its version through eval('require') unless this is defined.
export default defineConfig({ define: { PACKAGE_VERSION: '"3.2.2"' }, build: { outDir: 'dist/client', emptyOutDir: true, chunkSizeWarningLimit: 4000 }, server: { hmr: false } });
