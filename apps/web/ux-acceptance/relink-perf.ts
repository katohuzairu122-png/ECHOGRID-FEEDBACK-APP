import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { expect, type Page } from '@playwright/test';
import { safeGoto } from './helpers';

/**
 * PERF-04: measured in the existing disposable UX browser suite.
 * Records only route templates, persona, viewport, readiness and aggregate
 * timings/counts. No request URLs, headers, cookies, bodies or principal IDs.
 * A wall-clock route sample is NOT a Web Vital or a proof of production speed.
 */
export interface RelinkSample {
  kind: 'authenticated-route-readiness';
  environment: 'disposable-local';
  role: 'owner' | 'manager' | 'staff' | 'platform-admin' | 'platform-support' | 'platform-billing';
  route: string;
  phase?: 'exploratory' | 'targeted-document';
  finalRoute: string;
  viewport: number;
  durationMs: number;
  ready: boolean;
  apiResponses: number;
  apiErrors: number;
  failedRequests: number;
  status: number | null;
  revision: string;
}

function safeRoute(route: string): string {
  // Only static known test routes; never serialize query strings or identifiers.
  return route.split('?')[0]!.split('#')[0]!;
}

function redactFinalRoute(pathname: string, requested: string): string {
  const route = safeRoute(pathname);
  return route === safeRoute(requested) || ['/dashboard', '/dashboard/loyalty/scan', '/login', '/platform'].includes(route)
    ? route : '[unexpected-route]';
}

export function beginRelinkProbe(
  page: Page,
  details: Pick<RelinkSample, 'role' | 'route' | 'viewport' | 'phase'>,
) {
  const started = performance.now();
  let apiResponses = 0;
  let apiErrors = 0;
  let failedRequests = 0;
  const onResponse = (response: import('@playwright/test').Response) => {
    // Do not record URLs, payloads, credentials, or identities.
    if (!new URL(response.url()).pathname.startsWith('/api/')) return;
    apiResponses++;
    if (response.status() >= 400) apiErrors++;
  };
  const onFailure = () => { failedRequests++; };
  page.on('response', onResponse);
  page.on('requestfailed', onFailure);
  return function finish(ready: boolean, status: number | null) {
    page.off('response', onResponse);
    page.off('requestfailed', onFailure);
    const sample: RelinkSample = {
      kind: 'authenticated-route-readiness',
      environment: 'disposable-local',
      role: details.role,
      route: safeRoute(details.route),
      phase: details.phase ?? 'exploratory',
      // Unexpected dynamic destinations can contain account identifiers. Retain
      // only the known test route or the known static redirect destinations.
      finalRoute: redactFinalRoute(new URL(page.url()).pathname, details.route),
      viewport: details.viewport,
      durationMs: Math.round((performance.now() - started) * 10) / 10,
      ready,
      apiResponses,
      apiErrors,
      failedRequests,
      status,
      revision: process.env.GITHUB_SHA?.match(/^[0-9a-f]{40}$/)?.[0] ?? 'local',
    };
    const out = process.env.UX_OUT ?? path.resolve(__dirname, '../test-results/ux');
    mkdirSync(out, { recursive: true });
    appendFileSync(path.join(out, 'relink-perf-04.ndjson'), JSON.stringify(sample) + '\n');
    return sample;
  };
}

/**
 * PERF-05 targeted document navigation. A visible generic shell alone is not
 * readiness; require the exact authorized destination and its content.
 * Record failed attempts before failing the test (never retry a failed sample).
 * safeGoto only handles navigation interrupted by a client redirect.
 */
export async function verifyFocusedRelink(
  page: Page,
  details: Pick<RelinkSample, 'role' | 'route' | 'viewport'>,
  expectedPath: string,
  readySelector: string,
) {
  const finish = beginRelinkProbe(page, { ...details, phase: 'targeted-document' });
  let ready = false;
  let status: number | null = null;
  try {
    const response = await safeGoto(page, details.route);
    status = response?.status() ?? null;
    if (status !== null) expect(status, 'document status').toBeLessThan(400);
    await expect.poll(() => new URL(page.url()).pathname.replace(/\/$/, ''), {
      timeout: 15_000,
      message: 'exact authorized readiness destination',
    }).toBe(expectedPath);
    await expect(page.getByTestId('context-title').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(readySelector)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('error-state')).toHaveCount(0);
    // The expected destination can itself fail or redirect while the shell appears.
    expect(new URL(page.url()).pathname.replace(/\/$/, '')).toBe(expectedPath);
    ready = true;
  } finally {
    finish(ready, status);
  }
}
