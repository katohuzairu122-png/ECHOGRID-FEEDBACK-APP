// Exact-revision technical reconciliation, not linguistic or live release certification.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { BATCH_2_DRAFT_LOCALES, INTENDED_UI_LOCALES, SUPPORTED_LOCALES, getReviewedLocaleRevision, isOwnerActivatedUnreviewed } from '../../../packages/shared-types/src/locale-registry.ts';

const require = (condition, message) => { if (!condition) throw Error(message); };
const count = n => Number.isSafeInteger(n) && n >= 0;
const sameSet = (a,b) => Array.isArray(a) && a.length === b.length && new Set(a).size === a.length && b.every(x => a.includes(x));
export function reconcile(inventory, manifest, candidate) {
  require(/^[a-f0-9]{40}$/.test(candidate.commit) && inventory?.commit === candidate.commit && manifest?.commit === candidate.commit, 'Evidence must match the exact checkout commit');
  require(sameSet(candidate.activeLocales, INTENDED_UI_LOCALES), 'Intended interface locale inventory mismatch');
  require(Array.isArray(manifest.locales) && sameSet(manifest.locales.map(x => x.locale), BATCH_2_DRAFT_LOCALES), 'Incomplete or duplicate priority catalogue evidence');
  require(Array.isArray(inventory.findings) && inventory.summary?.total === inventory.findings.length && count(inventory.summary.scannedFiles) && inventory.summary.scannedFiles > 0, 'Invalid source inventory');
  const missing = inventory.findings.filter(x => x.class === 'missing-localization');
  require(missing.length === inventory.summary.missingLocalization && new Set(missing.map(x => x.file)).size === inventory.summary.filesWithMissing, 'Inconsistent residual inventory');
  const priority = manifest.locales.map(row => {
    const record = candidate.records[row.locale];
    require(row.commit === candidate.commit && row.active === true && /^sha256:[a-f0-9]{64}$/.test(row.revision) && row.revision === record?.revision && row.recordedReviewRevision === row.revision, 'Stale or missing catalogue record: ' + row.locale);
    require(count(row.catalogueKeys) && row.catalogueKeys > 0 && count(row.governingFallbacks) && count(row.unchangedReviewRequired) && row.governingFallbacks + row.unchangedReviewRequired <= row.catalogueKeys, 'Invalid catalogue counts: ' + row.locale);
    return { locale: row.locale, revision: row.revision, catalogueKeys: row.catalogueKeys, governingFallbacks: row.governingFallbacks, unchangedReviewRequired: row.unchangedReviewRequired, ownerActivatedUnreviewed: record.unreviewed };
  });
  const unchanged = priority.reduce((sum, row) => sum + row.unchangedReviewRequired, 0);
  const waivers = priority.filter(row => row.ownerActivatedUnreviewed).map(row => row.locale);
  const blockers = [];
  if (missing.length) blockers.push('Residual source findings require classification or localization');
  if (unchanged) blockers.push('Unchanged ordinary catalogue rows require review');
  if (waivers.length) blockers.push('Owner-waived priority locales are not qualified linguistic reviews');
  return {
    commit: candidate.commit, activeLocales: candidate.activeLocales, priority,
    residualSourceFindings: missing.length, affectedFiles: inventory.summary.filesWithMissing,
    unchangedOrdinaryCatalogueRows: unchanged, unreviewedPriorityLocales: waivers,
    technicalEvidenceConsistent: true, blockers,
    technicalReconciliationComplete: blockers.length === 0,
    sourceScanIsHeuristic: true, liveOperationalAcceptanceVerified: false,
    releaseClosureAuthorized: false,
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    require(process.argv.length === 4 || (process.argv.length === 5 && process.argv[4] === '--require-closed'), 'Usage: node --experimental-strip-types i18n-final-reconciliation.mjs <inventory.json> <manifest.json> [--require-closed]');
    const [inventory, manifest] = process.argv.slice(2,4).map(path => JSON.parse(readFileSync(path,'utf8')));
    const commit = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
    const records = Object.fromEntries(BATCH_2_DRAFT_LOCALES.map(locale => [locale, { revision: getReviewedLocaleRevision(locale), unreviewed: isOwnerActivatedUnreviewed(locale) }]));
    const report = reconcile(inventory, manifest, { commit, activeLocales: [...SUPPORTED_LOCALES], records });
    process.stdout.write(JSON.stringify(report,null,2)+'\n');
    if (process.argv[4] === '--require-closed' && !report.technicalReconciliationComplete) process.exitCode = 1;
  } catch (error) {
    console.error('Reconciliation rejected: '+error.message);
    process.exitCode = 1;
  }
}
