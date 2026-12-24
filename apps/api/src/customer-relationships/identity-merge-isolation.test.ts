import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { isIdentityMergeExecutionEnabled } from './identity-merge.service';

/** HFR-12F: the operator-assisted merge stays an isolated implementation: no route, job or other module can call it, and execution is closed in every deployed environment. */
describe('identity merge isolation', () => {
  it('is closed unless the exact string "true" AND the environment is unset or development', () => {
    expect(isIdentityMergeExecutionEnabled(undefined)).toBe(false);
    expect(isIdentityMergeExecutionEnabled({})).toBe(false);
    for (const v of ['TRUE', '1', 'yes', ' true', 'false']) expect(isIdentityMergeExecutionEnabled({ IDENTITY_MERGE_EXECUTION_ENABLED: v })).toBe(false);
    for (const environment of ['staging', 'production', 'preview', '']) expect(isIdentityMergeExecutionEnabled({ IDENTITY_MERGE_EXECUTION_ENABLED: 'true', ENVIRONMENT: environment })).toBe(false);
    expect(isIdentityMergeExecutionEnabled({ IDENTITY_MERGE_EXECUTION_ENABLED: 'true' })).toBe(true);
    expect(isIdentityMergeExecutionEnabled({ IDENTITY_MERGE_EXECUTION_ENABLED: 'true', ENVIRONMENT: 'development' })).toBe(true);
  });

  it('nothing outside its own module and tests imports the merge service or reads the table', () => {
    const run = (pattern: string) => { try { return execFileSync('git', ['grep', '-lE', pattern, '--', 'src', 'scripts'], { cwd: __dirname + '/../..', encoding: 'utf8' }).split('\n').filter(Boolean); } catch { return []; } };
    const importers = run("from '(\\.\\./|\\./)+(customer-relationships/)?identity-merge\\.service'").filter((f) => !f.endsWith('.test.ts'));
    expect(importers).toEqual([]);
    const tableUsers = run('identity_merge_cases|identityMergeCases').filter((f) => !f.endsWith('.test.ts') && !f.startsWith('src/db/schema/') && !f.startsWith('scripts/runtime-role/') && !['src/customer-relationships/identity-merge.service.ts', 'src/customer-data/customer-data-inventory.ts'].includes(f)); // the inventory and the runtime role manifest only CLASSIFY the table (NO_ACCESS)
    expect(tableUsers).toEqual([]);
  });
});
