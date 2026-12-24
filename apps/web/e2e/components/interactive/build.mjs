import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// vite is vitest's own dependency (not a direct one of this app): resolve it from there.
const viteEntry = createRequire(createRequire(import.meta.url).resolve('vitest/package.json')).resolve('vite');
const { build } = await import(viteEntry);

/** Bundles the interactive QR and reward-notification fixtures for the browser spec: `node e2e/components/interactive/build.mjs`. Output goes to the fixture cache directory only. */
const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, '../../..');
for (const [entry, name, file] of [['qr-entry.tsx', 'QrEntry', 'qr-entry.js'], ['reward-notify-entry.tsx', 'RewardNotifyEntry', 'reward-notify-entry.js'], ['official-attachment-entry.tsx', 'OfficialAttachmentEntry', 'official-attachment-entry.js'], ['public-profile-entry.tsx', 'PublicProfileEntry', 'public-profile-entry.js']]) await build({
  root: web,
  logLevel: 'warn',
  configFile: false,
  resolve: { alias: [
    { find: '@/lib/actions/loyalty-customer', replacement: path.join(here, 'stub-loyalty-customer.ts') },
    { find: '@/lib/actions/business-public-profile', replacement: path.join(here, 'stub-public-profile.ts') },
    { find: '@', replacement: path.join(web, 'src') },
  ] },
  esbuild: { jsx: 'automatic' },
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: path.join(web, 'node_modules/.cache/tentaship-component-fixtures'),
    emptyOutDir: false,
    minify: false,
    rollupOptions: { onwarn: (w, next) => { if (w.code !== 'MODULE_LEVEL_DIRECTIVE' && w.code !== 'SOURCEMAP_ERROR') next(w); } },
    lib: { entry: path.join(here, entry), formats: ['iife'], name, fileName: () => file },
  },
});

// TSH-OD-02 Group 5: the discovery forms need next/navigation and the discovery server actions replaced by browser stand-ins (separate build so no other fixture changes).
await build({
  root: web,
  logLevel: 'warn',
  configFile: false,
  resolve: { alias: [
    { find: '@/lib/actions/discovery', replacement: path.join(here, 'stub-discovery.ts') },
    { find: 'next/navigation', replacement: path.join(here, 'stub-navigation.ts') },
    { find: '@', replacement: path.join(web, 'src') },
  ] },
  esbuild: { jsx: 'automatic' },
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: path.join(web, 'node_modules/.cache/tentaship-component-fixtures'),
    emptyOutDir: false,
    minify: false,
    rollupOptions: { onwarn: (w, next) => { if (w.code !== 'MODULE_LEVEL_DIRECTIVE' && w.code !== 'SOURCEMAP_ERROR') next(w); } },
    lib: { entry: path.join(here, 'discovery-entry.tsx'), formats: ['iife'], name: 'DiscoveryEntry', fileName: () => 'discovery-entry.js' },
  },
});


// QUALITY-01 batch 3: the report panel needs next/navigation and the report server action replaced by browser stand-ins (separate build so no other fixture changes).
await build({
  root: web,
  logLevel: 'warn',
  configFile: false,
  resolve: { alias: [
    { find: '@/lib/actions/quality-report', replacement: path.join(here, 'stub-quality-report.ts') },
    { find: 'next/link', replacement: path.join(here, 'stub-link.tsx') },
    { find: 'next/navigation', replacement: path.join(here, 'stub-navigation.ts') },
    { find: '@', replacement: path.join(web, 'src') },
  ] },
  esbuild: { jsx: 'automatic' },
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: path.join(web, 'node_modules/.cache/tentaship-component-fixtures'),
    emptyOutDir: false,
    minify: false,
    rollupOptions: { onwarn: (w, next) => { if (w.code !== 'MODULE_LEVEL_DIRECTIVE' && w.code !== 'SOURCEMAP_ERROR') next(w); } },
    lib: { entry: path.join(here, 'quality-panel-entry.tsx'), formats: ['iife'], name: 'QualityPanelEntry', fileName: () => 'quality-panel-entry.js' },
  },
});

// I18N-GOV-02I: the translation notice and the governance workspace parts need the router, link, language action and governance actions replaced by browser stand-ins.
await build({
  root: web,
  logLevel: 'warn',
  configFile: false,
  resolve: { alias: [
    { find: '@/lib/actions/translation-governance', replacement: path.join(here, 'stub-translation-governance.ts') },
    { find: '@/lib/actions/language', replacement: path.join(here, 'stub-language.ts') },
    { find: 'next/link', replacement: path.join(here, 'stub-link.tsx') },
    { find: 'next/navigation', replacement: path.join(here, 'stub-navigation.ts') },
    { find: '@', replacement: path.join(web, 'src') },
  ] },
  esbuild: { jsx: 'automatic' },
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: path.join(web, 'node_modules/.cache/tentaship-component-fixtures'),
    emptyOutDir: false,
    minify: false,
    rollupOptions: { onwarn: (w, next) => { if (w.code !== 'MODULE_LEVEL_DIRECTIVE' && w.code !== 'SOURCEMAP_ERROR') next(w); } },
    lib: { entry: path.join(here, 'translation-entry.tsx'), formats: ['iife'], name: 'TranslationEntry', fileName: () => 'translation-entry.js' },
  },
});

// QUALITY-01 batch 5: the cashier Account report card (real CSS module emitted as one named stylesheet; the server action replaced by a browser stand-in).
await build({
  root: web,
  logLevel: 'warn',
  configFile: false,
  resolve: { alias: [
    { find: '@/lib/cashier/quality-report-action', replacement: path.join(here, 'stub-cashier-quality-report.ts') },
    { find: '@', replacement: path.join(web, 'src') },
  ] },
  esbuild: { jsx: 'automatic' },
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: path.join(web, 'node_modules/.cache/tentaship-component-fixtures'),
    emptyOutDir: false,
    minify: false,
    cssCodeSplit: false,
    rollupOptions: { output: { assetFileNames: 'cashier-report-entry.[ext]' }, onwarn: (w, next) => { if (w.code !== 'MODULE_LEVEL_DIRECTIVE' && w.code !== 'SOURCEMAP_ERROR') next(w); } },
    lib: { entry: path.join(here, 'cashier-report-entry.tsx'), formats: ['iife'], name: 'CashierReportEntry', fileName: () => 'cashier-report-entry.js' },
  },
});

// NAV-UI-02: the workspace navigation and the compact language selector need the router, link and language action replaced by browser stand-ins. Its own output folder keeps the extracted CSS separate.
await build({
  root: web,
  logLevel: 'warn',
  configFile: false,
  resolve: { alias: [
    { find: '@/lib/actions/language', replacement: path.join(here, 'stub-language.ts') },
    { find: 'next/link', replacement: path.join(here, 'stub-link.tsx') },
    { find: 'next/navigation', replacement: path.join(here, 'stub-navigation.ts') },
    { find: '@', replacement: path.join(web, 'src') },
  ] },
  esbuild: { jsx: 'automatic' },
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: path.join(web, 'node_modules/.cache/tentaship-component-fixtures/nav'),
    emptyOutDir: true,
    minify: false,
    rollupOptions: { onwarn: (w, next) => { if (w.code !== 'MODULE_LEVEL_DIRECTIVE' && w.code !== 'SOURCEMAP_ERROR') next(w); } },
    lib: { entry: path.join(here, 'nav-entry.tsx'), formats: ['iife'], name: 'NavEntry', fileName: () => 'nav-entry.js' },
  },
});

// SURVEY-01: the format gallery, respondent controls and summaries (next/link replaced by a plain anchor).
await build({
  root: web,
  logLevel: 'warn',
  configFile: false,
  resolve: { alias: [
    { find: 'next/link', replacement: path.join(here, 'stub-link.tsx') },
    { find: '@', replacement: path.join(web, 'src') },
  ] },
  esbuild: { jsx: 'automatic' },
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: path.join(web, 'node_modules/.cache/tentaship-component-fixtures'),
    emptyOutDir: false,
    minify: false,
    rollupOptions: { onwarn: (w, next) => { if (w.code !== 'MODULE_LEVEL_DIRECTIVE' && w.code !== 'SOURCEMAP_ERROR') next(w); } },
    lib: { entry: path.join(here, 'survey-formats-entry.tsx'), formats: ['iife'], name: 'SurveyFormatsEntry', fileName: () => 'survey-formats-entry.js' },
  },
});

// HFR-11-R02: the progressive phone-recognition list needs its server action replaced by a browser stand-in (separate build so no other fixture changes).
await build({
  root: web,
  logLevel: 'warn',
  configFile: false,
  resolve: { alias: [
    { find: '@/lib/actions/unified-qr', replacement: path.join(here, 'stub-candidates.ts') },
    { find: '@', replacement: path.join(web, 'src') },
  ] },
  esbuild: { jsx: 'automatic' },
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: path.join(web, 'node_modules/.cache/tentaship-component-fixtures'),
    emptyOutDir: false,
    minify: false,
    rollupOptions: { onwarn: (w, next) => { if (w.code !== 'MODULE_LEVEL_DIRECTIVE' && w.code !== 'SOURCEMAP_ERROR') next(w); } },
    lib: { entry: path.join(here, 'candidates-entry.tsx'), formats: ['iife'], name: 'CandidatesEntry', fileName: () => 'candidates-entry.js', cssFileName: 'candidates-entry' },
  },
});

// HFR-11-R03: the customer TCSA offers screen needs its server actions and the router replaced by browser stand-ins (separate build so no other fixture changes).
await build({
  root: web,
  logLevel: 'warn',
  configFile: false,
  resolve: { alias: [
    { find: '@/lib/actions/tcsa', replacement: path.join(here, 'stub-tcsa.ts') },
    { find: 'next/navigation', replacement: path.join(here, 'stub-navigation.ts') },
    { find: '@', replacement: path.join(web, 'src') },
  ] },
  esbuild: { jsx: 'automatic' },
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: path.join(web, 'node_modules/.cache/tentaship-component-fixtures'),
    emptyOutDir: false,
    minify: false,
    rollupOptions: { onwarn: (w, next) => { if (w.code !== 'MODULE_LEVEL_DIRECTIVE' && w.code !== 'SOURCEMAP_ERROR') next(w); } },
    lib: { entry: path.join(here, 'tcsa-offers-entry.tsx'), formats: ['iife'], name: 'TcsaOffersEntry', fileName: () => 'tcsa-offers-entry.js', cssFileName: 'tcsa-offers-entry' },
  },
});
