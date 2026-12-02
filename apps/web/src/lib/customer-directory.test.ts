import { describe, expect, it } from 'vitest';
import en from '../../messages/en/loyalty.json';
import es from '../../messages/es/loyalty.json';
import fr from '../../messages/fr/loyalty.json';
import ar from '../../messages/ar/loyalty.json';
import { DIRECTORY_STATUSES, directoryQuery, pageHref, parseDirectoryParams } from './customer-directory';

describe('customer directory params (CONT-03)', () => {
  it('defaults safely and rejects hostile input', () => {
    expect(parseDirectoryParams({})).toEqual({ status: 'active', search: '', page: 1 });
    expect(parseDirectoryParams({ status: 'admin', page: '-3', q: '  x  ' })).toEqual({ status: 'active', search: 'x', page: 1 });
    expect(parseDirectoryParams({ page: '1.5' }).page).toBe(1);
    expect(parseDirectoryParams({ page: '999999' }).page).toBe(1);
    expect(parseDirectoryParams({ q: 'a'.repeat(200) }).search).toHaveLength(60);
    expect(parseDirectoryParams({ status: ['left', 'active'] }).status).toBe('left');
  });
  it('asks the API for one extra row and encodes the search', () => {
    const q = directoryQuery({ status: 'active', search: 'a&b=c', page: 3 });
    expect(q).toContain('limit=26');
    expect(q).toContain('offset=50');
    expect(q).toContain('search=a%26b%3Dc');
  });
  it('builds paging links without leaking other params', () => {
    expect(pageHref({ status: 'left', search: '', page: 1 }, 2)).toBe('/dashboard/loyalty/customers?status=left&page=2');
  });
  it('has the same messages in all four languages, with a label for every status', () => {
    const keys = (v: unknown, p = ''): string[] => (v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => keys(x, p ? `${p}.${k}` : k)) : [p]);
    const all = { en, es, fr, ar } as unknown as Record<string, { directory: { status: Record<string, string> } }>;
    const base = keys(all.en!.directory).sort();
    for (const [loc, m] of Object.entries(all)) {
      expect(keys(m.directory).sort(), loc).toEqual(base);
      for (const s of DIRECTORY_STATUSES) expect(m.directory.status[s], `${loc}:${s}`).toBeTruthy();
    }
  });
});
