import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateReview } from './i18n-review-intake.mjs';

const revision = 'sha256:' + 'a'.repeat(64);
const fixture = () => ({
  packet: { locale: 'lg', revision, catalogueKeys: 3, rows: [
    { key: 'a', category: 'translated-review-required' },
    { key: 'b', category: 'unchanged-review-required' },
    { key: 'c', category: 'governing-fallback' },
  ] },
  review: { locale: 'lg', revision, reviewer: 'Synthetic reviewer', qualifications: 'Synthetic qualification', evidence: 'Synthetic test record', reviewDate: '2026-12-15', rows: [
    { key: 'a', decision: 'accept' },
    { key: 'b', decision: 'accept' },
    { key: 'c', decision: 'accept-governing-fallback' },
  ] },
});
test('complete intake never certifies authenticity or activates a locale', () => {
  const { packet, review } = fixture();
  const result = validateReview(packet, review);
  assert.equal(result.reviewedRows, 3);
  assert.equal(result.eligibleForHumanAuthorizationReview, true);
  assert.equal(result.authenticityVerified, false);
  assert.equal(result.activationAuthorized, false);
});
for (const [label, mutate] of [
  ['stale revision', (p,r) => { r.revision = 'sha256:' + 'b'.repeat(64); }],
  ['wrong locale', (p,r) => { r.locale = 'sw'; }],
  ['blank reviewer', (p,r) => { r.reviewer = ' '; }],
  ['missing qualifications', (p,r) => { delete r.qualifications; }],
  ['missing evidence', (p,r) => { delete r.evidence; }],
  ['impossible date', (p,r) => { r.reviewDate = '2026-02-30'; }],
  ['missing row', (p,r) => { r.rows.pop(); }],
  ['duplicate row', (p,r) => { r.rows[1] = r.rows[0]; }],
  ['unknown row', (p,r) => { r.rows[0].key = 'unknown'; }],
  ['ordinary acceptance of governing fallback', (p,r) => { r.rows[2].decision = 'accept'; }],
  ['fallback treatment of unchanged review copy', (p,r) => { r.rows[1].decision = 'accept-governing-fallback'; }],
  ['correction without note', (p,r) => { r.rows[0].decision = 'changes-required'; }],
  ['duplicate candidate key', (p,r) => { p.rows[1] = p.rows[0]; }],
  ['invalid candidate count', (p,r) => { p.catalogueKeys = 2; }],
]) test('rejects ' + label, () => {
  const { packet, review } = fixture();
  mutate(packet, review);
  assert.throws(() => validateReview(packet, review));
});
test('correction with evidence blocks authorization readiness', () => {
  const { packet, review } = fixture();
  review.rows[1] = { key: 'b', decision: 'changes-required', note: 'Translate this label' };
  const result = validateReview(packet, review);
  assert.equal(result.corrections, 1);
  assert.equal(result.eligibleForHumanAuthorizationReview, false);
});
