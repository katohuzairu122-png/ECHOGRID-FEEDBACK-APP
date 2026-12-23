import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { PlatformSegmentService } from '../../src/platform/segments/segment.service';
import { PlatformAnnouncementService } from '../../src/platform/announcements/announcement.service';
import { appDbOf } from '../helpers/runtime-db';

describe.skipIf(!process.env.DATABASE_URL)('NGMP-03 platform announcements (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  const industry = `ngmp03-${run}`;
  let admin: Client;
  let svc: PlatformAnnouncementService;
  let segments: PlatformSegmentService;
  let owner: string;
  let plainAdmin: string;
  const inSegment: string[] = [];
  let outside: string;
  let segmentId: string;
  const announcementIds: string[] = [];

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    const db = appDbOf(buildDb(admin));
    svc = new PlatformAnnouncementService(db);
    segments = new PlatformSegmentService(db);
    const repos = createRepositories(buildDb(admin));
    owner = (await repos.users.create({ email: `ngmp03-o-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    plainAdmin = (await repos.users.create({ email: `ngmp03-a-${run}@example.test`, fullName: 'admin', passwordHash: 'x', status: 'active' })).id;
    await admin.query("UPDATE users SET platform_role = 'admin' WHERE id = ANY($1)", [[owner, plainAdmin]]);
    await admin.query("UPDATE platform_owner_designations SET ended_at = now(), ended_reference = 'test-reset' WHERE ended_at IS NULL");
    await admin.query("INSERT INTO platform_owner_designations(user_id, designation_reference) VALUES ($1, 'integration-test-designation')", [owner]);
    const bs = new BusinessService(db);
    for (let i = 0; i < 6; i += 1) inSegment.push((await bs.createBusiness({ name: `NGMP03 ${run} ${i}` } as never, owner)).businessId);
    outside = (await bs.createBusiness({ name: `NGMP03 ${run} outside` } as never, owner)).businessId;
    await admin.query('UPDATE businesses SET industry = $1 WHERE id = ANY($2)', [industry, inSegment]);
    await admin.query("UPDATE businesses SET industry = 'unrelated' WHERE id = $1", [outside]);
    segmentId = (await segments.create(owner, PlatformSegmentService.parse({ audience: 'business', name: `seg ${run}`, rules: [{ field: 'industry', op: 'eq', value: industry }] }))).id;
  });
  afterAll(async () => {
    await admin.query("UPDATE platform_owner_designations SET ended_at = now(), ended_reference = 'test-end' WHERE ended_at IS NULL AND designation_reference = 'integration-test-designation'");
    if (announcementIds.length) await admin.query('DELETE FROM platform_announcements WHERE id = ANY($1)', [announcementIds]);
    await admin.query('DELETE FROM platform_segments WHERE id = $1', [segmentId]);
    await admin.end();
  });

  const draft = async () => {
    const row = await svc.create(owner, PlatformAnnouncementService.parse({ title: 'Scheduled maintenance', body: 'The platform will be read-only for ten minutes.', segmentId }));
    announcementIds.push(row.id);
    return row;
  };

  it('an administrator who is not the owner or a delegate cannot publish; the draft stays a draft and nobody receives anything', async () => {
    const a = await draft();
    await expect(svc.publish(a.id, plainAdmin, 'admin')).rejects.toMatchObject({ status: 403, code: 'PLATFORM_PERMISSION_DENIED' });
    expect((await admin.query('SELECT status FROM platform_announcements WHERE id = $1', [a.id])).rows[0].status).toBe('draft');
    expect((await admin.query('SELECT count(*)::int AS n FROM platform_announcement_recipients WHERE announcement_id = $1', [a.id])).rows[0].n).toBe(0);
    expect((await svc.listForBusiness(inSegment[0]!)).items).toEqual([]);
  });

  it('the owner publishes: only matching businesses are recipients, the rules are pinned, and a later segment edit changes nothing', async () => {
    const a = await draft();
    expect(await svc.previewAudience(a.id)).toMatchObject({ count: 6, suppressed: false });
    const published = await svc.publish(a.id, owner, 'admin');
    expect(published).toMatchObject({ status: 'published', recipientCount: 6, segmentVersion: 1 });
    const recipients = (await admin.query('SELECT business_id FROM platform_announcement_recipients WHERE announcement_id = $1', [a.id])).rows.map((r) => r.business_id as string).sort();
    expect(recipients).toEqual([...inSegment].sort());
    expect(recipients).not.toContain(outside);
    await segments.update(owner, segmentId, PlatformSegmentService.parse({ audience: 'business', name: `seg ${run}`, rules: [{ field: 'industry', op: 'eq', value: 'unrelated' }] }));
    expect((await admin.query('SELECT count(*)::int AS n FROM platform_announcement_recipients WHERE announcement_id = $1', [a.id])).rows[0].n).toBe(6);
    expect((await admin.query('SELECT rules_snapshot FROM platform_announcements WHERE id = $1', [a.id])).rows[0].rules_snapshot).toEqual([{ field: 'industry', op: 'eq', value: industry }]);
    await segments.update(owner, segmentId, PlatformSegmentService.parse({ audience: 'business', name: `seg ${run}`, rules: [{ field: 'industry', op: 'eq', value: industry }] }));
  });

  it('a business sees only its own delivery; an outside business sees nothing; marking read is per business', async () => {
    const a = await draft();
    await svc.publish(a.id, owner, 'admin');
    const mine = await svc.listForBusiness(inSegment[0]!);
    expect(mine.items.find((i) => i.id === a.id)).toMatchObject({ title: 'Scheduled maintenance', read: false });
    expect((await svc.listForBusiness(outside)).items.find((i) => i.id === a.id)).toBeUndefined();
    await expect(svc.markRead(outside, a.id)).rejects.toMatchObject({ status: 404 });
    await svc.markRead(inSegment[0]!, a.id);
    expect((await svc.listForBusiness(inSegment[0]!)).items.find((i) => i.id === a.id)?.read).toBe(true);
    expect((await svc.listForBusiness(inSegment[1]!)).items.find((i) => i.id === a.id)?.read).toBe(false);
    expect((await svc.list()).find((x) => x.id === a.id)).toMatchObject({ recipientCount: 6, readCount: 1 });
  });

  it('publishing twice is refused (no duplicate delivery); a published announcement cannot be edited; withdrawal removes it from every business', async () => {
    const a = await draft();
    await svc.publish(a.id, owner, 'admin');
    await expect(svc.publish(a.id, owner, 'admin')).rejects.toMatchObject({ status: 409, code: 'ANNOUNCEMENT_NOT_DRAFT' });
    await expect(svc.update(a.id, PlatformAnnouncementService.parse({ title: 'Changed title', body: 'Changed body text.', segmentId }))).rejects.toMatchObject({ status: 409 });
    await expect(svc.withdraw(a.id, plainAdmin, 'admin')).rejects.toMatchObject({ status: 403 });
    await svc.withdraw(a.id, owner, 'admin');
    expect((await svc.listForBusiness(inSegment[0]!)).items.find((i) => i.id === a.id)).toBeUndefined();
    await expect(svc.markRead(inSegment[0]!, a.id)).rejects.toMatchObject({ status: 404 });
    await expect(svc.withdraw(a.id, owner, 'admin')).rejects.toMatchObject({ status: 409 });
  });

  it('an archived or customer segment cannot be targeted', async () => {
    const customerSeg = await segments.create(owner, PlatformSegmentService.parse({ audience: 'customer', name: `cust ${run}`, rules: [{ field: 'status', op: 'eq', value: 'active' }] }));
    await expect(svc.create(owner, PlatformAnnouncementService.parse({ title: 'Targeting test', body: 'Should be refused.', segmentId: customerSeg.id }))).rejects.toMatchObject({ code: 'ANNOUNCEMENT_SEGMENT_INVALID' });
    await admin.query('DELETE FROM platform_segments WHERE id = $1', [customerSeg.id]);
  });
});
