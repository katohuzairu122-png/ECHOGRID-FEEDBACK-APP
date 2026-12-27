import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { clientNamespacesForPath, pickMessages } from './client-namespaces';

const src = resolve(__dirname, '..');
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [full] : [];
  });
}

describe('PERF-01 trimmed client messages on the public entry pages', () => {
  it('keeps the full catalogue everywhere except the entry pages', () => {
    for (const path of ['/dashboard', '/platform', '/loyalty/login', '/feedback/abc', '/legal', null, undefined, '']) {
      expect(clientNamespacesForPath(path)).toBeNull();
    }
    expect(clientNamespacesForPath('/signup')).toEqual(['common', 'auth', 'landing', 'legal', 'dashboard']);
    for (const path of ['/', '/login', '/forgot-password', '/reset-password']) {
      expect(clientNamespacesForPath(path)).toEqual(['common', 'auth', 'landing', 'legal']);
    }
  });

  it('picks only the listed namespaces and returns everything when none are listed', () => {
    const all = { common: { a: 1 }, auth: { b: 2 }, loyalty: { c: 3 } };
    expect(pickMessages(all, ['common', 'auth'])).toEqual({ common: { a: 1 }, auth: { b: 2 } });
    expect(pickMessages(all, null)).toBe(all);
  });

  it('every client component these pages and the root layout mount reads only kept namespaces', () => {
    const kept = new Set(clientNamespacesForPath('/'));
    const dirs = [
      'components/landing', 'components/legal', 'components/translation', 'components/theme', 'components/quality',
      'app/login', 'app/signup', 'app/forgot-password', 'app/reset-password',
    ].map((d) => join(src, d));
    const files1 = [...dirs.flatMap(files), join(src, 'components/language-selector.tsx')];
    const bad: string[] = [];
    for (const file of files1) {
      const text = readFileSync(file, 'utf8');
      if (!/^['"]use client['"]/m.test(text)) continue;
      for (const m of text.matchAll(/useTranslations\(\s*['"]([A-Za-z]+)/g)) {
        const allowed = file.includes('/app/signup/') ? new Set(clientNamespacesForPath('/signup')) : kept;
        if (!allowed.has(m[1] as string)) bad.push(`${file.replace(src, '')}: ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
