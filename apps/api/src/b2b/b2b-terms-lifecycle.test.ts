import { describe, expect, it } from 'vitest';
import type { Database } from '../db/client';
import {
  auditLog,
  b2bTermsDocuments,
  b2bTermsLifecycleEvents,
  b2bTermsVersions,
} from '../db/schema';
import { AppError } from '../lib/errors';
import { B2bParticipationService } from './b2b-participation.service';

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
