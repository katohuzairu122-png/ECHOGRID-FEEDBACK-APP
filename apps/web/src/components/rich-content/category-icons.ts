import type { BusinessPostCategory } from '@echo-grid-feedback/shared-types';

/** MEDIA-02F: presentation only. The stored identifier is the category; the icon is decorative (aria-hidden) and the localized label is always shown beside it. */
export const CATEGORY_ICON: Record<BusinessPostCategory, string> = {
  announcement: '📢', business_update: '🏪', product: '🛍️', service: '🛎️', special_offer: '🏷️', loyalty_reward: '🎁',
  event: '📅', customer_appreciation: '💙', branch_announcement: '📍', education: '📘', recruitment: '🤝',
};
