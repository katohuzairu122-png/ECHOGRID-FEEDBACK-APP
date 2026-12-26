import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import type { Page } from '@playwright/test';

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

export function beginRelinkProbe(
  page: Page,
  details: Pick<RelinkSample, 'role' | 'route' | 'viewport'>,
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
      finalRoute: safeRoute(new URL(page.url()).pathname),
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
