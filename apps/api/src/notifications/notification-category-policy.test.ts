import { describe, expect, it } from 'vitest';
import { CUSTOMER_NOTIFICATION_CATEGORIES } from '../db/schema/customer-notification-categories';
import {
  REQUIRED_NOTIFICATION_CATEGORIES,
  effectiveCategories,
  isOptionalCategory,
  isRequiredCategory,
} from './notification-category-policy';

describe('notification category policy (pure)', () => {
  it('every optional category is OFF when nothing is stored', () => {
    const all = effectiveCategories([]);
    expect(all.map((c) => c.category)).toEqual([...CUSTOMER_NOTIFICATION_CATEGORIES]);
    expect(all.every((c) => c.enabled === false)).toBe(true);
  });
  it('only an explicit enabled row turns a category on; a disabled row stays off', () => {
    const all = effectiveCategories([
      { category: 'surveys', enabled: true },
      { category: 'advertisements', enabled: false },
      { category: 'not_a_category', enabled: true },
    ]);
    expect(all.filter((c) => c.enabled).map((c) => c.category)).toEqual(['surveys']);
  });
  it('required and optional categories never overlap, and required ones are not storable', () => {
    for (const r of REQUIRED_NOTIFICATION_CATEGORIES) {
      expect(isRequiredCategory(r)).toBe(true);
      expect(isOptionalCategory(r)).toBe(false);
      expect((CUSTOMER_NOTIFICATION_CATEGORIES as readonly string[]).includes(r)).toBe(false);
    }
    expect(CUSTOMER_NOTIFICATION_CATEGORIES).toHaveLength(10);
    expect(REQUIRED_NOTIFICATION_CATEGORIES).toHaveLength(4);
  });
});
