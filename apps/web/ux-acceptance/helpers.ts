import type { Page } from '@playwright/test';
import { collapseDevelopmentBadge } from '../e2e/helpers/development-chrome';

/** Collapses the development-only overlay so it never counts as page content (shared by the acceptance specs). */
export function collapseDevelopmentChrome(page: Page) {
  return collapseDevelopmentBadge(page);
}
