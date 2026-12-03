/** CCP-FINAL-05: shapes of the integrations API. A credential REFERENCE NAME may be shown; a secret never appears in any of these. */
export type IntegrationState = 'not_connected' | 'sandbox' | 'pending_owner_activation' | 'active' | 'disabled';
export interface IntegrationHealthDto { status: 'unknown' | 'healthy' | 'degraded'; lastTestAt: string | null; lastTestOk: boolean | null; recentFailures: number; lastFailureAt: string | null }
export interface IntegrationDto {
  providerId: string; label: string; paid: boolean; sendsMessages: boolean; movesMoney: boolean; sandboxCapable: boolean;
  state: IntegrationState; credentialRef: string | null; health: IntegrationHealthDto;
}
export interface IntegrationEventDto { kind: 'state_change' | 'synthetic_test' | 'refused'; outcome: 'ok' | 'failed'; fromState: string | null; toState: string | null; detail: string; createdAt: string }

/** Which controls a row offers. Mirrors the server's rules so the screen never offers an action the API would refuse; the server remains the authority. */
export function availableActions(i: Pick<IntegrationDto, 'state' | 'sandboxCapable' | 'movesMoney'>): ('connect_sandbox' | 'request_activation' | 'test' | 'disable' | 'disconnect')[] {
  const out: ('connect_sandbox' | 'request_activation' | 'test' | 'disable' | 'disconnect')[] = [];
  if (i.state === 'not_connected') {
    if (i.sandboxCapable) out.push('connect_sandbox');
    if (!i.movesMoney) out.push('request_activation');
  }
  if (i.state === 'disabled' && !i.movesMoney) out.push('request_activation');
  if (i.state !== 'not_connected') out.push('test');
  if (i.state === 'active' || i.state === 'pending_owner_activation') out.push('disable');
  if (i.state !== 'not_connected') out.push('disconnect');
  return out;
}
