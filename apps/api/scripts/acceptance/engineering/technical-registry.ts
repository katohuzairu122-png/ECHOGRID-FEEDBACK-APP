import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * GOV-ENG-02: offline source inventory. No network, DB, provider or runtime
 * authorization. A present path does not establish deployed service health.
 */
const entries = [
  { id: 'source-control', provider: 'GitHub', evidence: '.github/workflows', owner: 'engineering' },
  { id: 'api-runtime', provider: 'Cloudflare', evidence: 'apps/api/wrangler.toml', owner: 'engineering' },
  { id: 'web-runtime', provider: 'Cloudflare', evidence: 'apps/web/wrangler.toml', owner: 'engineering' },
  { id: 'customer-android', provider: 'Android application', evidence: 'apps/android-customer', owner: 'engineering' },
  { id: 'database', provider: 'Neon PostgreSQL', evidence: 'apps/api/src/db/client.ts', owner: 'engineering' },
  { id: 'migrations', provider: 'Drizzle', evidence: 'docs/MIGRATION-GOVERNANCE.md', owner: 'engineering' },
  { id: 'payments', provider: 'Stripe', evidence: 'apps/api/src/billing/stripe-client.ts', owner: 'commercial-and-engineering' },
  { id: 'payment-verifier', provider: 'Stripe verification', evidence: 'apps/private-stripe-verifier', owner: 'engineering' },
  { id: 'mail-receiver', provider: 'Mail component', evidence: 'apps/mail-receiver', owner: 'engineering' },
  { id: 'operational-alerts', provider: 'Ops alert integration', evidence: 'apps/api/src/lib/ops-alert.ts', owner: 'engineering' },
  { id: 'platform-governance', provider: 'Tentaship', evidence: 'apps/api/src/platform/governance.routes.ts', owner: 'administration' },
  { id: 'loyalty', provider: 'Tentaship', evidence: 'apps/api/src/loyalty', owner: 'business-and-engineering' },
  { id: 'customer-auth', provider: 'Tentaship', evidence: 'apps/api/src/customer-auth', owner: 'engineering' },
  { id: 'release-governance', provider: 'GitHub', evidence: 'docs/RELEASE-OWNERSHIP.md', owner: 'ownership' },
  { id: 'recovery-runbook', provider: 'Operations', evidence: 'docs/OPERATIONS.md', owner: 'ownership-and-engineering' },
] as const;

export const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');

export function inspectTechnicalRegistry(root = repositoryRoot, pathExists: (path: string) => boolean = existsSync) {
  const services = entries.map((entry) => {
    let sourceEvidence: 'present' | 'missing' | 'unavailable' = 'unavailable';
    try {
      sourceEvidence = pathExists(resolve(root, entry.evidence)) ? 'present' : 'missing';
    } catch {
      // Never echo paths from exceptions or raw provider/credential details.
    }
    return {
      ...entry,
      sourceEvidence,
      deployedEnvironment: 'unknown' as const,
      operationalHealth: 'unknown' as const,
      providerAccountOwnership: 'unverified' as const,
      recoveryReadiness: 'unverified' as const,
    };
  });
  return {
    schemaVersion: 'gov-eng.technical-registry.v1',
    evidenceScope: 'repository-paths-only',
    authorizationGranted: false,
    services,
    missingOrUnavailable: services.filter((service) => service.sourceEvidence !== 'present').length,
  } as const;
}

// This executable is private to the checked-out repository; not an API route.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = inspectTechnicalRegistry();
  console.log(JSON.stringify(report, null, 2));
  if (report.missingOrUnavailable > 0) process.exitCode = 1;
}
