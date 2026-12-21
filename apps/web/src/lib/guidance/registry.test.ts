import { describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en/loyalty.json';
import { TUTORIALS, stepRoute, tutorialForPath } from './registry';
import { eligibleTutorialIds, expandAuthorized } from './eligibility';
import { placeCard } from '@/components/guidance/guided-tour';
vi.mock('@/lib/actions/guidance-progress', () => ({ loadGuidanceProgressAction: vi.fn(async () => null), saveGuidanceProgressAction: vi.fn(async () => null) }));

const copy = (en as { guidance: { tutorials: Record<string, Record<string, string>> } }).guidance.tutorials;
const managementHrefs = ['/dashboard/loyalty', '/dashboard/loyalty/scan', '/dashboard/community', '/dashboard/network', '/dashboard/messages', '/dashboard/feedback',
  '/dashboard/surveys', '/dashboard/analytics', '/dashboard/profile', '/dashboard/branches', '/dashboard/settings/team', '/dashboard/settings', '/dashboard/billing',
  '/dashboard/loyalty/programme', '/dashboard/loyalty/tiers', '/dashboard/loyalty/rewards', '/dashboard/loyalty/settings'];

describe('UGS-01F tutorial registry', () => {
  it('has unique ids and copy for every title and step', () => {
    expect(new Set(TUTORIALS.map((t) => t.id)).size).toBe(TUTORIALS.length);
    for (const tutorial of TUTORIALS) {
      expect(copy[tutorial.id]?.title, tutorial.id).toBeTruthy();
      tutorial.steps.forEach((_, i) => expect(copy[tutorial.id]?.[`s${i + 1}`], `${tutorial.id}.s${i + 1}`).toBeTruthy());
      expect(Object.keys(copy[tutorial.id]!)).toHaveLength(tutorial.steps.length + 1);
    }
    expect(Object.keys(copy).sort()).toEqual(TUTORIALS.map((t) => t.id).sort());
  });

  it('covers the cashier counter topics in Serve customers and spans pages for the Business Network', () => {
    const serve = TUTORIALS.find((t) => t.id === 'serve')!;
    expect(serve.audience).toEqual(['management', 'cashier']);
    expect(serve.steps).toHaveLength(5);
    const network = TUTORIALS.find((t) => t.id === 'network')!;
    expect(network.steps.map((_, i) => stepRoute(network, i))).toEqual(['/dashboard/network', '/dashboard/network/catalogue', '/dashboard/network/inquiries']);
  });
});

describe('UGS-01F eligibility', () => {
  it('offers a cashier only Serve customers, whatever else is listed', () => {
    expect(eligibleTutorialIds('business', 'cashier', ['/dashboard/loyalty/scan', '/dashboard/loyalty/rewards'])).toEqual(['serve']);
  });

  it('offers management only tutorials for destinations the menus authorize', () => {
    const limited = eligibleTutorialIds('business', 'management', ['/dashboard/loyalty', '/dashboard/loyalty/scan']);
    expect(limited).toEqual(['serve']);
    const full = eligibleTutorialIds('business', 'management', managementHrefs);
    expect(full).toContain('rewards');
    expect(full).toContain('network');
    expect(full).toContain('publishing');
    expect(full.every((id) => TUTORIALS.find((t) => t.id === id)!.workspace === 'business')).toBe(true);
    expect(eligibleTutorialIds('business', 'management', managementHrefs.filter((h) => h !== '/dashboard/network'))).not.toContain('network');
  });

  it('offers nothing to an unconfirmed permission set and never crosses workspaces', () => {
    expect(eligibleTutorialIds('business', 'unavailable', managementHrefs)).toEqual([]);
    expect(eligibleTutorialIds('customer', 'customer', managementHrefs)).toEqual([]);
    expect(eligibleTutorialIds('business', 'customer', managementHrefs)).toEqual([]);
  });

  it('lets only listed sub-pages inherit a parent destination', () => {
    const set = expandAuthorized(['/dashboard/community']);
    expect(set.has('/dashboard/community/posts')).toBe(true);
    expect(expandAuthorized(['/dashboard/loyalty']).has('/dashboard/loyalty/rewards')).toBe(false);
  });

  it('finds the tutorial for the current page among eligible ones only', () => {
    expect(tutorialForPath('/dashboard/loyalty/rewards/', ['rewards'])?.id).toBe('rewards');
    expect(tutorialForPath('/dashboard/loyalty/rewards', [])).toBeUndefined();
    expect(tutorialForPath('/dashboard/network/catalogue', ['network'])?.id).toBe('network');
  });
});

describe('UGS-01H tutorial card placement', () => {
  const view = { width: 400, height: 800, top: 56, bottom: 64 };
  const card = { width: 300, height: 200 };
  it('places the card below a target near the top, inside the viewport', () => {
    const p = placeCard({ top: 100, left: 10, width: 100, height: 40 }, card, view);
    expect(p.top).toBe(150);
    expect(p.left).toBeGreaterThanOrEqual(12);
    expect(p.left + card.width).toBeLessThanOrEqual(view.width - 12);
  });
  it('places it above a target near the bottom bar and never under the sticky header', () => {
    expect(placeCard({ top: 600, left: 100, width: 100, height: 40 }, card, view).top).toBe(390);
    const tall = placeCard({ top: 60, left: 0, width: 400, height: 700 }, card, view);
    expect(tall.top).toBeGreaterThanOrEqual(view.top + 12);
    expect(tall.top + card.height).toBeLessThanOrEqual(view.height - view.bottom - 12);
  });
  it('centres it when there is no target', () => {
    const p = placeCard(null, card, view);
    expect(p.left).toBe(50);
  });
});
