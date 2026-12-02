import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from 'pg';

/** CCP-04 persistence (migration 0123): the real database guards on loyalty_card_designs. Needs DATABASE_URL; skipped otherwise. */
describe.skipIf(!process.env.DATABASE_URL)('loyalty card designs (integration)', () => {
  let client: Client;
  let bizA: string;
  let bizB: string;
  let programme: string;
  const tag = crypto.randomUUID().slice(0, 8);

  const insert = (business: string, version: number, extra: { status?: string; published?: boolean } = {}) =>
    client.query(
      `insert into loyalty_card_designs (business_id, program_id, version, design, status, published_at) values ($1,$2,$3,'{"k":1}',$4, ${extra.published ? 'now()' : 'null'})`,
      [business, programme, version, extra.status ?? 'draft'],
    );

  beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    bizA = (await client.query(`insert into businesses (name, slug) values ('Card A', $1) returning id`, [`card-a-${tag}`])).rows[0].id;
    bizB = (await client.query(`insert into businesses (name, slug) values ('Card B', $1) returning id`, [`card-b-${tag}`])).rows[0].id;
    programme = (await client.query(`insert into loyalty_programs (business_id, type) values ($1, 'LP-01') returning id`, [bizA])).rows[0].id;
  });
  afterAll(async () => {
    await client.end();
  });

  it('refuses a design for another business\'s programme (composite foreign key)', async () => {
    await expect(insert(bizB, 1)).rejects.toThrow(/loyalty_card_designs_programme_business_fk/);
  });

  it('allows a draft to be edited and published, then freezes it', async () => {
    await insert(bizA, 1);
    await client.query(`update loyalty_card_designs set design = '{"k":2}' where program_id = $1 and version = 1`, [programme]);
    await client.query(`update loyalty_card_designs set status = 'published', published_at = now() where program_id = $1 and version = 1`, [programme]);
    await expect(client.query(`update loyalty_card_designs set design = '{"k":3}' where program_id = $1 and version = 1`, [programme])).rejects.toThrow(/never changes/);
    await expect(client.query(`update loyalty_card_designs set status = 'draft', published_at = null where program_id = $1 and version = 1`, [programme])).rejects.toThrow(/cannot return to draft/);
  });

  it('allows one published version per programme and unique version numbers', async () => {
    await expect(insert(bizA, 2, { status: 'published', published: true })).rejects.toThrow(/one_published_uq/);
    await expect(insert(bizA, 1)).rejects.toThrow(/programme_version_uq/);
  });

  it('refuses a published stamp on a draft', async () => {
    await expect(insert(bizA, 9, { published: true })).rejects.toThrow(/published_stamp/);
  });

  it('archives but never revives, deletes or truncates', async () => {
    await client.query(`update loyalty_card_designs set status = 'archived', archived_at = now() where program_id = $1 and version = 1`, [programme]);
    await expect(client.query(`update loyalty_card_designs set status = 'published', published_at = now() where program_id = $1 and version = 1`, [programme])).rejects.toThrow(/cannot be revived/);
    await expect(client.query(`delete from loyalty_card_designs where program_id = $1`, [programme])).rejects.toThrow(/never deleted or truncated/);
    await expect(client.query(`truncate loyalty_card_designs`)).rejects.toThrow(/never deleted or truncated/);
  });
});
