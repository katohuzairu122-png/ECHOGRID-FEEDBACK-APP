import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preparePublication } from './i18n-prepare-publication.mjs';
import { isLocaleReleaseApproved, SUPPORTED_LOCALES, EXISTING_UI_LOCALES, resolveExistingContentLocale } from '../../../packages/shared-types/src/locale-registry.ts';

const revision = 'sha256:' + 'a'.repeat(64);
const commit = 'b'.repeat(40);
const fixture = () => ({
  packet: { locale: 'lg', revision, commit, catalogueKeys: 2, rows: [
    { key: 'label', category: 'translated-review-required' },
    { key: 'legal', category: 'governing-fallback' },
  ] },
  review: { locale: 'lg', revision, reviewer: 'Synthetic reviewer', qualifications: 'Synthetic qualification', evidence: 'Synthetic review', reviewDate: '2026-12-15', rows: [
    { key: 'label', decision: 'accept' },
    { key: 'legal', decision: 'accept-governing-fallback' },
  ] },
  authorization: {
    locale: 'lg', revision,
    technical: { revision, commit, decision: 'passed', evidence: 'Synthetic CI evidence' },
    linguistic: { revision, reviewer: 'Synthetic reviewer', reviewEvidence: 'Synthetic review', verificationEvidence: 'Synthetic verification', decision: 'verified' },
    owner: { revision, decision: 'activate', active: true, authorization: 'Synthetic owner record' },
  },
});
test('valid synthetic evidence produces only a compatible proposal, with no registry mutation', () => {
  const { packet, review, authorization } = fixture();
  const before = [...SUPPORTED_LOCALES];
  const result = preparePublication(packet, review, authorization);
  assert.equal(result.proposalOnly, true);
  assert.equal(result.registryWritten, false);
  assert.equal(result.deploymentPerformed, false);
  assert.equal(result.authenticityVerifiedByTool, false);
  assert.deepEqual(Object.keys(result.proposedRegistryEntries), ['lg']);
  assert.equal(isLocaleReleaseApproved(result.proposedRegistryEntries.lg), true);
  assert.deepEqual(SUPPORTED_LOCALES, before);
  assert.ok(EXISTING_UI_LOCALES.every(locale => SUPPORTED_LOCALES.includes(locale)));
  assert.equal(resolveExistingContentLocale('lg'), 'en');
});
for (const [label, mutate] of [
  ['unresolved correction', f => { f.review.rows[0].decision = 'changes-required'; f.review.rows[0].note = 'Needs correction'; }],
  ['stale review revision', f => { f.review.revision = 'sha256:' + 'c'.repeat(64); }],
  ['wrong authorization locale', f => { f.authorization.locale = 'sw'; }],
  ['stale authorization revision', f => { f.authorization.revision = 'sha256:' + 'c'.repeat(64); }],
  ['wrong technical commit', f => { f.authorization.technical.commit = 'c'.repeat(40); }],
  ['failed technical decision', f => { f.authorization.technical.decision = 'failed'; }],
  ['missing technical evidence', f => { f.authorization.technical.evidence = ''; }],
  ['wrong reviewer', f => { f.authorization.linguistic.reviewer = 'Other reviewer'; }],
  ['wrong review evidence', f => { f.authorization.linguistic.reviewEvidence = 'Other review'; }],
  ['missing verification evidence', f => { f.authorization.linguistic.verificationEvidence = ''; }],
  ['missing linguistic verification', f => { delete f.authorization.linguistic; }],
  ['absent owner record', f => { delete f.authorization.owner; }],
  ['inactive owner decision', f => { f.authorization.owner.active = false; }],
  ['stale owner revision', f => { f.authorization.owner.revision = 'sha256:' + 'c'.repeat(64); }],
  ['missing owner evidence', f => { f.authorization.owner.authorization = ' '; }],
]) test('rejects ' + label, () => {
  const f = fixture();
  mutate(f);
  assert.throws(() => preparePublication(f.packet, f.review, f.authorization));
});
