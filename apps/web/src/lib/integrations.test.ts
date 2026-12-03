import { describe, expect, it } from 'vitest';
import { availableActions } from './integrations';

describe('CCP-FINAL-05 available integration controls', () => {
  it('offers sandbox and activation request only from not_connected, never activation to a money provider', () => {
    expect(availableActions({ state: 'not_connected', sandboxCapable: true, movesMoney: false })).toEqual(['connect_sandbox', 'request_activation']);
    expect(availableActions({ state: 'not_connected', sandboxCapable: false, movesMoney: false })).toEqual(['request_activation']);
    expect(availableActions({ state: 'not_connected', sandboxCapable: false, movesMoney: true })).toEqual([]);
  });
  it('offers test and revocation once connected', () => {
    expect(availableActions({ state: 'sandbox', sandboxCapable: true, movesMoney: false })).toEqual(['test', 'disconnect']);
    expect(availableActions({ state: 'pending_owner_activation', sandboxCapable: true, movesMoney: false })).toEqual(['test', 'disable', 'disconnect']);
    expect(availableActions({ state: 'active', sandboxCapable: true, movesMoney: false })).toEqual(['test', 'disable', 'disconnect']);
    expect(availableActions({ state: 'disabled', sandboxCapable: true, movesMoney: false })).toEqual(['request_activation', 'test', 'disconnect']);
  });
});
