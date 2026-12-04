import { describe, expect, it, vi } from 'vitest';
import type { Db } from '../db/client';
import { MessagingPolicyRepository } from './messaging-policy.repository';

describe('MessagingPolicyRepository (MSG-A8)', () => {
  it('returns the code default (30, no business ceiling) while migration 0133 is not applied', async () => {
    const db = { execute: vi.fn().mockResolvedValue({ rows: [{ present: false }] }), select: vi.fn() } as unknown as Db;
    const policy = await new MessagingPolicyRepository(db).get();
    expect(policy).toMatchObject({ newConversationsPerStaffPerHour: 30, newConversationsPerBusinessPerHour: null, isDefault: true, version: 0 });
    expect(db.select).not.toHaveBeenCalled();
  });
  it('returns the stored singleton once the table exists', async () => {
    const row = { id: 1, newConversationsPerStaffPerHour: 12, newConversationsPerBusinessPerHour: 100, version: 3, updatedBy: 'u', updatedAt: new Date() };
    const db = {
      execute: vi.fn().mockResolvedValue({ rows: [{ present: true }] }),
      select: vi.fn(() => ({ from: () => ({ where: () => Promise.resolve([row]) }) })),
    } as unknown as Db;
    expect(await new MessagingPolicyRepository(db).get()).toMatchObject({ newConversationsPerStaffPerHour: 12, newConversationsPerBusinessPerHour: 100, version: 3, isDefault: false });
  });
});
