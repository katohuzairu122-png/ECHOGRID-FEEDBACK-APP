import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * GOV-ENG-02: offline source inventory. No network, DB, provider or runtime
 * authorization. A present path does not establish deployed service health.
 */
import { technicalCatalog } from './technical-catalog';

export const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');

export function inspectTechnicalRegistry(root = repositoryRoot, pathExists: (path: string) => boolean = existsSync) {
  const services = technicalCatalog.map((entry) => {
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
