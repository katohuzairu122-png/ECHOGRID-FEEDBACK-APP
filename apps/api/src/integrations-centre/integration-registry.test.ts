import { describe, expect, it } from 'vitest';
import { transition, validCredentialRef, type Connection, type ProviderDefinition } from './integration-registry';

const catalogue: ProviderDefinition[] = [
  { id: 'email_free', label: 'Email (free tier)', paid: false, sendsMessages: true, movesMoney: false, sandboxCapable: true },
  { id: 'sms_paid', label: 'SMS', paid: true, sendsMessages: true, movesMoney: false, sandboxCapable: true },
  { id: 'wallet_paid', label: 'Wallet', paid: true, sendsMessages: false, movesMoney: false, sandboxCapable: false },
  { id: 'payments', label: 'Payments', paid: true, sendsMessages: false, movesMoney: true, sandboxCapable: true },
];
const idle = (providerId: string): Connection => ({ providerId, state: 'not_connected', credentialRef: null });

describe('integration registry', () => {
  it('connects a sandbox-capable provider to sandbox with no credential', () => {
    const r = transition(catalogue, idle('sms_paid'), 'connect_sandbox');
    expect(r.ok && r.connection).toEqual({ providerId: 'sms_paid', state: 'sandbox', credentialRef: null });
  });
  it('refuses sandbox for a provider that does not support it, and unknown providers', () => {
    expect(transition(catalogue, idle('wallet_paid'), 'connect_sandbox').refusal).toBe('sandbox_not_supported');
    expect(transition(catalogue, idle('nope'), 'connect_sandbox').refusal).toBe('unknown_provider');
  });
  it('a paid provider cannot become active without an explicit owner activation', () => {
    const pending = transition(catalogue, idle('sms_paid'), 'request_activation', { credentialRef: 'sms.main.key' });
    expect(pending.ok && pending.connection.state).toBe('pending_owner_activation');
    const p = pending.connection;
    expect(transition(catalogue, p, 'activate').refusal).toBe('owner_activation_required');
    expect(transition(catalogue, p, 'activate', { ownerActivation: false }).refusal).toBe('owner_activation_required');
    expect(transition(catalogue, p, 'activate', { ownerActivation: true }).ok).toBe(true);
  });
  it('a free provider activates after the request step without the owner flag', () => {
    const p = transition(catalogue, idle('email_free'), 'request_activation', { credentialRef: 'email.main.key' }).connection;
    expect(transition(catalogue, p, 'activate').ok).toBe(true);
  });
  it('money-moving providers are never activatable', () => {
    expect(transition(catalogue, idle('payments'), 'request_activation', { credentialRef: 'pay.main.key' }).refusal).toBe('money_provider_blocked');
    const forced: Connection = { providerId: 'payments', state: 'pending_owner_activation', credentialRef: 'pay.main.key' };
    expect(transition(catalogue, forced, 'activate', { ownerActivation: true }).refusal).toBe('money_provider_blocked');
  });
  it('requires a credential reference that is a name, never a secret', () => {
    expect(transition(catalogue, idle('email_free'), 'request_activation').refusal).toBe('credential_reference_required');
    // Built at runtime on purpose: the repository secret scanner (block15) must not see secret-shaped literals in source.
    const j = (...parts: string[]) => parts.join('');
    const secretShaped = [
      j('sk', '_live_', 'abcdefghijklmnop'),
      j('gh', 'p_', 'abcdefghijklmnopqrstuvwxyz0123456789'),
      j('https://user', ':pass', '@host/x'),
      j('AK', 'IA', 'ABCDEFGHIJKLMNOP'),
      j('QWxhZGRpbjpvcGVuIHNlc2FtZQ', 'QWxhZGRpbjpvcGVuIHNlc2FtZQ', '=='),
    ];
    for (const bad of secretShaped) {
      expect(validCredentialRef(bad)).toBe('credential_reference_looks_like_a_secret');
    }
    expect(validCredentialRef('sms.main.key')).toBe('ok');
    expect(validCredentialRef('X')).toBe('credential_reference_required');
  });
  it('a sandbox connection is never promoted in place', () => {
    const sb = transition(catalogue, idle('sms_paid'), 'connect_sandbox').connection;
    expect(transition(catalogue, sb, 'request_activation', { credentialRef: 'sms.main.key' }).refusal).toBe('illegal_transition');
    expect(transition(catalogue, sb, 'activate', { ownerActivation: true }).refusal).toBe('illegal_transition');
    const gone = transition(catalogue, sb, 'disconnect');
    expect(gone.ok && gone.connection.state).toBe('not_connected');
  });
  it('disable and re-request, and disconnect clears the credential reference', () => {
    const active = transition(catalogue, transition(catalogue, idle('email_free'), 'request_activation', { credentialRef: 'email.main.key' }).connection, 'activate').connection;
    const off = transition(catalogue, active, 'disable').connection;
    expect(off.state).toBe('disabled');
    expect(transition(catalogue, off, 'request_activation', { credentialRef: 'email.main.key' }).ok).toBe(true);
    expect(transition(catalogue, active, 'disconnect').connection.credentialRef).toBeNull();
    expect(transition(catalogue, idle('email_free'), 'disable').refusal).toBe('illegal_transition');
  });
});
