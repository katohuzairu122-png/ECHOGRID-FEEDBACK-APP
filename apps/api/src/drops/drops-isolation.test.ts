import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

/**
 * HFR-11-R04: Drops is discovery and distribution, never an independent reservation, payment or rewards system. The synthetic TDP-02 harness (admin-only,
 * payment-free) stays isolated: no customer, loyalty, TCSA, checkout or payment code may import it, so a customer-facing Drop can only point at the originating
 * campaign (TCSA discovery) and its own claim and ticket mechanism.
 */
const importersOfDrops = (): string[] =>
  execFileSync('git', ['grep', '-lE', "from '(\\.\\./)+drops/|from '\\./drop-sponsorship|from '\\./drops-(gate|flag)'", '--', '.'], { cwd: __dirname + '/..', encoding: 'utf8' })
    .split('\n').filter((f) => f && !f.endsWith('.test.ts')).sort();

describe('Drops stays isolated from customer, loyalty, campaign and payment code', () => {
  it('only the Drops module itself and the platform admin routes use it', () => {
    // Known, admin-only, pre-existing links: the legacy shuffle prize-drop allocation (contained and disabled) and the governance hold on sponsorships.
    const known = ['governance/governance.service.ts', 'shuffle/shuffle-drop-allocation.service.ts'];
    const importers = importersOfDrops().filter((f) => !f.startsWith('drops/') && !known.includes(f));
    expect(importers.filter((f) => !f.startsWith('platform/'))).toEqual([]);
  });

  it('the Drops harness is never imported by customer, TCSA, loyalty or billing modules', () => {
    for (const f of importersOfDrops()) expect(f).not.toMatch(/^(customer|campaigns|loyalty|billing|payments|b2b|community|kiosk|tentaship-badges|surveys)/);
  });
});
