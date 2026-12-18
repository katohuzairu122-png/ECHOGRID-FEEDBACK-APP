/**
 * Governed publisher for the PROVISIONAL Community terms (CG-01J). Run by the publish-prelaunch-legal workflow, never by the Worker.
 *   DATABASE_URL=... PRELAUNCH_PUBLISH_CONFIRM=PUBLISH_PRELAUNCH_COMMUNITY_TERMS npx tsx scripts/legal/publish-prelaunch-community-terms.ts [--material]
 * Idempotent; refuses to replace any publication that is not an `internal-cg01-*` provisional one. Prints identifiers and hashes only.
 */
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { publishPrelaunchCommunityTermsIfChanged } from '../../src/community/prelaunch-publication';

if (process.env.PRELAUNCH_PUBLISH_CONFIRM !== 'PUBLISH_PRELAUNCH_COMMUNITY_TERMS') throw new Error('Confirmation phrase missing or wrong');
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const client = new Client({ connectionString: url });
await client.connect();
try {
  const db = buildDb(client);
  const result = await db.transaction((tx) => publishPrelaunchCommunityTermsIfChanged(tx, { materialChange: process.argv.includes('--material') }));
  console.log(JSON.stringify(result));
} finally {
  await client.end();
}
