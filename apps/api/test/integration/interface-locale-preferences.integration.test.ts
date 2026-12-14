import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { EXISTING_UI_LOCALES, INTENDED_UI_LOCALES, SUPPORTED_LOCALES, getReviewedLocaleRevision, BATCH_2_DRAFT_LOCALES, localeSchema } from '@echo-grid-feedback/shared-types';

describe.skipIf(!process.env.DATABASE_URL)('interface locale persistence boundary', () => {
  let client: Client;
  beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
  });
  afterAll(async () => { await client?.end(); });

  it('accepts exactly the intended interface tags in both persistence constraints without granting release', async () => {
    const definitions = await client.query<{ definition: string }>(
      'SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conname = ANY($1)',
      [['businesses_default_locale_check', 'customers_preferred_locale_check']],
    );
    expect(definitions.rows).toHaveLength(2);
    for (const { definition } of definitions.rows) {
      const accepted = [...definition.matchAll(/'([^']+)'::text/g)].map((v) => v[1]);
      expect(accepted.sort()).toEqual([...INTENDED_UI_LOCALES].sort());
    }
    expect(SUPPORTED_LOCALES.slice(0, EXISTING_UI_LOCALES.length)).toEqual(EXISTING_UI_LOCALES);
    for (const locale of BATCH_2_DRAFT_LOCALES) {
      expect(localeSchema.safeParse(locale).success).toBe(getReviewedLocaleRevision(locale) !== null);
    }
  });

  it('round-trips exact tags and rejects aliases and unrelated languages on real rows', async () => {
    // Rolled-back synthetic writes only; no existing accounts or memberships.
    const slug = 'locale-' + crypto.randomUUID();
    await client.query('BEGIN');
    try {
      for (const locale of INTENDED_UI_LOCALES) {
        const account = await client.query<{ preferred_locale: string }>(
          'INSERT INTO customers (preferred_locale) VALUES ($1) RETURNING preferred_locale', [locale],
        );
        const business = await client.query<{ default_locale: string }>(
          'INSERT INTO businesses (name, slug, default_locale) VALUES ($1, $2, $3) RETURNING default_locale',
          ['Synthetic locale business', slug + '-' + locale.toLowerCase(), locale],
        );
        expect(account.rows[0]?.preferred_locale).toBe(locale);
        expect(business.rows[0]?.default_locale).toBe(locale);
      }
      for (const locale of ['zh', 'tl', 'ja', 'UR']) {
        await client.query('SAVEPOINT reject_alias');
        await expect(client.query('INSERT INTO customers (preferred_locale) VALUES ($1)', [locale])).rejects.toMatchObject({ code: '23514' });
        await client.query('ROLLBACK TO SAVEPOINT reject_alias');
        await expect(client.query('INSERT INTO businesses (name, slug, default_locale) VALUES ($1,$2,$3)', ['Synthetic', slug + '-reject', locale])).rejects.toMatchObject({ code: '23514' });
        await client.query('ROLLBACK TO SAVEPOINT reject_alias');
        await client.query('RELEASE SAVEPOINT reject_alias');
      }
    } finally {
      await client.query('ROLLBACK');
    }
  });
});
