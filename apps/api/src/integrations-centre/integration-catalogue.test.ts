import { describe, expect, it } from 'vitest';
import { INTEGRATION_CATALOGUE } from './integration-catalogue';
import { transition, type Connection } from './integration-registry';

describe('CONT-17 integration catalogue (fail closed)', () => {
  it('ids are unique and match the stored provider-id shape', () => {
    const ids = INTEGRATION_CATALOGUE.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9_]{1,39}$/);
  });
  it('every provider is paid (no provider pricing is approved) so none can be activated without an explicit platform-Owner flag', () => {
    for (const p of INTEGRATION_CATALOGUE) {
      expect(p.paid).toBe(true);
      const pending: Connection = { providerId: p.id, state: 'pending_owner_activation', credentialRef: 'some_credential_name' };
      expect(transition(INTEGRATION_CATALOGUE, pending, 'activate').ok).toBe(false);
    }
  });
  it('a money-moving provider cannot even request activation', () => {
    for (const p of INTEGRATION_CATALOGUE.filter((x) => x.movesMoney)) {
      const r = transition(INTEGRATION_CATALOGUE, { providerId: p.id, state: 'not_connected', credentialRef: null }, 'request_activation', { credentialRef: 'a_valid_reference' });
      expect(r).toMatchObject({ ok: false, refusal: 'money_provider_blocked' });
    }
  });
});
