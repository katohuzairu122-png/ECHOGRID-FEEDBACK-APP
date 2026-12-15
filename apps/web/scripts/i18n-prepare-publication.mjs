// Produces a proposed registry entry, never edits the registry or deploys.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateReview } from './i18n-review-intake.mjs';
import { BATCH_2_DRAFT_LOCALES, isLocaleReleaseApproved } from '../../../packages/shared-types/src/locale-registry.ts';

const assert = (condition, message) => { if (!condition) throw new Error(message); };
const present = value => typeof value === 'string' && value.trim().length > 0;
const commitPattern = /^[a-f0-9]{40}$/;

export function preparePublication(packet, review, authorization) {
  const intake = validateReview(packet, review);
  assert(intake.eligibleForHumanAuthorizationReview, 'Unresolved linguistic corrections');
  assert(authorization && authorization.locale === packet.locale && authorization.revision === packet.revision, 'Authorization locale or revision mismatch');
  assert(typeof packet.commit === 'string' && commitPattern.test(packet.commit), 'Invalid candidate commit');
  const { technical, linguistic, owner } = authorization;
  assert(technical?.revision === packet.revision && technical.commit === packet.commit && technical.decision === 'passed' && present(technical.evidence), 'Exact-commit technical evidence required');
  assert(linguistic?.revision === packet.revision && linguistic.reviewer === review.reviewer && linguistic.reviewEvidence === review.evidence && present(linguistic.verificationEvidence) && linguistic.decision === 'verified', 'Human verification record must bind the completed linguistic review');
  assert(owner?.revision === packet.revision && owner.decision === 'activate' && owner.active === true && present(owner.authorization), 'Explicit owner activation record required');
  const entry = {
    revision: packet.revision,
    technical: { revision: packet.revision, evidence: technical.evidence },
    linguistic: { revision: packet.revision, reviewer: review.reviewer, evidence: review.evidence + '; verification: ' + linguistic.verificationEvidence },
    owner: { revision: packet.revision, authorization: owner.authorization, active: true },
  };
  assert(isLocaleReleaseApproved(entry), 'Proposed entry fails existing release policy');
  return { locale: packet.locale, candidateCommit: packet.commit, proposalOnly: true, authenticityVerifiedByTool: false, registryWritten: false, deploymentPerformed: false, proposedRegistryEntries: { [packet.locale]: entry } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let temp;
  try {
    assert(process.argv.length === 5, 'Usage: node --experimental-strip-types i18n-prepare-publication.mjs <locale> <review.json> <authorization.json>');
    const [locale, reviewPath, authPath] = process.argv.slice(2);
    assert(BATCH_2_DRAFT_LOCALES.includes(locale), 'Not a priority locale');
    const review = JSON.parse(readFileSync(reviewPath, 'utf8'));
    const authorization = JSON.parse(readFileSync(authPath, 'utf8'));
    const web = fileURLToPath(new URL('../', import.meta.url));
    assert(execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: web, encoding: 'utf8' }).trim() === '', 'Tracked checkout must be clean');
    temp = mkdtempSync(join(tmpdir(), 'i18n-publication-'));
    const output = join(temp, 'packets');
    // Recompose from current tracked source; never trust a caller-supplied packet.
    execFileSync(process.execPath, ['--experimental-strip-types', fileURLToPath(new URL('./i18n-activation-review.mjs', import.meta.url)), output], { cwd: web, stdio: ['ignore', 'ignore', 'inherit'] });
    const packet = JSON.parse(readFileSync(join(output, locale + '.json'), 'utf8'));
    const result = preparePublication(packet, review, authorization);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } catch (error) {
    console.error('Publication proposal rejected: ' + error.message);
    process.exitCode = 1;
  } finally {
    if (temp) rmSync(temp, { recursive: true, force: true });
  }
}
