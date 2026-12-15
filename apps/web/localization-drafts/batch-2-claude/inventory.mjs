// Offline inventory of user-facing copy that is NOT served from the message catalogue.
// Not imported by the application. Heuristic (regex) scan of non-test .tsx under src/.
//   node localization-drafts/batch-2-claude/inventory.mjs            print summary
//   node localization-drafts/batch-2-claude/inventory.mjs <out.json>  also write every finding
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = new URL('../../src/', import.meta.url).pathname;
const walk = (d, out = []) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx$/.test(n) && !/\.(test|spec|stories)\.tsx$/.test(n)) out.push(p);
  }
  return out;
};

// Text that is intentionally language-neutral: brand, units, symbols, identifiers, placeholders.
const INVARIANT = [
  /^[^\p{L}]*$/u, // no letters at all
  /^(Tentaship|Echo Grid|Tentaship (Badges|Drops|Shuffle))$/,
  /^(UUID|QR|PDF|SMS|PIN|ID|URL|HTTPS?|USD|EUR|KWD|WhatsApp|Stripe|Instagram|Facebook|TikTok|X|LinkedIn|YouTube|Google|Apple)$/,
  /^[A-Z0-9_.:/+-]{1,12}$/, // codes such as ID, KWD, +965
  /^[a-z][\w-]*(\.[\w-]+)+$/, // dotted identifiers / message keys
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/, // example e-mail placeholders
  /^(https?:\/\/|\/|#|mailto:|tel:)/, // links
];
const isInvariant = (s) => INVARIANT.some((re) => re.test(s.trim()));
// Code, comments and generics that the regex mistakes for text.
const looksCode = (s) =>
  /[{}=;]|=>|&&|\|\||\bconst\b|\breturn\b|\bimport\b|\bfunction\b|\bclassName\b|\/\/|\/\*|\*\/|^[\s()*,.?:'"`/-]|[(),]\s*$|[<>]/.test(s) ||
  /^[a-z_]+$/.test(s) || /Promise|Partial|\[\]|\bas [A-Z]/.test(s) || /^(\w+\.)+\w+/.test(s);

const ATTR = /\b(aria-label|aria-description|placeholder|title|alt|label)=(?:"([^"{}]{2,})"|\{'([^'{}]{2,})'\}|\{`([^`${}]{2,})`\})/g;
const TEXT = />\s*([^<>{}\n][^<>{}]*?[\p{L}][^<>{}]*?)\s*</gu;

const findings = [];
for (const file of walk(root)) {
  const raw = readFileSync(file, 'utf8');
  // Blank comments (keeping line numbers) so prose in comments is not reported.
  const src = raw.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/^\s*\/\/.*$/gm, (c) => ' '.repeat(c.length));
  if (/i18n-ignore-file/.test(raw)) continue;
  const rel = relative(root, file);
  const lineOf = (i) => src.slice(0, i).split('\n').length;
  for (const m of src.matchAll(ATTR)) {
    const text = (m[2] ?? m[3] ?? m[4]).trim();
    findings.push({ file: rel, line: lineOf(m.index), kind: `attr:${m[1]}`, text });
  }
  for (const m of src.matchAll(TEXT)) {
    const text = m[1].replace(/\s+/g, ' ').trim();
    if (text.length < 2 || looksCode(text)) continue;
    findings.push({ file: rel, line: lineOf(m.index), kind: 'jsx-text', text });
  }
}
// Intentional exclusions, recorded so they are not mistaken for gaps.
const LEGAL = /^(app\/(privacy|terms|refunds|cookies|support)\/page\.tsx|components\/legal\/)/;
const BRAND = /^(components\/brand\/logo\.tsx)$/;
for (const f of findings) {
  f.class = isInvariant(f.text) ? 'invariant'
    : BRAND.test(f.file) || /^(Tenta|ship)$/.test(f.text) ? 'brand-asset'
    : LEGAL.test(f.file) ? 'legal-english-pending-counsel'
    : 'missing-localization';
}

const area = (f) => (f.file.startsWith('app/') ? f.file.split('/').slice(0, 3).join('/') : f.file.split('/').slice(0, 2).join('/'));
const counts = (arr) => arr.reduce((a, f) => ((a[area(f)] = (a[area(f)] ?? 0) + 1), a), {});
const missing = findings.filter((f) => f.class === 'missing-localization');
const byClass = findings.reduce((a, f) => ((a[f.class] = (a[f.class] ?? 0) + 1), a), {});
const summary = {
  scannedFiles: walk(root).length,
  total: findings.length,
  byClass,
  missingLocalization: missing.length,
  filesWithMissing: new Set(missing.map((f) => f.file)).size,
  topAreas: Object.entries(counts(missing)).sort((a, b) => b[1] - a[1]).slice(0, 25),
};
console.log(JSON.stringify(summary, null, 1));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(), summary, findings }, null, 1) + '\n');
