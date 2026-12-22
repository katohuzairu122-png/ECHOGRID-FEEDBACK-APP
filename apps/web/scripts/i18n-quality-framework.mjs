// MASTER-04: automated translation quality framework (deterministic). Usage: node scripts/i18n-quality-framework.mjs [--json out.json] [--locale xx]
// Checks every interface locale against the English source: missing and extra keys, empty values, placeholder/markup/number integrity, script sanity,
// bidi-control balance (RTL), whitespace/punctuation/repeated-word heuristics, brand-term preservation, term consistency, untranslated detection.
// It is NOT a semantic or native-speaker review and never produces an AI_VALIDATED record (that needs an independent model or tool, I18N-GOV-02B).
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const web = resolve(import.meta.dirname, '..');
const read = (p) => JSON.parse(readFileSync(resolve(web, p), 'utf8'));
const NAMESPACES = ['analytics', 'auth', 'b2b', 'branches', 'businessCommunity', 'cashier', 'common', 'dashboard', 'feedback', 'guidance', 'landing', 'legal', 'loyalty', 'messaging', 'notifications', 'platform'];
export const REVIEWED = ['ar', 'es', 'fr'];
export const DRAFTED = ['hi', 'ur', 'fil', 'bn', 'sw', 'lg', 'tr', 'de', 'pt', 'ru', 'id', 'zh-Hans'];
const RTL = new Set(['ar', 'ur']);
const SCRIPT = { ar: /\p{Script=Arabic}/u, ur: /\p{Script=Arabic}/u, hi: /\p{Script=Devanagari}/u, bn: /\p{Script=Bengali}/u, ru: /\p{Script=Cyrillic}/u, 'zh-Hans': /\p{Script=Han}/u };
const NON_LATIN = new Set(Object.keys(SCRIPT));
const BRANDS = ['Tentaship', 'INFINICUS'];
const DIGITS = [['٠', 0], ['١', 1], ['٢', 2], ['٣', 3], ['٤', 4], ['٥', 5], ['٦', 6], ['٧', 7], ['٨', 8], ['٩', 9], ['۰', 0], ['۱', 1], ['۲', 2], ['۳', 3], ['۴', 4], ['۵', 5], ['۶', 6], ['۷', 7], ['۸', 8], ['۹', 9], ['०', 0], ['१', 1], ['२', 2], ['३', 3], ['४', 4], ['५', 5], ['६', 6], ['७', 7], ['८', 8], ['९', 9], ['০', 0], ['১', 1], ['২', 2], ['৩', 3], ['৪', 4], ['৫', 5], ['৬', 6], ['৭', 7], ['৮', 8], ['৯', 9]];
const TERMS = ['Points', 'Customer', 'Customers', 'Business', 'Cashier', 'Branch', 'Reward', 'Rewards', 'Staff', 'Settings', 'Cancel', 'Save'];

export function flatten(o, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(o)) { const key = prefix ? `${prefix}.${k}` : k; if (v && typeof v === 'object') flatten(v, key, out); else out[key] = v; }
  return out;
}
export const loadEnglish = () => { const o = {}; for (const ns of NAMESPACES) Object.assign(o, flatten(read(`messages/en/${ns}.json`), ns)); return o; };
export function loadLocale(locale) {
  if (REVIEWED.includes(locale)) { const o = {}; for (const ns of NAMESPACES) { const p = `messages/${locale}/${ns}.json`; if (existsSync(resolve(web, p))) Object.assign(o, flatten(read(p), ns)); } return o; }
  return { ...flatten(read(`localization-drafts/batch-2-entry/${locale}.json`)), ...read(`localization-drafts/batch-2-claude/${locale}.json`) };
}
const invariant = () => { try { return read('localization-drafts/batch-2-claude/invariant.json'); } catch { return {}; } };

export const toAscii = (s) => { let t = s; for (const [d, n] of DIGITS) t = t.split(d).join(String(n)); return t; };
export const numbers = (s) => (toAscii(s).replace(/(\d)[,.\u00a0\u202f\u066c\u060c ](?=\d{3}(?!\d))/g, '$1').replace(/\{[^}]*\}/g, ' ').match(/\d+/g) ?? []).sort();
export const args = (s) => [...new Set([...s.replace(/(=\d+|\b(?:zero|one|two|few|many|other))\s*\{/g, '$1 \u27e6').matchAll(/\{\s*([A-Za-z_]\w*)\s*(?=[,}])/g)].map((m) => m[1]))].sort();
export const tags = (s) => [...s.matchAll(/<\/?([a-zA-Z][\w-]*)[^>]*>/g)].map((m) => m[0].replace(/\s.*>/, '>')).sort();
const stripPlaceholders = (s) => s.replace(/\{\s*\w+\s*\}/g, ' ').replace(/\{\s*\w+\s*,\s*\w+\s*,?/g, ' ').replace(/(=\d+|\b(?:zero|one|two|few|many|other|approved|rejected|media|comment))\s*\{/g, ' ').replace(/[{}]/g, ' ').replace(/<[^>]+>/g, ' ');

export function checkEntry(locale, key, en, tr, allowSame) {
  const errors = []; const warnings = [];
  if (typeof tr !== 'string' || tr.trim() === '') { errors.push('empty'); return { errors, warnings }; }
  if (typeof en !== 'string') return { errors, warnings };
  const enArgs = args(en), trArgs = args(tr);
  if (enArgs.join() !== trArgs.join() && !(trArgs.length === 0 && /^(loyalty\.customer\.)/.test(key))) errors.push(`placeholders ${JSON.stringify(enArgs)} vs ${JSON.stringify(trArgs)}`);
  if (tags(en).join() !== tags(tr).join()) errors.push('markup tags differ');
  if (numbers(en).length > 0 && numbers(tr).length > 0 && numbers(tr).some((n) => !numbers(en).includes(n)) && !/\b[AP]M\b/.test(en) && !/\{[^}]*(plural|select)/.test(en)) errors.push(`numbers ${numbers(en)} vs ${numbers(tr)}`);
  for (const b of BRANDS) if (en.includes(b) && !tr.includes(b)) (/Echo Grid|إيكو|ايكو|ايكو/i.test(tr) ? errors : warnings).push(`brand "${b}" missing`);
  if (numbers(en).length > 0 && numbers(tr).length === 0) warnings.push('numeral written in words or omitted');
  const plain = stripPlaceholders(tr);
  const script = SCRIPT[locale];
  if (script && /[A-Za-z]{4}/.test(stripPlaceholders(en).replaceAll('Tentaship', '').replaceAll('INFINICUS', '')) && !script.test(plain) && !allowSame) (plain.replaceAll('Tentaship', '').replaceAll('INFINICUS', '').trim() === '' || plain.trim() === stripPlaceholders(en).trim() ? warnings : errors).push(`no ${locale} script characters`);
  if (script && NON_LATIN.has(locale)) { const latin = (plain.match(/[A-Za-z]{4,}/g) ?? []).filter((w) => !BRANDS.includes(w) && !en.includes(w)); if (latin.length) warnings.push(`Latin words in ${locale}: ${[...new Set(latin)].slice(0, 3).join(', ')}`); }
  if (tr !== tr.trim() && en === en.trim()) errors.push('stray leading/trailing whitespace');
  if (/ {2,}/.test(tr) && !/ {2,}/.test(en)) warnings.push('double space');
  if (/\b(\p{L}{2,})\s+\1\b/iu.test(plain)) warnings.push('repeated word');
  if (!['fr'].includes(locale) && /\s[,.;!?]/.test(plain) && !/\s[,.;!?]/.test(en)) warnings.push('space before punctuation');
  const open = (tr.match(/[([]/g) ?? []).length, close = (tr.match(/[)\]]/g) ?? []).length;
  if (open !== close) warnings.push('unbalanced brackets');
  if (RTL.has(locale)) {
    const ctl = (c) => (tr.match(new RegExp(`[${c}]`, 'g')) ?? []).length;
    if (ctl('\u202A\u202B\u202D\u202E\u2066\u2067\u2068') !== ctl('\u202C\u2069')) errors.push('unbalanced bidi controls');
  }
  if (en.length > 24 && (tr.length > en.length * 4 || tr.length < en.length * 0.18) && !NON_LATIN.has(locale)) warnings.push(`length ratio ${(tr.length / en.length).toFixed(2)}`);
  else if (en.length > 24 && tr.length > en.length * 4) warnings.push(`length ratio ${(tr.length / en.length).toFixed(2)}`);
  if (tr === en && /\p{L}{3}/u.test(plain) && !allowSame && !BRANDS.some((b) => en === b) && en.length > 3) warnings.push('identical to English (untranslated?)');
  return { errors, warnings };
}

export function runLocale(locale, english, inv) {
  const tr = loadLocale(locale);
  const missing = Object.keys(english).filter((k) => !(k in tr));
  const extra = Object.keys(tr).filter((k) => !(k in english));
  const findings = []; let strings = 0; const termVariants = new Map();
  for (const [key, value] of Object.entries(tr)) {
    if (!(key in english)) continue; strings++;
    const allow = inv[key] === value || (typeof inv[key] === 'object' && inv[key] !== null && inv[key][locale] !== undefined);
    const r = checkEntry(locale, key, english[key], value, allow);
    if (r.errors.length || r.warnings.length) findings.push({ key, errors: r.errors, warnings: r.warnings });
    if (TERMS.includes(english[key]) && typeof value === 'string') { const s = termVariants.get(english[key]) ?? new Map(); const n = value.trim().toLowerCase(); s.set(n, (s.get(n) ?? 0) + 1); termVariants.set(english[key], s); }
  }
  const inconsistent = [...termVariants].filter(([, v]) => v.size > 1).map(([term, v]) => ({ term, variants: Object.fromEntries(v) }));
  return { locale, keys: Object.keys(tr).length, checked: strings, missing, extra, errorCount: findings.filter((f) => f.errors.length).length, warningCount: findings.filter((f) => f.warnings.length).length, findings, inconsistentTerms: inconsistent };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const args_ = process.argv.slice(2); const only = args_.includes('--locale') ? args_[args_.indexOf('--locale') + 1] : null;
  const out = args_.includes('--json') ? args_[args_.indexOf('--json') + 1] : null;
  const english = loadEnglish(); const inv = invariant();
  const results = [...REVIEWED, ...DRAFTED].filter((l) => !only || l === only).map((l) => runLocale(l, english, inv));
  let bad = 0;
  for (const r of results) {
    const hard = r.missing.length + r.errorCount; bad += hard;
    console.log(`${r.locale.padEnd(8)} keys=${r.keys} missing=${r.missing.length} extra=${r.extra.length} errors=${r.errorCount} warnings=${r.warningCount} inconsistentTerms=${r.inconsistentTerms.length}`);
  }
  if (out) writeFileSync(out, JSON.stringify(results, null, 1) + '\n');
  process.exit(bad ? 1 : 0);
}
