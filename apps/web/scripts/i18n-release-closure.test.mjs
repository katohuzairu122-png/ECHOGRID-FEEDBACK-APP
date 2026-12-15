import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditClosure } from './i18n-release-closure.mjs';
import { INTENDED_UI_LOCALES, BATCH_2_DRAFT_LOCALES } from '../../../packages/shared-types/src/locale-registry.ts';

const commit = 'a'.repeat(40);
const fixture = () => {
  const revisions = Object.fromEntries(BATCH_2_DRAFT_LOCALES.map(locale => [locale, 'sha256:' + 'b'.repeat(64)]));
  const evidence = () => ({ commit, decision: 'passed', evidence: 'Synthetic test evidence only' });
  const env = (environment, origin) => ({
    deployment: { ...evidence(), workers: Object.fromEntries(['api','web','cashier'].map(worker => [worker, { commit, version: 'synthetic-version', evidence: 'Synthetic deployment' }])) },
    publicSmoke: { ...evidence(), report: { environment, origin, publicSmokePassed: true, expectedActiveLocales: [...INTENDED_UI_LOCALES], results: [...INTENDED_UI_LOCALES.flatMap(locale => ['/', '/login'].map(route => ({ route, requested: locale, expected: locale, passed: true }))), { route: '/', requested: 'invalid-locale', expected: 'en', passed: true }] } },
    roles: Object.fromEntries(['customer','business-owner','manager','cashier','platform-admin'].map(role => [role, Object.fromEntries(INTENDED_UI_LOCALES.map(locale => [locale, evidence()]))])),
    checks: Object.fromEntries(['preference-persistence','protected-content-fallback','mobile-rtl','day-night','pwa','cashier-isolation','no-preview-leakage'].map(check => [check, evidence()])),
  });
  return { candidate: { commit, activeLocales: [...INTENDED_UI_LOCALES], revisions: { ...revisions } }, record: {
    commit, activeLocales: [...INTENDED_UI_LOCALES], revisions: { ...revisions }, ci: evidence(),
    authorization: { commit, decision: 'authorize-release', evidence: 'Synthetic authorization' },
    staging: env('staging','https://echo-grid-feedback-web-staging.katohuzairu122.workers.dev'),
    production: env('production','https://echo-grid.uk'),
    rollback: { ...evidence(), previousCommit: 'c'.repeat(40) }, defects: [],
    handover: { commit, owner: 'Synthetic owner', evidence: 'Synthetic handover' },
  }};
};
test('complete synthetic inventory never certifies authenticity or authorizes closure', () => {
  const { record, candidate } = fixture();
  const result = auditClosure(record, candidate);
  assert.equal(result.structuralEvidenceComplete, true);
  assert.deepEqual(result.blockers, []);
  assert.equal(result.evidenceAuthenticityVerified, false);
  assert.equal(result.releaseClosureAuthorized, false);
  assert.equal(result.deploymentPerformed, false);
});
for (const [name, mutate, expected] of [
  ['inactive registry', f => { f.candidate.activeLocales = ['en','es','fr','ar']; }, /Registry does not enable/],
  ['stale release commit', f => { f.record.commit = 'd'.repeat(40); }, /Exact candidate/],
  ['missing reviewed revision', f => { delete f.record.revisions.lg; }, /revision: lg/],
  ['failed CI', f => { f.record.ci.decision = 'failed'; }, /hosted CI/],
  ['missing authorization', f => { delete f.record.authorization; }, /authorization/],
  ['missing worker version', f => { delete f.record.production.deployment.workers.cashier.version; }, /version for cashier/],
  ['wrong environment', f => { f.record.staging.publicSmoke.report.environment = 'production'; }, /matching public smoke/],
  ['missing probe', f => { f.record.staging.publicSmoke.report.results.pop(); }, /probe inventory/],
  ['incorrect fallback', f => { f.record.production.publicSmoke.report.results.at(-1).expected = 'ur'; }, /probe inventory/],
  ['missing authenticated role acceptance', f => { delete f.record.staging.roles.cashier.ur; }, /cashier\/ur/],
  ['stale operational evidence', f => { f.record.production.checks.pwa.commit = 'd'.repeat(40); }, /evidence pwa/],
  ['invalid rollback', f => { f.record.rollback.previousCommit = commit; }, /Rollback rehearsal/],
  ['open defect', f => { f.record.defects.push({ id: 'synthetic', status: 'open' }); }, /Unresolved/],
  ['missing handover', f => { delete f.record.handover; }, /handover/],
]) test('blocks ' + name, () => {
  const f = fixture();
  mutate(f);
  const result = auditClosure(f.record, f.candidate);
  assert.equal(result.structuralEvidenceComplete, false);
  assert.ok(result.blockers.some(blocker => expected.test(blocker)));
});
