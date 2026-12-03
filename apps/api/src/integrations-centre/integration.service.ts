import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { integrationConnections } from '../db/schema/integration-connections';
import { AppError } from '../lib/errors';
import { transition, type Connection, type ConnectionState, type ProviderDefinition, type TransitionAction, type TransitionRefusal } from './integration-registry';
import { INTEGRATION_CATALOGUE } from './integration-catalogue';

export interface IntegrationView { providerId: string; label: string; paid: boolean; sendsMessages: boolean; movesMoney: boolean; sandboxCapable: boolean; state: ConnectionState; credentialRef: string | null }

const STATUS: Record<TransitionRefusal, { status: 400 | 404 | 409 | 422; code: string; message: string }> = {
  unknown_provider: { status: 404, code: 'NOT_FOUND', message: 'Integration not found.' },
  illegal_transition: { status: 409, code: 'INTEGRATION_ILLEGAL_TRANSITION', message: 'That change is not allowed from the current state.' },
  sandbox_not_supported: { status: 422, code: 'INTEGRATION_NO_SANDBOX', message: 'This integration has no sandbox.' },
  money_provider_blocked: { status: 422, code: 'INTEGRATION_BLOCKED', message: 'This integration is not available.' },
  owner_activation_required: { status: 422, code: 'INTEGRATION_OWNER_ACTIVATION_REQUIRED', message: 'A paid integration needs the platform Owner to activate it.' },
  credential_reference_required: { status: 422, code: 'INTEGRATION_CREDENTIAL_REF_INVALID', message: 'A credential reference name is required (letters, digits, dot, dash, underscore).' },
  credential_reference_looks_like_a_secret: { status: 422, code: 'INTEGRATION_CREDENTIAL_REF_INVALID', message: 'Enter the NAME of a stored credential, never the secret itself.' },
};

/**
 * CONT-17: persists integration connection state. Every change goes through the pure `transition`. This service NEVER passes `ownerActivation: true`, so a paid provider can
 * never reach 'active' from here (platform-Owner activation is a separate, explicit act). No provider is contacted and no secret is stored.
 */
export class IntegrationService {
  constructor(private readonly db: Db, private readonly catalogue: readonly ProviderDefinition[] = INTEGRATION_CATALOGUE) {}

  async list(businessId: string): Promise<IntegrationView[]> {
    const rows = await this.db.select().from(integrationConnections).where(eq(integrationConnections.businessId, businessId));
    const byProvider = new Map(rows.map((r) => [r.providerId, r]));
    return this.catalogue.map((p) => {
      const row = byProvider.get(p.id);
      return { providerId: p.id, label: p.label, paid: p.paid, sendsMessages: p.sendsMessages, movesMoney: p.movesMoney, sandboxCapable: p.sandboxCapable, state: (row?.state ?? 'not_connected') as ConnectionState, credentialRef: row?.credentialRef ?? null };
    });
  }

  async apply(businessId: string, actor: string, providerId: string, action: TransitionAction, credentialRef?: string): Promise<IntegrationView> {
    if (!this.catalogue.some((p) => p.id === providerId)) throw new AppError('Integration not found.', 404, 'NOT_FOUND');
    return this.db.transaction(async (tx) => {
      await tx.insert(integrationConnections).values({ businessId, providerId }).onConflictDoNothing({ target: [integrationConnections.businessId, integrationConnections.providerId] });
      const [row] = await tx.select().from(integrationConnections).where(and(eq(integrationConnections.businessId, businessId), eq(integrationConnections.providerId, providerId))).for('update').limit(1);
      if (!row) throw new Error('connection row missing');
      const current: Connection = { providerId, state: row.state as ConnectionState, credentialRef: row.credentialRef };
      const result = transition(this.catalogue, current, action, credentialRef === undefined ? {} : { credentialRef });
      if (!result.ok) {
        const r = STATUS[result.refusal!];
        throw new AppError(r.message, r.status, r.code);
      }
      await tx.update(integrationConnections).set({ state: result.connection.state, credentialRef: result.connection.credentialRef, updatedBy: actor, updatedAt: new Date() }).where(eq(integrationConnections.id, row.id));
      const p = this.catalogue.find((x) => x.id === providerId)!;
      return { providerId, label: p.label, paid: p.paid, sendsMessages: p.sendsMessages, movesMoney: p.movesMoney, sandboxCapable: p.sandboxCapable, state: result.connection.state, credentialRef: result.connection.credentialRef };
    });
  }
}
