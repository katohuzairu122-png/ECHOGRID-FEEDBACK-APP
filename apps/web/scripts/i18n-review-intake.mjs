// Offline structural intake only. Authenticity and release authorization remain human decisions.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const categories = new Set(['governing-fallback', 'unchanged-review-required', 'translated-review-required']);
const locales = new Set(['hi', 'ur', 'fil', 'bn', 'sw', 'lg', 'tr', 'de', 'pt', 'ru', 'id', 'zh-Hans']);
const present = value => typeof value === 'string' && value.trim().length > 0;
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const validDate = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export function validateReview(packet, review) {
  assert(packet && locales.has(packet.locale), 'Invalid candidate locale');
  assert(typeof packet.revision === 'string' && /^sha256:[a-f0-9]{64}$/.test(packet.revision), 'Invalid candidate revision');
  assert(Array.isArray(packet.rows) && packet.rows.length > 0 && packet.catalogueKeys === packet.rows.length, 'Invalid candidate inventory');
  assert(review && review.locale === packet.locale && review.revision === packet.revision, 'Review locale or revision mismatch');
  assert(present(review.reviewer) && present(review.qualifications) && present(review.evidence), 'Named reviewer, qualifications and evidence required');
  assert(validDate(review.reviewDate), 'Valid review date required');
  assert(Array.isArray(review.rows) && review.rows.length === packet.rows.length, 'Complete row-by-row review required');
  const expected = new Map();
  for (const row of packet.rows) {
    assert(row && present(row.key) && categories.has(row.category) && !expected.has(row.key), 'Invalid or duplicate candidate key');
    expected.set(row.key, row.category);
  }
  const seen = new Set();
  let corrections = 0;
  for (const row of review.rows) {
    assert(row && expected.has(row.key) && !seen.has(row.key), 'Unknown or duplicate reviewed key');
    seen.add(row.key);
    const category = expected.get(row.key);
    if (row.decision === 'changes-required') {
      assert(present(row.note), 'Correction requires a note: ' + row.key);
      corrections++;
    } else {
      assert(row.decision === (category === 'governing-fallback' ? 'accept-governing-fallback' : 'accept'), 'Invalid decision for ' + row.key);
    }
  }
  assert(seen.size === expected.size, 'Incomplete reviewed inventory');
  return { locale: packet.locale, revision: packet.revision, reviewedRows: seen.size, corrections, structurallyComplete: true, eligibleForHumanAuthorizationReview: corrections === 0, authenticityVerified: false, activationAuthorized: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    assert(process.argv.length === 4, 'Usage: node i18n-review-intake.mjs <fresh-candidate-packet.json> <review-record.json>');
    const [packet, review] = process.argv.slice(2).map(file => JSON.parse(readFileSync(file, 'utf8')));
    const result = validateReview(packet, review);
    console.log(JSON.stringify(result, null, 2));
    if (!result.eligibleForHumanAuthorizationReview) process.exitCode = 1;
  } catch (error) {
    console.error('Review intake rejected: ' + error.message);
    process.exitCode = 1;
  }
}
