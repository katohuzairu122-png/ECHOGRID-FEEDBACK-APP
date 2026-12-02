/**
 * CCP-14 — integrations centre registry (pure; no I/O, no network, no credentials).
 *
 * A catalogue of integration providers and a state machine for a business's connection to each. It holds NO secret, token or key: a
 * connection record carries only a reference name for a credential stored elsewhere. Nothing here calls a provider.
 *
 *  - every provider declares whether it is paid and whether it sends messages or moves money;
 *  - PAID providers can never be 'active' without an explicit Owner activation flag supplied by the caller (never defaulted);
 *  - money-moving providers are not activatable at all in this programme (no financial functionality);
 *  - sandbox connections may only use providers marked sandbox-capable and are never promoted in place (disconnect, then connect live);
 *  - unknown providers and illegal transitions fail closed.
 */
export type ConnectionState = 'not_connected' | 'sandbox' | 'pending_owner_activation' | 'active' | 'disabled';

export interface ProviderDefinition {
  readonly id: string;
  readonly label: string;
  readonly paid: boolean;
  readonly sendsMessages: boolean;
  readonly movesMoney: boolean;
  readonly sandboxCapable: boolean;
}

export type TransitionRefusal =
  | 'unknown_provider'
  | 'illegal_transition'
  | 'sandbox_not_supported'
  | 'money_provider_blocked'
  | 'owner_activation_required'
  | 'credential_reference_required'
  | 'credential_reference_looks_like_a_secret';

export interface Connection {
  readonly providerId: string;
  readonly state: ConnectionState;
  /** A NAME that points at a credential held in the secret store; never the credential itself. */
  readonly credentialRef: string | null;
}

export interface TransitionResult { readonly ok: boolean; readonly connection: Connection; readonly refusal?: TransitionRefusal }

export type TransitionAction = 'connect_sandbox' | 'request_activation' | 'activate' | 'disable' | 'disconnect';

const REF = /^[a-z][a-z0-9_.-]{2,63}$/;
/** Heuristic only: a reference name must look like a name, not like a key, token or URL with credentials. */
const SECRET_SHAPE = /(sk_|pk_|xox[a-z]-|ghp_|AKIA|eyJ[a-zA-Z0-9_-]{10,}|:\/\/[^/]*:[^/]*@|[A-Za-z0-9+/]{32,}={0,2})/;

export function validCredentialRef(ref: string): 'ok' | 'credential_reference_required' | 'credential_reference_looks_like_a_secret' {
  if (SECRET_SHAPE.test(ref)) return 'credential_reference_looks_like_a_secret';
  return REF.test(ref) ? 'ok' : 'credential_reference_required';
}

const refuse = (connection: Connection, refusal: TransitionRefusal): TransitionResult => ({ ok: false, connection, refusal });

export function transition(
  catalogue: readonly ProviderDefinition[],
  current: Connection,
  action: TransitionAction,
  opts: { credentialRef?: string; ownerActivation?: boolean } = {},
): TransitionResult {
  const provider = catalogue.find((p) => p.id === current.providerId);
  if (!provider) return refuse(current, 'unknown_provider');
  const next = (state: ConnectionState, credentialRef: string | null = current.credentialRef): TransitionResult => ({ ok: true, connection: { ...current, state, credentialRef } });

  switch (action) {
    case 'connect_sandbox':
      if (current.state !== 'not_connected') return refuse(current, 'illegal_transition');
      if (!provider.sandboxCapable) return refuse(current, 'sandbox_not_supported');
      return next('sandbox', null); // sandbox never carries a credential
    case 'request_activation': {
      if (current.state !== 'not_connected' && current.state !== 'disabled') return refuse(current, 'illegal_transition');
      if (provider.movesMoney) return refuse(current, 'money_provider_blocked');
      const ref = opts.credentialRef ?? '';
      const check = validCredentialRef(ref);
      if (check !== 'ok') return refuse(current, check);
      return next('pending_owner_activation', ref);
    }
    case 'activate':
      if (current.state !== 'pending_owner_activation') return refuse(current, 'illegal_transition');
      if (provider.movesMoney) return refuse(current, 'money_provider_blocked');
      if (provider.paid && opts.ownerActivation !== true) return refuse(current, 'owner_activation_required');
      return next('active');
    case 'disable':
      if (current.state !== 'active' && current.state !== 'pending_owner_activation') return refuse(current, 'illegal_transition');
      return next('disabled');
    case 'disconnect':
      if (current.state === 'not_connected') return refuse(current, 'illegal_transition');
      return next('not_connected', null);
  }
}
