// Offline release-candidate review packets. No credentials, network, or approvals are created.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { BATCH_2_DRAFT_LOCALES, LOCALE_REGISTRY, getReviewedLocaleRevision } from '../../../packages/shared-types/src/locale-registry.ts';
import { composeDraftMessages, isProtectedDraftCopy } from '../src/i18n/draft-messages.ts';

const web = fileURLToPath(new URL('../', import.meta.url));
const sourcePaths = readdirSync(resolve(web, 'messages/en')).filter(name => name.endsWith('.json')).sort().map(name => 'messages/en/' + name);
const read = path => readFileSync(resolve(web, path));
const json = path => JSON.parse(read(path).toString('utf8'));
const english = Object.fromEntries(sourcePaths.map(path => [path.split('/').at(-1).slice(0, -5), json(path)]));
function leaves(value, prefix = '') {
  if (typeof value === 'string') return [[prefix, value]];
  return value && typeof value === 'object' ? Object.entries(value).flatMap(([key, child]) => leaves(child, prefix ? prefix + '.' + key : key)) : [];
}
const output = process.argv[2];
if (!output) throw Error('Provide a new output directory for offline review packets.');
mkdirSync(output, { recursive: false });
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: web, encoding: 'utf8' }).trim();
const summary = [];
for (const locale of BATCH_2_DRAFT_LOCALES) {
  const canonical = 'localization-drafts/batch-2-entry/' + locale + '.json';
  const independent = 'localization-drafts/batch-2-claude/' + locale + '.json';
  const digest = createHash('sha256');
  for (const path of [...sourcePaths, canonical, independent, 'src/i18n/draft-messages.ts']) {
    const bytes = read(path);
    digest.update(path + '\0' + bytes.length + '\0').update(bytes);
  }
  const revision = 'sha256:' + digest.digest('hex');
  const rendered = new Map(leaves(composeDraftMessages(english, json(canonical), json(independent))));
  const rows = leaves(english).map(([key, source]) => {
    if (!rendered.has(key)) throw Error('Missing composed key: ' + key);
    const translation = rendered.get(key);
    const category = isProtectedDraftCopy(key) ? 'governing-fallback' : source === translation ? 'unchanged-review-required' : 'translated-review-required';
    return { key, source, rendered: translation, equalsEnglish: source === translation, category };
  });
  if (rows.length !== rendered.size) throw Error('Unexpected composed keys: ' + locale);
  const info = { locale, language: LOCALE_REGISTRY[locale].englishName, direction: LOCALE_REGISTRY[locale].direction,
    commit, revision, catalogueKeys: rows.length, equalToEnglish: rows.filter(row => row.equalsEnglish).length,
    governingFallbacks: rows.filter(row => row.category === 'governing-fallback').length,
    unchangedReviewRequired: rows.filter(row => row.category === 'unchanged-review-required').length,
    active: LOCALE_REGISTRY[locale].available, recordedReviewRevision: getReviewedLocaleRevision(locale),
    linguisticReview: 'not established by this packet', scope: 'catalogued rendered interface only; includes unchanged English copy; excludes hard-coded prose, legal documents and original content' };
  if (info.active && info.recordedReviewRevision !== revision) throw Error('Active locale revision mismatch: ' + locale);
  writeFileSync(resolve(output, locale + '.json'), JSON.stringify({ ...info, reviewer: null, reviewDate: null, reviewDecision: null, reviewEvidence: null, rows }, null, 2) + '\n', { flag: 'wx' });
  summary.push(info);
  console.log('I18N_REVIEW ' + locale + ' ' + revision + ' keys=' + info.catalogueKeys + ' equalEnglish=' + info.equalToEnglish + ' governing=' + info.governingFallbacks + ' unchangedReview=' + info.unchangedReviewRequired);
}
writeFileSync(resolve(output, 'manifest.json'), JSON.stringify({ commit, scope: 'offline review candidates; no activation or certification', locales: summary }, null, 2) + '\n', { flag: 'wx' });
