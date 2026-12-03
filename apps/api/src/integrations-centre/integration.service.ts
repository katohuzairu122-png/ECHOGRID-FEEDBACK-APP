import { and, desc, eq, gte } from 'drizzle-orm';
import type { Db } from '../db/client';
import { integrationConnectionEvents, integrationConnections } from '../db/schema/integration-connections';
import { AppError } from '../lib/errors';
import { transition, type Connection, type ConnectionState, type ProviderDefinition, type TransitionAction, type TransitionRefusal } from './integration-registry';
import { INTEGRATION_CATALOGUE } from './integration-catalogue';
import { HEALTH_WINDOW_MS, deriveHealth, syntheticConnectionTest, type Health, type HistoryEvent } from './integration-health';

export interface IntegrationView { providerId: string; label: string; paid: boolean; sendsMessages: boolean; movesMoney: boolean; sandboxCapable: boolean; state: ConnectionState; credentialRef: string | null; health: Health }
export interface ConnectionEventView { kind: string; outcome: string; fromState: string | null; toState: string | null; detail: string; createdAt: string }
export interface TestOutcome { ok: boolean; mode: 'synthetic'; detail: string; health: Health }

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

  async list(businessId: string, now: Date = new Date()): Promise<IntegrationView[]> {
    const rows = await this.db.select().from(integrationConnections).where(eq(integrationConnections.businessId, businessId));
    const byProvider = new Map(rows.map((r) => [r.providerId, r]));
    const e = integrationConnectionEvents;
    const recent = await this.db.select({ providerId: e.providerId, kind: e.kind, outcome: e.outcome, createdAt: e.createdAt }).from(e)
      .where(and(eq(e.businessId, businessId), gte(e.createdAt, new Date(now.getTime() - 2 * HEALTH_WINDOW_MS)))).orderBy(desc(e.createdAt)).limit(2000);
    const eventsBy = new Map<string, HistoryEvent[]>();
    for (const r of recent) (eventsBy.get(r.providerId) ?? eventsBy.set(r.providerId, []).get(r.providerId)!).push({ kind: r.kind as HistoryEvent['kind'], outcome: r.outcome as HistoryEvent['outcome'], createdAt: r.createdAt });
    return this.catalogue.map((p) => {
      const row = byProvider.get(p.id);
      return { providerId: p.id, label: p.label, paid: p.paid, sendsMessages: p.sendsMessages, movesMoney: p.movesMoney, sandboxCapable: p.sandboxCapable, state: (row?.state ?? 'not_connected') as ConnectionState, credentialRef: row?.credentialRef ?? null, health: deriveHealth(eventsBy.get(p.id) ?? [], now) };
    });
  }

  /** Newest first, at most `limit`; detail is a reason code only. */
  async history(businessId: string, providerId: string, limit = 50): Promise<ConnectionEventView[]> {
    if (!this.catalogue.some((p) => p.id === providerId)) throw new AppError('Integration not found.', 404, 'NOT_FOUND');
    const e = integrationConnectionEvents;
    const rows = await this.db.select().from(e).where(and(eq(e.businessId, businessId), eq(e.providerId, providerId))).orderBy(desc(e.createdAt)).limit(Math.max(1, Math.min(limit, 200)));
    return rows.map((r) => ({ kind: r.kind, outcome: r.outcome, fromState: r.fromState, toState: r.toState, detail: r.detail, createdAt: r.createdAt.toISOString() }));
  }

  private async record(businessId: string, providerId: string, actor: string | null, ev: { kind: HistoryEvent['kind']; outcome: HistoryEvent['outcome']; fromState?: string | null; toState?: string | null; detail: string }): Promise<void> {
    await this.db.insert(integrationConnectionEvents).values({ businessId, providerId, actorId: actor, kind: ev.kind, outcome: ev.outcome, fromState: ev.fromState ?? null, toState: ev.toState ?? null, detail: ev.detail });
  }

  /** The SYNTHETIC test: never contacts a provider; the outcome (pass or fail) is recorded as history. */
  async testConnection(businessId: string, actor: string, providerId: string, now: Date = new Date()): Promise<TestOutcome> {
    const provider = this.catalogue.find((p) => p.id === providerId);
    if (!provider) throw new AppError('Integration not found.', 404, 'NOT_FOUND');
    const [row] = await this.db.select().from(integrationConnections).where(and(eq(integrationConnections.businessId, businessId), eq(integrationConnections.providerId, providerId))).limit(1);
    const state = (row?.state ?? 'not_connected') as ConnectionState;
    const result = syntheticConnectionTest(provider, state);
    await this.record(businessId, providerId, actor, { kind: 'synthetic_test', outcome: result.ok ? 'ok' : 'failed', fromState: state, toState: state, detail: result.detail });
    // The event just recorded carries the database clock, which is after `now` as captured on entry; health is read as of the later instant so the test just run is counted.
    const view = (await this.list(businessId, new Date(Math.max(now.getTime(), Date.now())))).find((v) => v.providerId === providerId)!;
    return { ok: result.ok, mode: 'synthetic', detail: result.detail, health: view.health };
  }

  async apply(businessId: string, actor: string, providerId: string, action: TransitionAction, credentialRef?: string): Promise<IntegrationView> {
    if (!this.catalogue.some((p) => p.id === providerId)) throw new AppError('Integration not found.', 404, 'NOT_FOUND');
    let fromState: ConnectionState = 'not_connected';
    try {
      const view = await this.applyInner(businessId, actor, providerId, action, credentialRef, (f) => { fromState = f; });
      await this.record(businessId, providerId, actor, { kind: 'state_change', outcome: 'ok', fromState, toState: view.state, detail: action.toUpperCase() });
      return view;
    } catch (err) {
      // A refused attempt is evidence too (failure history). Only the stable error code is kept, never the message or the submitted reference.
      if (err instanceof AppError) await this.record(businessId, providerId, actor, { kind: 'refused', outcome: 'failed', fromState, detail: /^[A-Z][A-Z0-9_]{0,59}$/.test(err.code) ? err.code : 'REFUSED' });
      throw err;
    }
  }

  private async applyInner(businessId: string, actor: string, providerId: string, action: TransitionAction, credentialRef: string | undefined, onFrom: (s: ConnectionState) => void): Promise<IntegrationView> {
    return this.db.transaction(async (tx) => {
      await tx.insert(integrationConnections).values({ businessId, providerId }).onConflictDoNothing({ target: [integrationConnections.businessId, integrationConnections.providerId] });
      const [row] = await tx.select().from(integrationConnections).where(and(eq(integrationConnections.businessId, businessId), eq(integrationConnections.providerId, providerId))).for('update').limit(1);
      if (!row) throw new Error('connection row missing');
      onFrom(row.state as ConnectionState);
      const current: Connection = { providerId, state: row.state as ConnectionState, credentialRef: row.credentialRef };
      const result = transition(this.catalogue, current, action, credentialRef === undefined ? {} : { credentialRef });
      if (!result.ok) {
        const r = STATUS[result.refusal!];
        throw new AppError(r.message, r.status, r.code);
      }
      await tx.update(integrationConnections).set({ state: result.connection.state, credentialRef: result.connection.credentialRef, updatedBy: actor, updatedAt: new Date() }).where(eq(integrationConnections.id, row.id));
      const p = this.catalogue.find((x) => x.id === providerId)!;
      return { providerId, label: p.label, paid: p.paid, sendsMessages: p.sendsMessages, movesMoney: p.movesMoney, sandboxCapable: p.sandboxCapable, state: result.connection.state, credentialRef: result.connection.credentialRef, health: deriveHealth([], new Date()) };
    });
  }
}
