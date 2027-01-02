import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** ENV-LABEL-01: the label variable exists in the staging Workers only; the default (production) block must never carry it. */
describe('APP_ENVIRONMENT scope in wrangler.toml', () => {
  const toml = readFileSync(join(__dirname, '../../wrangler.toml'), 'utf8');
  const sections = toml.split(/^\[/m).map((part) => `[${part}`);
  const withVar = sections.filter((section) => /^\s*APP_ENVIRONMENT\s*=/m.test(section)).map((section) => section.split('\n')[0]);
  it('is declared in the staging and cashier-staging vars only', () => {
    expect(withVar.sort()).toEqual(['[env.cashier-staging.vars]', '[env.staging.vars]']);
  });
  it('is never set to anything but "staging"', () => {
    const values = [...toml.matchAll(/^\s*APP_ENVIRONMENT\s*=\s*"([^"]*)"/gm)].map((m) => m[1]);
    expect(values).toEqual(['staging', 'staging']);
  });
});
