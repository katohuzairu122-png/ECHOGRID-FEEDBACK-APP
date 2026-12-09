// Offline validator for the Batch 2 Part B drafts. Not imported by the application.
//   node validate.mjs            validate batches, check shards are in sync, print coverage
//   node validate.mjs --write    also (re)write the per-locale shard files from the batches
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { build, NAMESPACES } from './scope.mjs';

export const LOCALES = ['hi', 'ur', 'fil', 'bn', 'sw', 'lg', 'tr', 'de', 'pt', 'ru', 'id', 'zh-Hans'];
const SCRIPT = { hi: /\p{Script=Devanagari}/u, ur: /\p{Script=Arabic}/u, bn: /\p{Script=Bengali}/u, ru: /\p{Script=Cyrillic}/u, 'zh-Hans': /\p{Script=Han}/u };
const LATIN = /\p{Script=Latin}/u;
const here = new URL('./', import.meta.url);
const readJson = (url) => JSON.parse(readFileSync(url, 'utf8'));
const BIDI = /[‎‏‪-‮⁦-⁩�]/u;

/** Strings that legitimately stay identical to English: brand, symbols, technical tokens. Everything else must be translated. */
const invariant = existsSync(new URL('invariant.json', here)) ? readJson(new URL('invariant.json', here)) : {};

/** Parses ICU arguments: [{name, type, categories?}]. Handles nested plural/select blocks with balanced braces. */
export function icuArguments(text) {
  const args = [];
  const walk = (s) => {
    for (let i = 0; i < s.length; i += 1) {
      if (s[i] !== '{') continue;
      let depth = 1; let j = i + 1;
      while (j < s.length && depth) { if (s[j] === '{') depth += 1; else if (s[j] === '}') depth -= 1; j += 1; }
      if (depth) throw new Error(`Unbalanced braces in: ${text}`);
      const inner = s.slice(i + 1, j - 1);
      const m = /^\s*(\w+)\s*(?:,\s*(\w+)\s*(?:,([\s\S]*))?)?$/.exec(inner);
      if (!m) throw new Error(`Unparseable argument {${inner}}`);
      const [, name, type, rest] = m;
      if (type === 'plural' || type === 'select' || type === 'selectordinal') {
        const cats = []; const body = rest ?? '';
        const re = /(=\d+|\w+)\s*\{/g; let mm;
        let k = 0;
        while ((mm = re.exec(body.slice(k)))) {
          const start = k + mm.index + mm[0].length; let d = 1; let e = start;
          while (e < body.length && d) { if (body[e] === '{') d += 1; else if (body[e] === '}') d -= 1; e += 1; }
          cats.push(mm[1]); walk(body.slice(start, e - 1)); k = e;
          re.lastIndex = 0;
        }
        args.push({ name, type, categories: cats });
      } else args.push({ name, type: type ?? 'simple' });
      i = j - 1;
    }
  };
  walk(text);
  return args;
}
const signature = (args) => [...new Set(args.map((a) => `${a.name}:${a.type}`))].sort().join('|');
const digits = (text) => { const outside = text.replace(/\{[^{}]*\}/g, ' '); return (outside.match(/\d+(?:[.,]\d+)?/g) ?? []).sort().join(','); };
const hashes = (text) => (text.match(/#/g) ?? []).length;
const TOKENS = ['Tentaship', 'HTTPS', 'https', 'WhatsApp', 'QR', 'PDF', 'JPEG', 'PNG', 'WebP', 'MB', 'USB', 'SMS', 'PIN', 'ID', 'URL', 'Stripe', 'Instagram', 'Facebook', 'TikTok', 'X', 'LinkedIn', 'YouTube'];
const PLAN_NAMES = []; // filled by scope when plan names are identified in the English source (see invariant.json)

export function validateEntry(key, english, value, locale) {
  const problems = [];
  if (typeof value !== 'string' || value.trim() === '') return [`${locale} ${key}: empty or not a string`];
  if (BIDI.test(value)) problems.push(`${locale} ${key}: bidi control or replacement character`);
  if (/[<>]/.test(value) && !/[<>]/.test(english)) problems.push(`${locale} ${key}: markup not present in English`);
  if (english.startsWith(' ') !== value.startsWith(' ') || english.endsWith(' ') !== value.endsWith(' ')) problems.push(`${locale} ${key}: edge whitespace differs`);
  let en; let tr;
  try { en = icuArguments(english); tr = icuArguments(value); } catch (error) { return [...problems, `${locale} ${key}: ${error.message}`]; }
  if (signature(en) !== signature(tr)) problems.push(`${locale} ${key}: ICU argument drift (${signature(en)} vs ${signature(tr)})`);
  const rules = new Intl.PluralRules(locale === 'fil' ? 'fil' : locale);
  const required = new Set(rules.resolvedOptions().pluralCategories);
  for (const arg of tr.filter((a) => a.type === 'plural')) {
    const have = new Set(arg.categories);
    if (!have.has('other')) problems.push(`${locale} ${key}: plural {${arg.name}} lacks 'other'`);
    for (const c of required) if (!have.has(c)) problems.push(`${locale} ${key}: plural {${arg.name}} lacks CLDR category '${c}'`);
    for (const c of have) if (!/^=\d+$/.test(c) && !required.has(c) && c !== 'other') problems.push(`${locale} ${key}: plural {${arg.name}} has category '${c}' not used by ${locale}`);
  }
  if (en.some((a) => a.type === 'plural') && hashes(english) > 0 && hashes(value) === 0) problems.push(`${locale} ${key}: plural lost its '#' count`);
  if (digits(english) !== digits(value)) problems.push(`${locale} ${key}: numeric tokens differ (${digits(english)} vs ${digits(value)})`);
  for (const t of TOKENS) if (new RegExp(`(^|[^\\p{L}])${t}([^\\p{L}]|$)`, 'u').test(english) && !value.includes(t)) problems.push(`${locale} ${key}: token '${t}' not preserved`);
  const letters = value.replace(/\{[^{}]*\}/g, '').replace(/[^\p{L}]/gu, '');
  const allowed = invariant[key]; // string = every locale keeps it; object = reviewed per-locale loanword
  const sameAllowed = typeof allowed === 'string' ? value === allowed : Boolean(allowed && allowed[locale] === value);
  if (value === english) {
    if (!sameAllowed) problems.push(`${locale} ${key}: identical to English and not listed as invariant`);
  } else if (letters) {
    if (SCRIPT[locale] && !SCRIPT[locale].test(value)) problems.push(`${locale} ${key}: no ${locale} script characters`);
    if (!SCRIPT[locale] && !LATIN.test(value)) problems.push(`${locale} ${key}: no Latin characters`);
    if (value.toLowerCase() === english.toLowerCase()) problems.push(`${locale} ${key}: English carry-over`);
  }
  return problems;
}

export function loadBatches() {
  const dir = new URL('batches/', here);
  const merged = {}; const duplicates = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    for (const [key, values] of Object.entries(readJson(new URL(file, dir)))) {
      if (key in merged) duplicates.push(`${key} (${file})`);
      merged[key] = values;
    }
  }
  return { merged, duplicates };
}

export function validateAll() {
  const { source, manifest } = build();
  const { merged, duplicates } = loadBatches();
  const problems = duplicates.map((d) => `duplicate key ${d}`);
  const shards = Object.fromEntries(LOCALES.map((l) => [l, {}]));
  for (const [key, values] of Object.entries(merged)) {
    if (!(key in source)) { problems.push(`out-of-scope key ${key}`); continue; }
    if (!Array.isArray(values) || values.length !== LOCALES.length) { problems.push(`${key}: expected ${LOCALES.length} values in locale order`); continue; }
    LOCALES.forEach((locale, i) => {
      problems.push(...validateEntry(key, source[key], values[i], locale));
      shards[locale][key] = values[i];
    });
  }
  const coverage = {};
  for (const m of manifest) {
    coverage[m.namespace] ??= { inScope: 0, drafted: 0 };
    coverage[m.namespace].inScope += 1;
    if (m.key in merged) coverage[m.namespace].drafted += 1;
  }
  return { problems, shards, coverage, manifest, merged };
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  const { problems, shards, coverage, manifest, merged } = validateAll();
  if (process.argv.includes('--write')) for (const l of LOCALES) writeFileSync(new URL(`${l}.json`, here), `${JSON.stringify(shards[l], null, 2)}\n`);
  else for (const l of LOCALES) {
    const path = new URL(`${l}.json`, here);
    if (!existsSync(path) || JSON.stringify(readJson(path)) !== JSON.stringify(shards[l])) problems.push(`${l}.json is out of sync with batches (run --write)`);
  }
  const drafted = Object.keys(merged).length;
  if (problems.length) { console.error(problems.slice(0, 60).join('\n')); console.error(`${problems.length} problem(s).`); process.exit(1); }
  console.log(JSON.stringify({ locales: LOCALES.length, inScopeKeys: manifest.length, draftedKeysPerLocale: drafted, remainingKeysPerLocale: manifest.length - drafted, entries: drafted * LOCALES.length, byNamespace: coverage }));
}
void NAMESPACES; void PLAN_NAMES;
