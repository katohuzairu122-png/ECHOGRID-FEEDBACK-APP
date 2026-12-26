import { describe, expect, it } from 'vitest';
import { accountHubItems } from './account-hub-items';

describe('account list', () => {
  it('lists existing destinations only and hides account management when it is switched off', () => {
    const off = accountHubItems(false).map((i) => i.key);
    expect(off).toEqual(['personal', 'contact', 'linked', 'security', 'devices', 'privacy', 'notifications', 'appearance', 'language', 'terms', 'help']);
    expect(accountHubItems(true).map((i) => i.key)).toEqual([...off, 'manage']);
  });
});
