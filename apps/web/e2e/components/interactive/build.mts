import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// vite is vitest's own dependency (not a direct one of this app): resolve it from there.
const viteEntry = createRequire(createRequire(import.meta.url).resolve('vitest/package.json')).resolve('vite');
const { build } = (await import(viteEntry)) as typeof import('vite');

/** Bundles the interactive QR fixture for the browser spec: `npx tsx e2e/components/interactive/build.mts`. Output goes to the fixture cache directory only. */
const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, '../../..');
await build({
  root: web,
  logLevel: 'warn',
  configFile: false,
  resolve: { alias: [
    { find: '@/lib/actions/loyalty-customer', replacement: path.join(here, 'stub-loyalty-customer.ts') },
    { find: '@', replacement: path.join(web, 'src') },
  ] },
  esbuild: { jsx: 'automatic' },
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: path.join(web, 'node_modules/.cache/tentaship-component-fixtures'),
    emptyOutDir: false,
    minify: false,
    rollupOptions: { onwarn: (w, next) => { if (w.code !== 'MODULE_LEVEL_DIRECTIVE' && w.code !== 'SOURCEMAP_ERROR') next(w); } },
    lib: { entry: path.join(here, 'qr-entry.tsx'), formats: ['iife'], name: 'QrEntry', fileName: () => 'qr-entry.js' },
  },
});
