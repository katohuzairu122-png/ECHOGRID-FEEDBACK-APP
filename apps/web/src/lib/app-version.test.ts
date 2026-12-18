import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { QUALITY_APP_VERSION_PATTERN } from '@echo-grid-feedback/shared-types';
import { deriveAppVersion } from './app-version';

const SHA = '1eb2b011362e15e1ca1461beb1bdc77343dd5f86';

describe('deriveAppVersion', () => {
  it('uses the first 12 characters of the build commit when nothing is set', () => {
    expect(deriveAppVersion({ GITHUB_SHA: SHA })).toBe('1eb2b011362e');
  });
  it('lets an explicit APP_VERSION win', () => {
    expect(deriveAppVersion({ APP_VERSION: '2026.12.18', GITHUB_SHA: SHA })).toBe('2026.12.18');
  });
  it('returns an empty string when there is no source or the value is not report-safe', () => {
    expect(deriveAppVersion({})).toBe('');
    expect(deriveAppVersion({ APP_VERSION: 'has spaces' })).toBe('');
    expect(deriveAppVersion({ APP_VERSION: 'x'.repeat(33) })).toBe('');
    expect(deriveAppVersion({ GITHUB_SHA: '   ' })).toBe('');
  });
  it('keeps its local pattern identical to the report pattern', () => {
    expect(readFileSync(join(__dirname, 'app-version.ts'), 'utf8')).toContain(`const APP_VERSION_PATTERN = ${QUALITY_APP_VERSION_PATTERN.toString()};`);
  });
  it('always produces a value the report pattern accepts', () => {
    expect(QUALITY_APP_VERSION_PATTERN.test(deriveAppVersion({ GITHUB_SHA: SHA }))).toBe(true);
  });
});
