// Offline Batch 2 Part B scope tool. Not imported by the application.
// Builds source.en.json (exact current English) and scope-manifest.json for the in-scope keys.
//   node scope.mjs            regenerate the manifest and the English snapshot
//   node scope.mjs --check    fail if the committed snapshot differs from current English (drift)
import { readFileSync, writeFileSync } from 'node:fs';

const here = new URL('./', import.meta.url);
const messages = new URL('../../messages/en/', import.meta.url);
const entry = new URL('../batch-2-entry/source.en.json', import.meta.url);
export const NAMESPACES = ['common', 'dashboard', 'branches', 'landing', 'platform', 'legal'];

/** Visible-copy keys owned by the loyalty, feedback, analytics, notifications and Business Community workstreams (Dot). Left untouched. */
export const DOT_OWNED = [
  'dashboard.nav.loyalty', 'dashboard.nav.feedback', 'dashboard.nav.analytics', 'dashboard.nav.community', 'dashboard.nav.notifications',
  ...['analyzed', 'positive', 'loyaltyPreview', 'priority', 'period', 'classifiedOnly', 'noClassified', 'upToFive', 'priorityHint', 'trend', 'viewAnalytics',
    'viewData', 'forms', 'scanCustomer', 'recentFeedback', 'noFeedback', 'ratingOnly', 'review', 'noPriority', 'loyalty', 'loyaltyHint', 'noLoyalty', 'points',
    'visits', 'sentimentSummary'].map((k) => `dashboard.overview.${k}`),
  // GUIDED-UX-01D: unfinished-work panel on the Business Overview (governed locale release; entry shards own these keys).
  ...['title', 'empty', 'unavailable', 'workflows.survey', 'workflows.loyalty_programme', 'workflows.communication_campaign', 'draftCount', 'lastEdited', 'snooze', 'dismiss', 'actionError']
    .map((k) => `dashboard.overview.unfinished.${k}`),
];

/** Key prefixes deferred because an open PR replaces them. Empty now that PR #815 (new dashboard.surveys.* keys) has merged. */
export const DEFERRED_PREFIXES = [];

/** Batch assignment, in priority order: shared UI, business dashboard, branches, public site, platform admin. */
export const BATCH_RULES = [
  ['b1-shared-ui', /^(common\.|dashboard\.(nav|restricted|impersonationBanner|home|createBusiness)\.)/],
  ['b2-dashboard', /^dashboard\./],
  ['b3-branches', /^branches\./],
  ['b4-landing', /^landing\./],
  ['b5-platform', /^platform\./],
  ['b6-legal', /^legal\./],
];

function flatten(value, prefix, out) {
  if (typeof value === 'string') out[prefix] = value;
  else if (Array.isArray(value)) value.forEach((item, i) => flatten(item, `${prefix}.${i}`, out));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  else throw new Error(`Unsupported value at ${prefix}`);
  return out;
}
const read = (url) => JSON.parse(readFileSync(url, 'utf8'));

export function build() {
  const drafted = new Set(Object.keys(flatten(read(entry), '', {})));
  const all = {};
  for (const ns of NAMESPACES) flatten(read(new URL(`${ns}.json`, messages)), ns, all);
  const source = {};
  const manifest = [];
  const skipped = { alreadyDrafted: [], dotOwned: [], deferred: [] };
  for (const [key, text] of Object.entries(all)) {
    // Preserve explicit ownership even after the canonical shard fills these keys.
    if (DOT_OWNED.includes(key)) { skipped.dotOwned.push(key); continue; }
    if (drafted.has(key)) { skipped.alreadyDrafted.push(key); continue; }
    if (DEFERRED_PREFIXES.some((p) => key.startsWith(p))) { skipped.deferred.push(key); continue; }
    const batch = BATCH_RULES.find(([, re]) => re.test(key))[0];
    source[key] = text;
    manifest.push({ key, namespace: key.split('.')[0], batch });
  }
  manifest.sort((a, b) => BATCH_RULES.findIndex(([n]) => n === a.batch) - BATCH_RULES.findIndex(([n]) => n === b.batch) || (a.key < b.key ? -1 : 1));
  return { all, source, manifest, skipped };
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  const { all, source, manifest, skipped } = build();
  const counts = {};
  for (const m of manifest) counts[m.batch] = (counts[m.batch] ?? 0) + 1;
  const body = { generatedFrom: 'apps/web/messages/en/{common,dashboard,branches,landing,platform}.json', sourceKeysInNamespaces: Object.keys(all).length,
    alreadyDraftedInBatch2Entry: skipped.alreadyDrafted.length, dotOwnedExcluded: skipped.dotOwned, deferredSupersededByOpenPr: skipped.deferred, inScope: manifest.length, byBatch: counts, keys: manifest };
  if (process.argv.includes('--check')) {
    const committed = read(new URL('source.en.json', here));
    const drift = Object.keys(source).filter((k) => committed[k] !== source[k]).concat(Object.keys(committed).filter((k) => !(k in source)));
    if (drift.length) { console.error(`English source drift in ${drift.length} keys, e.g. ${drift.slice(0, 5).join(', ')}`); process.exit(1); }
    console.log(`Source snapshot matches current English (${manifest.length} keys).`);
  } else {
    writeFileSync(new URL('source.en.json', here), `${JSON.stringify(source, null, 2)}\n`);
    writeFileSync(new URL('scope-manifest.json', here), `${JSON.stringify(body, null, 2)}\n`);
    console.log(JSON.stringify({ inScope: manifest.length, byBatch: counts, alreadyDrafted: skipped.alreadyDrafted.length, dotOwned: skipped.dotOwned.length }));
  }
}
