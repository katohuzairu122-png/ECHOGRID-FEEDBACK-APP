import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { appDbOf } from '../helpers/runtime-db';

describe.skipIf(!process.env.DATABASE_URL)('BRANCH-PRO-01 administrative audit projection (disposable PostgreSQL)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client;
  let runtime: ReturnType<typeof createRepositories>;
  let businessId: string;
  let branchId: string;
  let selected: string[];

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    const db = buildDb(admin);
    const setup = createRepositories(db);
    runtime = createRepositories(appDbOf(db));
    const owner = await setup.users.create({ email: `branch-audit-${run}@example.test`, fullName: 'Fixture owner', passwordHash: 'x', status: 'active' });
    const businesses = new BusinessService(appDbOf(db));
    businessId = (await businesses.createBusiness({ name: `Audit branch ${run}` } as never, owner.id)).businessId;
    const foreignId = (await businesses.createBusiness({ name: `Audit foreign ${run}` } as never, owner.id)).businessId;
    branchId = crypto.randomUUID();
    const anotherBranch = crypto.randomUUID();
    const row = (action: string, entityType: string, entityId: string, otherBusiness = businessId, recordedBranch?: string) =>
      setup.auditLog.recordReturningId({ businessId: otherBusiness, actorUserId: owner.id, action, entityType, entityId, metadata: { secret: 'do not expose', ...(recordedBranch ? { branchId: recordedBranch } : {}) }, ipAddress: '127.0.0.1', userAgent: 'fixture' });
    selected = await Promise.all([
      row('branch.created', 'branch', branchId),
      row('branch.updated', 'branch', branchId),
      row('qr_code.regenerated', 'qr_code', crypto.randomUUID(), businessId, branchId),
    ]);
    await Promise.all([
      row('branch.created', 'branch', branchId, foreignId),
      row('branch.updated', 'branch', anotherBranch),
      row('qr_code.regenerated', 'qr_code', crypto.randomUUID(), businessId, anotherBranch),
      row('secret.read', 'branch', branchId),
    ]);
  });

  afterAll(async () => { await admin?.end(); });

  it('returns only explicitly attributed authorized event types, no raw audit or actor details', async () => {
    const rows = await runtime.auditLog.listBranchAdministration(businessId, branchId);
    expect(rows.map((row) => row.id).sort()).toEqual([...selected].sort());
    expect(rows.every((row) => Object.keys(row).sort().join(',') === 'action,id,timestamp')).toBe(true);
    expect(JSON.stringify(rows)).not.toContain('do not expose');
  });
});
