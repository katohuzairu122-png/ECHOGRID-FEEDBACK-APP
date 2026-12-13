import { describe, expect, it } from 'vitest';
import { inspectTechnicalRegistry } from './technical-registry';

describe('GOV-ENG-02 offline technical inventory', () => {
  it('has unique service identifiers and all declared source paths exist in the checkout', () => {
    const report = inspectTechnicalRegistry();
    expect(report.services.length).toBe(15);
    expect(new Set(report.services.map((service) => service.id)).size).toBe(report.services.length);
    expect(report.missingOrUnavailable).toBe(0);
  });

  it('does not infer live health, environment, ownership, recovery or authorization from source', () => {
    const report = inspectTechnicalRegistry('/synthetic', () => true);
    expect(report.authorizationGranted).toBe(false);
    for (const service of report.services) {
      expect(service.sourceEvidence).toBe('present');
      expect(service.deployedEnvironment).toBe('unknown');
      expect(service.operationalHealth).toBe('unknown');
      expect(service.providerAccountOwnership).toBe('unverified');
      expect(service.recoveryReadiness).toBe('unverified');
    }
  });

  it('reports missing evidence without granting authority', () => {
    const report = inspectTechnicalRegistry('/synthetic', () => false);
    expect(report.missingOrUnavailable).toBe(report.services.length);
    expect(report.services.every((service) => service.sourceEvidence === 'missing')).toBe(true);
    expect(report.authorizationGranted).toBe(false);
  });

  it('redacts filesystem errors and does not emit the checkout location', () => {
    const report = inspectTechnicalRegistry('/private-checkout', () => {
      throw new Error('synthetic-secret-credential');
    });
    expect(report.services.every((service) => service.sourceEvidence === 'unavailable')).toBe(true);
    const output = JSON.stringify(report);
    expect(output).not.toContain('synthetic-secret-credential');
    expect(output).not.toContain('/private-checkout');
  });

  it('returns independent reports rather than allowing consumers to modify the source registry', () => {
    const first = inspectTechnicalRegistry('/synthetic', () => true);
    first.services.pop();
    expect(inspectTechnicalRegistry('/synthetic', () => true).services.length).toBe(15);
  });
});
