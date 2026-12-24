import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * HFR-11-R05: Community Points are a platform-issued ledger that customers cannot earn from posting, liking, commenting, sharing or following (issuance is
 * closed behind COMMUNITY_POINT_ISSUANCE_ENABLED). No customer-facing Community copy may advertise earning, winning or a bonus. Business loyalty points are
 * a different programme and are not scanned here. Read-only scan of the reviewed catalogues in every shipped locale.
 */
type Tree = { [k: string]: string | Tree };
const root = join(__dirname, '../../messages');
const PROMISE: Record<string, RegExp> = {
  en: /\b(earn|earns|earning|win|wins|bonus|reward(?:ed|s)?|get paid)\b/i,
  fr: /\b(gagn\w*|bonus|récompens\w*)\b/i,
  es: /\b(gana\w*|bonus|bono|recompens\w*)\b/i,
  ar: /(اكسب\w*|تكسب\w*|مكاف\w*|ربح\w*|جوائز|جائزة)/,
};
/**
 * Reviewed exceptions, each a statement about the CURRENT account rather than an advertisement: the leave-confirmation says business rewards are unchanged,
 * the ledger type label names a historical entry, and the join and restore notices report a pending count that is always 0 while issuance is closed
 * (their wording is pending the translation process; the guard in the service, not this copy, is what keeps issuance closed).
 */
const REVIEWED_EXCEPTIONS = new Set(['selfService.confirmBody', 'selfService.joined', 'selfService.restored', 'activity.type.earn']);
function leaves(value: unknown, path: string[] = []): Array<[string, string]> {
  if (typeof value === 'string') return [[path.join('.'), value]];
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value as Tree).flatMap(([k, v]) => leaves(v, [...path, k]));
}

describe('Community copy never advertises earning Community Points', () => {
  for (const locale of ['en', 'fr', 'es', 'ar'] as const) {
    it(`${locale}: customer Community strings contain no earning, winning or bonus promise`, () => {
      const loyalty = JSON.parse(readFileSync(join(root, locale, 'loyalty.json'), 'utf8')) as { customer?: { community?: Tree } };
      const community = leaves(loyalty.customer?.community ?? {});
      expect(community.length).toBeGreaterThan(20);
      const hits = community.filter(([key, text]) => !REVIEWED_EXCEPTIONS.has(key) && PROMISE[locale]!.test(text)).map(([key, text]) => `${key}: ${text.slice(0, 90)}`);
      expect(hits).toEqual([]);
    });
  }
  it('the English description states the ledger is read-only for the customer', () => {
    const loyalty = JSON.parse(readFileSync(join(root, 'en', 'loyalty.json'), 'utf8')) as { customer: { community: { about: { pointsBody: string } } } };
    expect(loyalty.customer.community.about.pointsBody).toContain('cannot create, spend or change points');
  });

  it('HFR-12B: no survey screen renders a points reward, a points rule or the unused survey point strings (they stay unreferenced)', () => {
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? walk(p) : /\.(tsx|ts)$/.test(n) && !/\.test\./.test(n) ? [p] : [];
    });
    const surveyScreens = [join(__dirname, '../app/dashboard/surveys'), join(__dirname, '../app/loyalty/dashboard/surveys')]
      .filter((d) => { try { return statSync(d).isDirectory(); } catch { return false; } }).flatMap(walk);
    expect(surveyScreens.length).toBeGreaterThan(5);
    const offenders = surveyScreens.filter((f) => /pointsPerCompletion|builder\.publicationNote|mine\.noPoints|mine\.points|pointsReward|pointsPerSurvey/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});

