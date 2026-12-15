// Structural closure audit only; does not authenticate external evidence or deploy.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { INTENDED_UI_LOCALES, SUPPORTED_LOCALES, BATCH_2_DRAFT_LOCALES, getReviewedLocaleRevision } from '../../../packages/shared-types/src/locale-registry.ts';

const requiredRoles = ['customer', 'business-owner', 'manager', 'cashier', 'platform-admin'];
const requiredChecks = ['preference-persistence', 'protected-content-fallback', 'mobile-rtl', 'day-night', 'pwa', 'cashier-isolation', 'no-preview-leakage'];
const workers = ['api', 'web', 'cashier'];
const origins = { staging: 'https://echo-grid-feedback-web-staging.katohuzairu122.workers.dev', production: 'https://echo-grid.uk' };
const present = value => typeof value === 'string' && value.trim().length > 0;
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const sameSet = (actual, expected) => Array.isArray(actual) && actual.length === expected.length && new Set(actual).size === actual.length && expected.every(value => actual.includes(value));

export function auditClosure(record, candidate) {
  const blockers = [];
  const require = (condition, message) => { if (!condition) blockers.push(message); };
  const release = record ?? {};
  const commit = candidate?.commit;
  require(sha(commit) && release.commit === commit, 'Exact candidate commit mismatch');
  require(sameSet(candidate?.activeLocales, INTENDED_UI_LOCALES), 'Registry does not enable all 16 intended locales');
  require(sameSet(release.activeLocales, INTENDED_UI_LOCALES), 'Recorded locale inventory is incomplete');
  for (const locale of BATCH_2_DRAFT_LOCALES) {
    const revision = candidate?.revisions?.[locale];
    require(typeof revision === 'string' && /^sha256:[a-f0-9]{64}$/.test(revision) && release.revisions?.[locale] === revision, 'Missing or mismatched approved revision: ' + locale);
  }
  const evidence = (entry) => entry?.commit === commit && entry?.decision === 'passed' && present(entry?.evidence);
  require(evidence(release.ci), 'Exact-head hosted CI evidence required');
  require(release.authorization?.commit === commit && release.authorization?.decision === 'authorize-release' && present(release.authorization?.evidence), 'Explicit production release authorization required');
  for (const environment of ['staging', 'production']) {
    const env = release[environment] ?? {};
    require(evidence(env.deployment), environment + ': deployment evidence required');
    for (const worker of workers) {
      const item = env.deployment?.workers?.[worker];
      require(item?.commit === commit && present(item?.version) && present(item?.evidence), environment + ': missing exact-commit deployment version for ' + worker);
    }
    const smoke = env.publicSmoke;
    require(evidence(smoke) && smoke?.report?.environment === environment && smoke?.report?.origin === origins[environment] && smoke?.report?.publicSmokePassed === true && sameSet(smoke?.report?.expectedActiveLocales, INTENDED_UI_LOCALES), environment + ': missing matching public smoke report');
    const expectedProbes = new Map(INTENDED_UI_LOCALES.flatMap(locale => ['/', '/login'].map(route => [route + ':' + locale, locale])));
    expectedProbes.set('/:invalid-locale', 'en');
    const rows = Array.isArray(smoke?.report?.results) ? smoke.report.results : [];
    require(rows.length === expectedProbes.size && new Set(rows.map(row => row?.route + ':' + row?.requested)).size === rows.length && rows.every(row => expectedProbes.has(row?.route + ':' + row?.requested) && expectedProbes.get(row?.route + ':' + row?.requested) === row?.expected && row?.passed === true), environment + ': incomplete or inconsistent public probe inventory');
    for (const role of requiredRoles) {
      for (const locale of INTENDED_UI_LOCALES) {
        const acceptance = env.roles?.[role]?.[locale];
        require(evidence(acceptance), environment + ': missing role/locale acceptance ' + role + '/' + locale);
      }
    }
    for (const check of requiredChecks) require(evidence(env.checks?.[check]), environment + ': missing operational evidence ' + check);
  }
  require(release.rollback?.commit === commit && release.rollback?.decision === 'passed' && sha(release.rollback?.previousCommit) && release.rollback.previousCommit !== commit && present(release.rollback?.evidence), 'Rollback rehearsal and previous release required');
  require(Array.isArray(release.defects) && release.defects.every(defect => defect?.status === 'closed' && present(defect?.id) && present(defect?.evidence)), 'Unresolved or undocumented defects');
  require(release.handover?.commit === commit && present(release.handover?.owner) && present(release.handover?.evidence), 'Accountable handover record required');
  return { commit, targetLocales: [...INTENDED_UI_LOCALES], activeLocales: candidate?.activeLocales ?? [], structuralEvidenceComplete: blockers.length === 0, blockers, evidenceAuthenticityVerified: false, releaseClosureAuthorized: false, deploymentPerformed: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw Error('Usage: node --experimental-strip-types i18n-release-closure.mjs <closure-record.json>');
    if (execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }).trim()) throw Error('Tracked checkout must be clean');
    const candidate = { commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), activeLocales: [...SUPPORTED_LOCALES], revisions: Object.fromEntries(BATCH_2_DRAFT_LOCALES.map(locale => [locale, getReviewedLocaleRevision(locale)])) };
    const result = auditClosure(JSON.parse(readFileSync(process.argv[2], 'utf8')), candidate);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    if (!result.structuralEvidenceComplete) process.exitCode = 1;
  } catch (error) {
    console.error('Release closure audit rejected: ' + error.message);
    process.exitCode = 1;
  }
}
