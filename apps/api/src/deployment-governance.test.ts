import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * HETA-01-F1 B3: STATIC properties of the GitHub Actions workflows that govern production release. These tests read the
 * workflow files; they cannot prove GitHub's `production` environment has required reviewers (an owner-controlled
 * repository setting) and they never deploy anything. Live enforcement is PENDING OWNER ACTION (docs/PRODUCTION-RELEASE.md).
 */
const dir = resolve(__dirname, '../../../.github/workflows');
const files = readdirSync(dir).filter(f => f.endsWith('.yml'));
// Git can check out workflows as CRLF on Windows; audit the same YAML text on every host.
const read = (n: string) => readFileSync(resolve(dir, n), 'utf8').replace(/\r\n/g, '\n');
const strip = (t: string) => t.split('\n').filter(l => !l.trim().startsWith('#')).join('\n');
const code = (n: string) => strip(read(n));
/** Text of one top-level job (from `  name:` to the next job or end of file). */
const job = (n: string, name: string) => {
  const t = code(n);
  const m = new RegExp(`^  ${name}:\\n([\\s\\S]*?)(?=^  [a-z0-9-]+:\\n|(?![\\s\\S]))`, 'm').exec(t);
  if (!m) throw new Error(`job ${name} not found in ${n}`);
  return m[1]!;
};
const jobNames = (n: string) => [...code(n).split(/^jobs:\n/m)[1]!.matchAll(/^ {2}([a-z0-9-]+):\n/gm)].map(m => m[1]!);
const onBlock = (n: string) => /^on:\n((?:[ ].*\n|\n)*)/m.exec(code(n))![1]!;

const RELEASE = 'deploy-production.yml';
const WEB_ONLY = 'deploy-web-only.yml';
const CASHIER_PROD = 'deploy-cashier-production.yml';
const SECRETS_OPS = 'staging-customer-auth-secrets.yml'; // OD-25/OD-26: staging-only Worker secret names check/provision; never deploys
const DEPLOYERS = [RELEASE, 'deploy-staging.yml', WEB_ONLY, CASHIER_PROD];
const CLOUDFLARE_HOLDERS = [...DEPLOYERS, SECRETS_OPS];

describe('B3 production deployment governance (static workflow checks)', () => {
  it('1-2. pull-request and main-push CI contains no deploy step, no Cloudflare credential and no secret reference', () => {
    const ci = code('ci-cd.yml');
    expect(onBlock('ci-cd.yml')).toMatch(/push:\s*\n\s+branches: \[main\]/);
    expect(onBlock('ci-cd.yml')).toMatch(/pull_request:/);
    // TPR-09: three parallel verification jobs plus the aggregate `verify` (the required check "Typecheck & Test"); still no deploy job.
    expect(jobNames('ci-cd.yml')).toEqual(['static', 'integration', 'browser', 'verify']);
    for (const forbidden of [/wrangler-action/, /wrangler deploy/, /pnpm run deploy/, /opennextjs-cloudflare deploy/, /secrets\./, /CLOUDFLARE_API_TOKEN/, /CLOUDFLARE_ACCOUNT_ID/, /environment:/, /migrate-production/, /PRODUCTION_DATABASE_URL/]) expect(ci, String(forbidden)).not.toMatch(forbidden);
  });

  it('only the explicitly listed manual deploy workflows contain any deployment command', () => {
    for (const f of files.filter(x => !CLOUDFLARE_HOLDERS.includes(x))) {
      expect(code(f), f).not.toMatch(/wrangler-action|wrangler deploy|pnpm run deploy|opennextjs-cloudflare deploy|secrets\.CLOUDFLARE/);
    }
  });

  it('the staging secrets workflow is manual-only, main-only, staging-only, never deploys and never prints a value', () => {
    const f = SECRETS_OPS;
    expect(onBlock(f)).toMatch(/^ {2}workflow_dispatch:/m);
    expect(onBlock(f)).not.toMatch(/push:|pull_request|schedule:/);
    expect(code(f)).toMatch(/if: github\.ref == 'refs\/heads\/main'/);
    expect(code(f)).toMatch(/environment: staging/);
    expect(code(f)).not.toMatch(/environment: production|PRODUCTION|wrangler-action|wrangler deploy|opennextjs-cloudflare deploy|db:migrate|drizzle-kit/);
    expect(code(f)).not.toMatch(/--env production|--env prod\b/);
    expect(code(f)).toContain('::add-mask::');
    expect(code(f)).not.toMatch(/echo "?\$v|echo "?\$\{v|set -x/);
  });

  it('no workflow can be triggered by pull_request_target, workflow_run or repository_dispatch (no bypass path)', () => {
    for (const f of files) for (const t of ['pull_request_target', 'workflow_run', 'repository_dispatch']) expect(code(f), `${f} ${t}`).not.toContain(t);
  });

  it('every workflow declares least-privilege read-only repository permissions at the top level', () => {
    for (const f of files) {
      expect(code(f), f).toMatch(/^permissions:\n {2}contents: read\n/m);
      expect(code(f), f).not.toMatch(/contents: write|id-token: write|actions: write|pull-requests: write/);
    }
  });

  it('3-4. the release is manual, bound to an exact 40-hex SHA that equals this run and the CURRENT tip of main, from the main ref only', () => {
    expect(onBlock(RELEASE)).toMatch(/^ {2}workflow_dispatch:/m);
    expect(onBlock(RELEASE)).not.toMatch(/push:|pull_request|schedule:/);
    const a = job(RELEASE, 'authorize');
    expect(a).toContain('ref: main');
    expect(a).toContain('fetch-depth: 0');
    expect(a).toContain('^[0-9a-f]{40}$');
    expect(a).toContain('"$DISPATCH_REF" = "refs/heads/main"');
    expect(a).toContain('"$RUN_SHA" = "$EXPECTED_COMMIT"');
    expect(a).toContain('"$(git rev-parse HEAD)"');
    expect(a).toMatch(/TIP.*=.*EXPECTED_COMMIT/);
    expect(a).toContain('commit=$EXPECTED_COMMIT');
    expect(a).not.toContain('secrets.');
  });

  it('6. a missing or wrong confirmation phrase fails closed before anything else runs', () => {
    const a = job(RELEASE, 'authorize');
    expect(a).toContain('"$CONFIRMATION" = "DEPLOY_PRODUCTION_RELEASE"');
    expect(a).toMatch(/\|\| \{ echo [^}]*exit 1; \}/);
    expect(a).toContain('set -euo pipefail');
  });

  it('5. both production deploy jobs run in the protected `production` environment (the reviewer gate); the typed phrase is not the approval', () => {
    for (const j of ['deploy-api', 'deploy-web']) expect(job(RELEASE, j), j).toMatch(/^ {4}environment: production$/m);
    expect(read(RELEASE)).toMatch(/typed phrase is a guard against typos, NOT approval/);
    // the Cloudflare credentials are referenced only inside those protected jobs
    const credentialJobs = jobNames(RELEASE).filter(j => /secrets\.CLOUDFLARE/.test(job(RELEASE, j)));
    expect(credentialJobs.sort()).toEqual(['deploy-api', 'deploy-web']);
  });

  it('7-8. deployment requires the full CI gate in the same run; failed, cancelled or skipped validation can never count as success', () => {
    expect(job(RELEASE, 'verify')).toContain('uses: ./.github/workflows/ci-cd.yml');
    expect(code('ci-cd.yml')).toMatch(/^ {2}workflow_call:/m);
    expect(job(RELEASE, 'deploy-api')).toMatch(/needs: \[authorize, verify\]/);
    expect(job(RELEASE, 'deploy-api')).toMatch(/if: needs\.verify\.result == 'success'/);
    expect(job(RELEASE, 'deploy-web')).toMatch(/needs: \[authorize, verify, deploy-api\]/);
    expect(job(RELEASE, 'deploy-web')).toMatch(/if: needs\.deploy-api\.result == 'success'/);
    // Job-level conditions (4-space indent) may never use always()/!cancelled(); step-level `if: always()` is only for provenance upload.
    for (const j of jobNames(RELEASE)) {
      const b = job(RELEASE, j);
      expect(b, j).not.toMatch(/continue-on-error/);
      for (const l of b.split('\n').filter(x => /^ {4}if:/.test(x))) expect(l, `${j} ${l}`).not.toMatch(/always\(\)|!cancelled\(\)|failure\(\)/);
    }
  });

  it('9. API and web check out and re-verify the SAME authorized commit, never a branch name', () => {
    for (const j of ['deploy-api', 'deploy-web']) {
      const b = job(RELEASE, j);
      expect(b, j).toContain('ref: ${{ needs.authorize.outputs.commit }}');
      expect(b, j).toContain('test "$(git rev-parse HEAD)" = "$AUTHORIZED"');
      expect(b, j).not.toMatch(/ref: main/);
    }
    expect(job(RELEASE, 'deploy-api')).toContain('command: deploy\n');
    expect(job(RELEASE, 'deploy-api')).not.toContain('--env');
    expect(job(RELEASE, 'deploy-web')).toContain('pnpm run deploy');
  });

  it('API/web provenance is recorded per Worker with commit, outcome, run and actor', () => {
    for (const [j, w] of [['deploy-api', 'api'], ['deploy-web', 'web']] as const) {
      const b = job(RELEASE, j);
      expect(b).toContain(`provenance/${w}.json`);
      expect(b).toContain(`release-provenance-${w}`);
      for (const k of ['commit', 'outcome', 'runId', 'actor', 'recordedAt']) expect(b).toContain(`"${k}"`);
    }
  });

  it('14. post-deployment runtime checks exist only in the release workflow and only after a successful web deployment', () => {
    const ci = jobNames('ci-cd.yml');
    const post = ['block-2e-runtime', 'block-2f-release', 'block-2g-commercial', 'block-2h-launch-readiness'];
    for (const p of post) {
      expect(ci).not.toContain(p);
      expect(jobNames(RELEASE)).toContain(p);
    }
    expect(job(RELEASE, 'block-2e-runtime')).toMatch(/needs: \[authorize, deploy-web\]\n\s+if: needs\.deploy-web\.result == 'success'/);
    expect(job(RELEASE, 'block-2f-release')).toMatch(/needs: \[authorize, block-2e-runtime\]/);
    expect(job(RELEASE, 'block-2g-commercial')).toMatch(/needs: \[authorize, block-2f-release\]/);
    expect(job(RELEASE, 'block-2h-launch-readiness')).toMatch(/needs: \[authorize, block-2g-commercial\]/);
    expect(job(RELEASE, 'block-2h-launch-readiness')).toContain('BLOCK18_GIT_COMMIT: ${{ needs.authorize.outputs.commit }}');
    for (const p of post) expect(job(RELEASE, p), p).not.toContain('secrets.');
  });

  it('11. staging stays a separate manual path in its own environment with its own target', () => {
    const s = code('deploy-staging.yml');
    expect(onBlock('deploy-staging.yml')).toMatch(/^ {2}workflow_dispatch:/m);
    expect(onBlock('deploy-staging.yml')).not.toMatch(/push:|pull_request|schedule:/);
    expect(s).toMatch(/environment: staging/);
    expect(s).toContain('--env staging');
    expect(s).toContain('"DEPLOY_STAGING"');
    expect(code(RELEASE)).not.toContain('--env staging');
  });

  it('CASHIER-PWA-DEPLOY-01: the cashier Worker is a staging-only step of the staging workflow, from the same build, never in production', () => {
    const s = code('deploy-staging.yml');
    expect(s).toContain('opennextjs-cloudflare deploy --env cashier-staging');
    // Same artifact: the only build step precedes both deploys; the cashier step does not rebuild.
    expect(s.match(/opennextjs-cloudflare build/g)).toHaveLength(1);
    expect(s.indexOf('opennextjs-cloudflare build')).toBeLessThan(s.indexOf('--env cashier-staging'));
    for (const f of [RELEASE, WEB_ONLY]) expect(code(f), f).not.toMatch(/cashier/);
    const toml = readFileSync(resolve(dir, '../../apps/web/wrangler.toml'), 'utf8').replace(/\r\n/g, '\n');
    const cashier = toml.slice(toml.indexOf('[env.cashier-staging]'));
    expect(cashier).toContain('name = "echo-grid-feedback-cashier-staging"');
    expect(cashier).toContain('workers_dev = true');
    expect(cashier).toContain('routes = []'); // no custom domain: the production hostname is not bound here
    expect(toml.slice(0, toml.indexOf('[env.staging]'))).not.toMatch(/CASHIER_HOST/); // production config has no cashier host
    expect(toml).not.toMatch(/routes\s*=\s*\[[^\]]*cashier\.echo-grid\.uk/);
  });

  it('CASHIER-PWA-DEPLOY-01: the production cashier release is manual, gated, cashier-only and binds no domain', () => {
    const s = code(CASHIER_PROD);
    expect(onBlock(CASHIER_PROD)).toMatch(/^ {2}workflow_dispatch:/m);
    expect(onBlock(CASHIER_PROD)).not.toMatch(/push:|pull_request|schedule:/);
    expect(s).toContain('DEPLOY_PRODUCTION_CASHIER');
    expect(job(CASHIER_PROD, 'verify')).toContain('uses: ./.github/workflows/ci-cd.yml');
    const deploy = job(CASHIER_PROD, 'deploy-cashier');
    expect(deploy).toMatch(/^ {4}environment: production$/m); // the human approval gate
    expect(deploy).toMatch(/needs: \[authorize, verify\]/);
    expect(deploy).toMatch(/if: needs\.verify\.result == 'success'/);
    expect(deploy).toContain('opennextjs-cloudflare deploy --env cashier');
    // Cashier Worker only: no API/web deploy, no migration, no domain or DNS operation, no staging target.
    for (const forbidden of [/wrangler-action/, /--env staging/, /--env cashier-staging/, /migrate/i, /db:migrate/, /custom[-_ ]?domain/i, /dns/i, /PRODUCTION_DATABASE_URL/, /deploy --env production/]) expect(s, String(forbidden)).not.toMatch(forbidden);
    expect(s).toContain('git ls-remote origin refs/heads/main'); // stale-main rejection after approval
    expect(code(RELEASE)).not.toMatch(/cashier/);
    expect(code(WEB_ONLY)).not.toMatch(/cashier/);
  });

  it('CASHIER-PWA-DEPLOY-01: the production cashier Worker config cannot bind a domain, and production web has no cashier host', () => {
    const toml = readFileSync(resolve(dir, '../../apps/web/wrangler.toml'), 'utf8').replace(/\r\n/g, '\n');
    const section = toml.slice(toml.indexOf('[env.cashier]'));
    expect(section).toContain('name = "echo-grid-feedback-cashier"');
    expect(section).toContain('workers_dev = false');
    expect(section).toContain('routes = []'); // the domain is attached by the owner, never by a deploy
    expect(section).toContain('CASHIER_HOST = "cashier.echo-grid.uk"');
    // Sequencing rule: the production WEB Worker (top-level config) gets CASHIER_APP_URL only after the cashier Worker is verified.
    const productionWeb = toml.slice(0, toml.indexOf('[env.staging]'));
    expect(productionWeb).not.toMatch(/CASHIER_(HOST|APP_URL)/);
    expect(toml).not.toMatch(/^routes\s*=.*cashier\.echo-grid\.uk/m);
  });

  it('12. both certification workflows remain manual-only', () => {
    for (const f of ['heta-f1-certification.yml', 'split07-neon-certification.yml']) {
      expect(onBlock(f), f).toMatch(/^ {2}workflow_dispatch:/m);
      expect(onBlock(f), f).not.toMatch(/push:|pull_request|schedule:/);
    }
  });

  it('13. production migration stays a separate authorization and is never coupled to a release', () => {
    const m = code('migrate-production.yml');
    expect(onBlock('migrate-production.yml')).toMatch(/^ {2}workflow_dispatch:/m);
    expect(m).toMatch(/environment: production/);
    expect(m).toContain('"MIGRATE_PRODUCTION"');
    // ci-cd.yml migrates only its own EPHEMERAL service-container database; the release workflow never migrates anything.
    for (const f of ['ci-cd.yml', RELEASE]) expect(code(f), f).not.toMatch(/PRODUCTION_DATABASE_URL|migrate-production/);
    expect(code(RELEASE)).not.toMatch(/db:migrate|drizzle-kit/);
  });

  it('deploy-api re-checks, after approval and before any deploy step, that the authorized commit is still the tip of main; deploy-web does not', () => {
    const api = job(RELEASE, 'deploy-api');
    const check = api.indexOf('git fetch --no-tags origin main');
    expect(check).toBeGreaterThan(0);
    expect(check).toBeLessThan(api.indexOf('uses: cloudflare/wrangler-action@v3'));
    expect(api).toContain('"$(git rev-parse FETCH_HEAD)" = "$AUTHORIZED"');
    expect(job(RELEASE, 'deploy-web')).not.toContain('git fetch');
  });

  it('Cloudflare credentials are referenced only by the listed protected deploy workflows; staging and production use separate environments', () => {
    const holders = files.filter(f => /secrets\.CLOUDFLARE/.test(code(f))).sort();
    expect(holders).toEqual([...CLOUDFLARE_HOLDERS].sort());
    expect(code('deploy-staging.yml')).toMatch(/environment: staging/);
    expect(code('deploy-staging.yml')).not.toMatch(/environment: production/);
    for (const j of jobNames(RELEASE).filter(x => /secrets\./.test(job(RELEASE, x)))) expect(job(RELEASE, j)).toMatch(/^ {4}environment: production$/m);
  });

  it('release documentation never calls a dispatch a no-op or dry run, and classifies unverifiable gates honestly', () => {
    const doc = readFileSync(resolve(dir, '../../docs/PRODUCTION-RELEASE.md'), 'utf8');
    expect(doc).not.toMatch(/no-op release|dry-run dispatch|dry run dispatch/i);
    expect(doc).toMatch(/never a dry run or a no-op/);
    expect(doc).toMatch(/NOT VERIFIED — REQUIRES SEPARATE PRODUCTION RELEASE AUTHORIZATION/);
    expect(doc).toMatch(/does \*\*not\*\* stop a job from reading a repository-level secret/);
    expect(doc).toMatch(/UNRESOLVED until the first authorized release/);
    expect(doc).toMatch(/Effective production protection is \*\*UNVERIFIED\*\*/);
  });


  it('Web-only release preserves exact-main, same-run CI, protected environment and verified-artifact gates', () => {
    expect(onBlock(WEB_ONLY)).toMatch(/^ {2}workflow_dispatch:/m);
    expect(onBlock(WEB_ONLY)).not.toMatch(/push:|pull_request|schedule:/);
    expect(jobNames(WEB_ONLY)).toEqual(['authorize', 'verify', 'package', 'deploy-web']);
    const authorize = job(WEB_ONLY, 'authorize');
    expect(authorize).toContain('CURRENT_MAIN="$(git rev-parse HEAD)" node tools/web-only-release.mjs authorize');
    expect(authorize).toContain('node tools/web-only-release.mjs protection');
    expect(authorize).not.toContain('secrets.CLOUDFLARE');
    expect(job(WEB_ONLY, 'verify')).toContain('uses: ./.github/workflows/ci-cd.yml');
    const deploy = job(WEB_ONLY, 'deploy-web');
    expect(deploy).toContain('needs: [authorize, verify, package]');
    expect(deploy).toContain('environment: production');
    expect(deploy).toContain('sha256sum --check web-worker.sha256');
    expect(deploy).toContain('git ls-remote origin refs/heads/main');
    expect(deploy).toContain('wrangler deploy --name=echo-grid-feedback-web --env=""');
    expect(deploy).toContain("OPEN_NEXT_DEPLOY: 'true'");
    expect(deploy).toContain('node tools/web-only-release.mjs before');
    expect(deploy).toContain('node tools/web-only-release.mjs after');
    expect(deploy).not.toMatch(/db:migrate|filter @echo-grid-feedback\/api|deploy-api/);
    const credentialJobs = jobNames(WEB_ONLY).filter(name => /secrets\.CLOUDFLARE/.test(job(WEB_ONLY, name)));
    expect(credentialJobs).toEqual(['deploy-web']);
    for (const name of jobNames(WEB_ONLY)) {
      expect(job(WEB_ONLY, name)).not.toMatch(/continue-on-error/);
      for (const line of job(WEB_ONLY, name).split('\n').filter(value => /^ {4}if:/.test(value))) {
        expect(line).not.toMatch(/always\(\)|!cancelled\(\)|failure\(\)/);
      }
    }
  });

  it('release documentation exists and states live enforcement is an owner action', () => {
    const doc = readFileSync(resolve(dir, '../../docs/PRODUCTION-RELEASE.md'), 'utf8');
    expect(doc).toMatch(/PENDING OWNER ACTION/);
    expect(doc).toMatch(/not atomic/i);
    expect(doc).toMatch(/Required reviewers/i);
  });
});
