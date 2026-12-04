#!/usr/bin/env node
// OD-35: deterministic review of es/fr/ar interface copy against en. AI-assisted/automated only: this is NOT native-speaker certification.
// Usage: node scripts/i18n-review.mjs [--json]
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const root = new URL('../messages/', import.meta.url).pathname;
const LOCALES = ['es', 'fr', 'ar'];
const flat = (o, p = '', out = {}) => { for (const [k, v] of Object.entries(o)) (v && typeof v === 'object' && !Array.isArray(v)) ? flat(v, p ? `${p}.${k}` : k, out) : (out[p ? `${p}.${k}` : k] = v); return out; };
const load = (l) => Object.fromEntries(readdirSync(join(root, l)).filter((f) => f.endsWith('.json')).map((f) => [f.replace('.json', ''), flat(JSON.parse(readFileSync(join(root, l, f), 'utf8')))]));
const en = load('en');
// ICU-aware: the SET of argument names (plural/select branch text is translated, so it is not compared).
function args(msg, out = new Set()) {
  const s = String(msg); let i = 0;
  while (i < s.length) {
    if (s[i] !== '{') { i++; continue; }
    let depth = 1, j = i + 1;
    while (j < s.length && depth > 0) { if (s[j] === '{') depth++; else if (s[j] === '}') depth--; j++; }
    const inner = s.slice(i + 1, j - 1); const c = inner.indexOf(',');
    const name = (c < 0 ? inner : inner.slice(0, c)).trim(); out.add(name);
    if (c >= 0) { const rest = inner.slice(c + 1); const c2 = rest.indexOf(','); const type = (c2 < 0 ? rest : rest.slice(0, c2)).trim();
      if (/^(plural|select|selectordinal)$/.test(type) && c2 >= 0) { const body = rest.slice(c2 + 1); let k = 0; while (k < body.length) { if (body[k] === '{') { let d = 1, m = k + 1; while (m < body.length && d > 0) { if (body[m] === '{') d++; else if (body[m] === '}') d--; m++; } args(body.slice(k + 1, m - 1), out); k = m; } else k++; } } }
    i = j;
  }
  return out;
}
const ph = (s) => [...args(s)].sort().join('|');
const tags = (s) => [...String(s).matchAll(/<\/?[a-zA-Z][^>]*>/g)].map((m) => m[0]).sort().join('|');
const BRANDS = ['Tentaship', 'Echo Grid', 'Infinicus', 'INFINICUS'];
// Legal / consent copy is OUT of scope of this review (separate approval): flagged, never treated as reviewed.
const LEGAL = /(^|\.)(legal|terms|privacy|consent|cookie|dpa|gdpr)(\.|$)|consent|privacyPolicy|termsOfService|legalNotice/i;
const KEEP_SAME = /^[\s\d\W]*$|^[A-Z0-9_.\-/@:#+% ]{1,12}$/; // numbers, symbols, codes, short acronyms
const report = { locales: {}, legalFlagged: [] };
for (const l of LOCALES) {
  const t = load(l); const r = { missingFiles: [], missingKeys: [], extraKeys: [], emptyValues: [], placeholderMismatch: [], tagMismatch: [], identicalToEnglish: [], brandMissing: [], wrongScript: [], nativeClaims: [], keysCompared: 0 };
  for (const f of Object.keys(en)) {
    if (!t[f]) { r.missingFiles.push(f); continue; }
    for (const [k, v] of Object.entries(en[f])) {
      const id = `${f}:${k}`;
      if (!(k in t[f])) { r.missingKeys.push(id); continue; }
      r.keysCompared++;
      const x = t[f][k];
      if (typeof v !== 'string' || typeof x !== 'string') continue;
      if (x.trim() === '' && v.trim() !== '') r.emptyValues.push(id);
      if (ph(v) !== ph(x)) r.placeholderMismatch.push(`${id}  en=${ph(v)} ${l}=${ph(x)}`);
      if (tags(v) !== tags(x)) r.tagMismatch.push(id);
      if (x === v && !KEEP_SAME.test(v) && v.length > 3) r.identicalToEnglish.push(id);
      for (const b of BRANDS) if (v.includes(b) && !x.includes(b)) r.brandMissing.push(`${id} (${b})`);
      if (l === 'ar' && /[A-Za-z]{4,}/.test(x.replace(/\{[^{}]+\}|<[^>]+>|https?:\S+|Tentaship|Echo Grid|Infinicus|INFINICUS|WhatsApp|Telegram|QR|PDF|CSV|SMS|API|URL|ID|OK|PIN|WebAuthn|Wi-?Fi|Apple|Google|Wallet|Stripe|Resend|Cloudflare/gi, ''))) r.wrongScript.push(`${id}: ${x.slice(0, 60)}`);
      if (/native[- ]speaker|certified translation|traducci[oó]n certificada|traduction certifi[eé]e|محترف|مترجم معتمد/i.test(x)) r.nativeClaims.push(id);
    }
    for (const k of Object.keys(t[f])) if (!(k in en[f])) r.extraKeys.push(`${f}:${k}`);
  }
  report.locales[l] = r;
}
for (const f of Object.keys(en)) for (const k of Object.keys(en[f])) if (LEGAL.test(`${f}.${k}`)) report.legalFlagged.push(`${f}:${k}`);
if (process.argv.includes('--json')) { console.log(JSON.stringify(report, null, 1)); process.exit(0); }
let bad = 0;
for (const [l, r] of Object.entries(report.locales)) {
  console.log(`\n== ${l}: ${r.keysCompared} keys compared`);
  for (const [name, list] of Object.entries(r)) if (Array.isArray(list)) { console.log(`  ${name}: ${list.length}`); if (['missingFiles','missingKeys','extraKeys','emptyValues','placeholderMismatch','tagMismatch','nativeClaims'].includes(name)) bad += list.length; }
}
console.log(`\nlegal/consent keys flagged out of scope: ${report.legalFlagged.length}`);
console.log(bad ? `\nSTRUCTURAL PROBLEMS: ${bad}` : '\nNo structural problems.');
process.exit(bad ? 1 : 0);
