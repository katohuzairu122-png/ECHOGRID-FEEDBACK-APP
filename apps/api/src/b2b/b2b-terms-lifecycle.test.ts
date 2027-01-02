import { describe, expect, it } from 'vitest';
import type { Database } from '../db/client';
import {
  auditLog,
  b2bTermsDocuments,
  b2bTermsLifecycleEvents,
  b2bTermsVersions,
} from '../db/schema';
import { AppError } from '../lib/errors';
import { B2bParticipationService, hasUnresolvedPlaceholders } from './b2b-participation.service';

function draftDb(admin: { id: string; status: string; platformRole: string } | null) {
  const writes: Array<{ table: unknown; values: Record<string, unknown> }> = [];
  const db = {
    query: { users: { findFirst: async () => admin } },
    transaction: async (run: (tx: unknown) => unknown) =>
      run({
        query: { users: { findFirst: async () => admin } },
        insert: (table: unknown) => ({
          values: (values: Record<string, unknown>) => {
            writes.push({ table, values });
            return {
              returning: async () =>
                table === b2bTermsVersions
                  ? [
                      {
                        id: 'terms-id',
                        version: values.version,
                        termsDigest: values.termsDigest,
                        state: values.state,
                      },
                    ]
                  : [],
            };
          },
        }),
      }),
  };
  return { db: db as unknown as Database, writes };
}

describe('B2B participation terms lifecycle', () => {
  it('stores a versioned immutable draft and its content digest without activating it', async () => {
    const { db, writes } = draftDb({ id: 'admin-1', status: 'active', platformRole: 'admin' });
    const result = await new B2bParticipationService(db).createDraft({
      platformAdminId: 'admin-1',
      version: 'terms-2026-01',
      termsText: 'Participation terms',
    });

    const digestBytes = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode('Participation terms'),
    );
    const digest = [...new Uint8Array(digestBytes)]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
    expect(result).toMatchObject({
      id: 'terms-id',
      version: 'terms-2026-01',
      state: 'draft',
      termsDigest: digest,
    });
    expect(writes.find((write) => write.table === b2bTermsDocuments)?.values).toMatchObject({
      termsVersionId: 'terms-id',
      termsText: 'Participation terms',
      authoredByUserId: 'admin-1',
    });
    expect(writes.find((write) => write.table === b2bTermsLifecycleEvents)?.values.eventType).toBe('draft_created');
    expect(writes.some((write) => write.table === auditLog)).toBe(true);
  });

  it('denies inactive and non-admin actors before writing a draft', async () => {
    for (const admin of [
      { id: 'disabled', status: 'disabled', platformRole: 'admin' },
      { id: 'business-user', status: 'active', platformRole: 'business' },
      null,
    ]) {
      const { db, writes } = draftDb(admin);
      await expect(
        new B2bParticipationService(db).createDraft({
          platformAdminId: admin?.id ?? 'missing',
          version: 'terms-2026-01',
          termsText: 'Participation terms',
        }),
      ).rejects.toBeInstanceOf(AppError);
      expect(writes).toHaveLength(0);
    }
  });
});

type ActivationState = {
  terms: { id: string; version: string; termsDigest: string; state: string } | null;
  current: { id: string; version: string; termsDigest: string; state: string } | null;
  text: string;
  events: string[];
};

function activationDb(state: ActivationState) {
  const writes: Array<{ kind: 'insert' | 'update'; table: unknown; values: Record<string, unknown> }> = [];
  const admin = { id: 'admin-2', status: 'active', platformRole: 'admin' };
  let selects = 0;
  const tx = {
    query: {
      users: { findFirst: async () => admin },
      b2bTermsDocuments: { findFirst: async () => (state.terms ? { termsText: state.text, authoredByUserId: 'admin-1' } : null) },
      b2bTermsLifecycleEvents: { findMany: async () => state.events.map((eventType) => ({ eventType })) },
    },
    select: () => ({
      from: () => ({
        where: () => ({
          for: () => ({
            limit: async () => {
              selects += 1;
              const row = selects === 1 ? state.terms : state.current;
              return row ? [row] : [];
            },
          }),
        }),
      }),
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => {
        writes.push({ kind: 'update', table, values });
        const chain = { returning: async () => [{ effectiveAt: new Date('2027-01-01T00:00:00Z') }] };
        return { where: () => Object.assign(Promise.resolve(), chain) };
      },
    }),
    insert: (table: unknown) => ({
      values: async (values: Record<string, unknown>) => {
        writes.push({ kind: 'insert', table, values });
      },
    }),
  };
  const db = {
    query: { users: { findFirst: async () => admin } },
    transaction: async (run: (t: unknown) => unknown) => run(tx),
  };
  return { db: db as unknown as Database, writes };
}

async function sha(text: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

describe('B2B participation terms activation (B2B-ACTIVATION-01)', () => {
  it('activates only an approved draft whose digest is restated, and audits it', async () => {
    const digest = await sha('Approved terms');
    const { db, writes } = activationDb({
      terms: { id: 't-2', version: 'v2', termsDigest: digest, state: 'draft' },
      current: null,
      text: 'Approved terms',
      events: ['draft_created', 'submitted', 'approved'],
    });
    const result = await new B2bParticipationService(db).activateTerms({
      platformAdminId: 'admin-2', version: 'v2', confirmDigest: digest, supersedesVersion: null, reason: 'Owner approved',
    });
    expect(result).toMatchObject({ version: 'v2', state: 'active', retiredVersion: null });
    expect(writes.filter((w) => w.kind === 'update')).toHaveLength(1);
    expect(writes.find((w) => w.kind === 'update')?.values.state).toBe('active');
    expect(writes.find((w) => w.table === auditLog)?.values.action).toBe('b2b.terms_activated');
  });

  it('retires the active version only when the caller names it', async () => {
    const digest = await sha('Approved terms');
    const base = {
      terms: { id: 't-2', version: 'v2', termsDigest: digest, state: 'draft' },
      current: { id: 't-1', version: 'v1', termsDigest: 'a'.repeat(64), state: 'active' },
      text: 'Approved terms',
      events: ['draft_created', 'submitted', 'approved'],
    };
    const denied = activationDb(base);
    await expect(new B2bParticipationService(denied.db).activateTerms({
      platformAdminId: 'admin-2', version: 'v2', confirmDigest: digest, supersedesVersion: null, reason: 'Owner approved',
    })).rejects.toMatchObject({ code: 'B2B_TERMS_SUPERSEDE_MISMATCH' });
    expect(denied.writes).toHaveLength(0);

    const allowed = activationDb(base);
    const result = await new B2bParticipationService(allowed.db).activateTerms({
      platformAdminId: 'admin-2', version: 'v2', confirmDigest: digest, supersedesVersion: 'v1', reason: 'Owner approved',
    });
    expect(result.retiredVersion).toBe('v1');
    expect(allowed.writes.filter((w) => w.kind === 'update').map((w) => w.values.state)).toEqual(['retired', 'active']);
  });

  it('refuses unapproved, rejected or digest-mismatched versions without writing', async () => {
    const digest = await sha('Approved terms');
    for (const [events, confirm, code] of [
      [['draft_created', 'submitted'], digest, 'B2B_TERMS_NOT_APPROVED'],
      [['draft_created', 'submitted', 'rejected'], digest, 'B2B_TERMS_NOT_APPROVED'],
      [['draft_created', 'submitted', 'approved'], 'b'.repeat(64), 'B2B_TERMS_DIGEST_MISMATCH'],
    ] as const) {
      const { db, writes } = activationDb({
        terms: { id: 't-2', version: 'v2', termsDigest: digest, state: 'draft' },
        current: null,
        text: 'Approved terms',
        events: [...events],
      });
      await expect(new B2bParticipationService(db).activateTerms({
        platformAdminId: 'admin-2', version: 'v2', confirmDigest: confirm, supersedesVersion: null, reason: 'Owner approved',
      })).rejects.toMatchObject({ code });
      expect(writes).toHaveLength(0);
    }
  });
});

describe('LEGAL-B2B-READINESS: activation is blocked while a policy pin is unresolved', () => {
  it('detects pin slots and engineering notes, not ordinary text or counsel markers', () => {
    expect(hasUnresolvedPlaceholders('Privacy Policy, version [PIN REQUIRED: exact published version id]')).toBe(true);
    expect(hasUnresolvedPlaceholders('note [ENGINEERING NOTE, not part of the text: x]')).toBe(true);
    expect(hasUnresolvedPlaceholders('[pin required]')).toBe(true);
    expect(hasUnresolvedPlaceholders('Retention three years. [COUNSEL: confirm the periods.]')).toBe(false);
    expect(hasUnresolvedPlaceholders('Privacy Policy version 3 (digest abc).')).toBe(false);
  });

  it('refuses to activate an approved, digest-confirmed version whose text still has a pin slot, and writes nothing', async () => {
    const text = 'Terms citing the Privacy Policy, version [PIN REQUIRED: exact published version id and content digest].';
    const digest = await sha(text);
    const { db, writes } = activationDb({
      terms: { id: 't-3', version: 'v3', termsDigest: digest, state: 'draft' },
      current: null,
      text,
      events: ['draft_created', 'submitted', 'approved'],
    });
    await expect(new B2bParticipationService(db).activateTerms({
      platformAdminId: 'admin-2', version: 'v3', confirmDigest: digest, supersedesVersion: null, reason: 'Owner approved',
    })).rejects.toMatchObject({ code: 'B2B_TERMS_UNRESOLVED_PLACEHOLDERS', status: 409 });
    expect(writes).toHaveLength(0);
  });
});
