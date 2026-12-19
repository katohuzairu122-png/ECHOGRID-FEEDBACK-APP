import type { Page } from '@playwright/test';
import { collapseDevelopmentBadge } from '../e2e/helpers/development-chrome';

/** Collapses the development-only overlay so it never counts as page content (shared by the acceptance specs). */
export function collapseDevelopmentChrome(page: Page) {
  return collapseDevelopmentBadge(page);
}

/**
 * Navigates and returns only once the route rendered rather than its error view. The API enforces a real per-minute
 * request limit that is not relaxed for tests; a long run can reach it, which renders the error boundary. The window is
 * waited out and the route reloaded (three times at most) so an error view is never measured as if it were the page.
 */
/**
 * page.goto that survives a client redirect interrupting the navigation (Chromium reports ERR_ABORTED, Firefox NS_BINDING_ABORTED,
 * WebKit "interrupted"): the page then settles on the redirect target, so the navigation is retried a few times.
 */
export async function safeGoto(page: Page, route: string) {
  for (let i = 0; ; i++) {
    try {
      return await page.goto(route);
    } catch (error) {
      if (i >= 3 || !/ABORTED|interrupted|Navigation to .* is interrupted/i.test(String(error))) throw error;
      await page.waitForLoadState('load').catch(() => undefined);
      await page.waitForTimeout(500);
    }
  }
}

export async function gotoSettled(page: Page, route: string) {
  let response = await safeGoto(page, route);
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(400);
    const errored =
      (await page.locator('[data-testid="error-state"]').count()) +
      (await page.getByRole('heading', { name: /couldn.t confirm your access/i }).count());
    const shell = await page.locator('[data-testid="context-title"]').count();
    if (!errored && shell) return response;
    console.log(
      `[ux] ${route}: ${errored ? 'error view' : 'no shell'} (likely rate limited); waiting 35s, reload ${i + 1}`,
    );
    await page.waitForTimeout(35_000);
    response = await safeGoto(page, route);
  }
  return response;
}

/** Measures after any in-flight redirect (a route the account may not open redirects client-side) has settled. */
export async function measureSettled<T>(page: Page, run: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < 4; i++) {
    await page.waitForLoadState('load').catch(() => undefined);
    await page.waitForTimeout(600);
    try {
      return await run();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}
