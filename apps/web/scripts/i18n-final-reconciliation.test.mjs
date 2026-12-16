import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATCH_2_DRAFT_LOCALES, INTENDED_UI_LOCALES } from '../../../packages/shared-types/src/locale-registry.ts';
import { reconcile } from './i18n-final-reconciliation.mjs';
const fixture = () => {
  const commit = 'a'.repeat(40), revision = 'sha256:'+'b'.repeat(64);
  return {
    inventory: { commit, summary: { scannedFiles: 1, total: 1, missingLocalization: 1, filesWithMissing: 1 }, findings: [{ class: 'missing-localization', file: 'fixture.tsx' }] },
    manifest: { commit, locales: BATCH_2_DRAFT_LOCALES.map(locale => ({ locale, commit, revision, recordedReviewRevision: revision, active: true, catalogueKeys: 5, governingFallbacks: 1, unchangedReviewRequired: 1 })) },
    candidate: { commit, activeLocales: [...INTENDED_UI_LOCALES], records: Object.fromEntries(BATCH_2_DRAFT_LOCALES.map(locale => [locale,{revision,unreviewed:true}])) },
  };
};
test('consistent evidence reports residual source, unchanged rows and waiver blockers independently', () => {
  const f = fixture(), result = reconcile(f.inventory,f.manifest,f.candidate);
  assert.equal(result.technicalEvidenceConsistent,true);
  assert.equal(result.technicalReconciliationComplete,false);
  assert.equal(result.residualSourceFindings,1);
  assert.equal(result.unchangedOrdinaryCatalogueRows,12);
  assert.equal(result.unreviewedPriorityLocales.length,12);
  assert.equal(result.releaseClosureAuthorized,false);
});
for (const [name, mutate, expected] of [
  ['stale inventory', f => { f.inventory.commit = 'c'.repeat(40); }, /exact checkout/],
  ['stale manifest', f => { f.manifest.commit = 'c'.repeat(40); }, /exact checkout/],
  ['missing active locale', f => { f.candidate.activeLocales.pop(); }, /inventory mismatch/],
  ['duplicate locale', f => { f.manifest.locales[0] = f.manifest.locales[1]; }, /duplicate/],
  ['stale revision', f => { f.manifest.locales[0].recordedReviewRevision = 'stale'; }, /catalogue record/],
  ['incorrect residual count', f => { f.inventory.summary.missingLocalization = 0; }, /Inconsistent/],
  ['invalid counts', f => { f.manifest.locales[0].unchangedReviewRequired = 99; }, /catalogue counts/],
]) test('rejects '+name, () => {
  const f = fixture(); mutate(f);
  assert.throws(() => reconcile(f.inventory,f.manifest,f.candidate),expected);
});
test('clean synthetic technical reconciliation does not certify live acceptance or closure', () => {
  const f = fixture();
  f.inventory.findings = [];
  Object.assign(f.inventory.summary,{total:0,missingLocalization:0,filesWithMissing:0});
  f.manifest.locales.forEach(row => { row.unchangedReviewRequired = 0; });
  Object.values(f.candidate.records).forEach(row => { row.unreviewed = false; });
  const result = reconcile(f.inventory,f.manifest,f.candidate);
  assert.equal(result.technicalReconciliationComplete,true);
  assert.equal(result.liveOperationalAcceptanceVerified,false);
  assert.equal(result.releaseClosureAuthorized,false);
});
