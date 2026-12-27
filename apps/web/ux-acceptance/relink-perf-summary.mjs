import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// PERF-04 artifact summarizer. Aggregates only anonymous route-level measurements.
// No credentials, request URLs, or user identifiers are included.
const out = process.argv[2];
if (!out) throw new Error('Usage: node relink-perf-summary.mjs <UX_OUT>');
const file = join(out, 'relink-perf-04.ndjson');
if (!existsSync(file)) {
  console.log('[PERF-04] No authenticated measurements produced; acceptance remains pending.');
  process.exit(0);
}
const samples = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
const groups = new Map();
for (const sample of samples) {
  if (sample.kind !== 'authenticated-route-readiness') throw new Error('Unexpected measurement type');
  if (!Number.isFinite(sample.durationMs) || sample.durationMs < 0) throw new Error('Invalid duration');
  const phase = sample.phase ?? 'exploratory';
  if (!['exploratory', 'targeted-document'].includes(phase)) throw new Error('Invalid measurement phase');
  const key = [sample.role, sample.route, sample.viewport, phase].join('|');
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(sample);
}
function percentile(sorted, percentage) {
  return sorted[Math.max(0, Math.ceil((percentage / 100) * sorted.length) - 1)];
}
const summary = [...groups].map(([key, rows]) => {
  const ms = rows.map((s) => s.durationMs).sort((a, b) => a - b);
  const [role, route, width, phase] = key.split('|');
  return {
    role, route, viewport: Number(width), phase, samples: rows.length,
    ready: rows.filter((r) => r.ready).length,
    redirects: rows.filter((r) => r.route !== r.finalRoute).length,
    statusErrors: rows.filter((r) => r.status !== null && r.status >= 400).length,
    apiErrors: rows.reduce((sum, r) => sum + r.apiErrors, 0),
    failedRequests: rows.reduce((sum, r) => sum + r.failedRequests, 0),
    p50Ms: percentile(ms, 50), p95Ms: percentile(ms, 95),
  };
}).sort((a, b) => a.role.localeCompare(b.role) || a.route.localeCompare(b.route) || a.viewport - b.viewport);
const result = { classification: 'disposable-local-exploratory-not-production-web-vitals', totalSamples: samples.length, summary };
writeFileSync(join(out, 'relink-perf-04-summary.json'), JSON.stringify(result, null, 2) + '\n');
console.log('[PERF-04] Recorded ' + samples.length + ' authenticated route measurements in ' + summary.length + ' groups.');
for (const row of summary) console.log(`[PERF-04] ${row.role} ${row.route} ${row.viewport}px n=${row.samples} ready=${row.ready} p50=${row.p50Ms}ms p95=${row.p95Ms}ms phase=${row.phase}`);
