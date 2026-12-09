/**
 * W4 stack only. The disposable API enforces its global per-address floor (300 requests per 60 s) and every browser in
 * this suite reaches it from one address, so a test that starts right after a heavy one (a signup journey sends about
 * 150 API requests) can be answered with 429 for reasons unrelated to what it verifies. local-proxy.mjs counts what it
 * forwarded in the last 60 s; this waits until that count leaves room for the heaviest test. No limit is raised, skipped
 * or bypassed: the production limiter is exercised exactly as before.
 */
const PROXY = 'http://127.0.0.1:8788/__w4/budget';
/** Heaviest single test is about 150 requests; the floor is 300. */
export const MAX_RECENT_REQUESTS = 120;
const POLL_MS = 1_000;
const GIVE_UP_MS = 75_000;

export async function settleApiBudget(): Promise<void> {
  const deadline = Date.now() + GIVE_UP_MS;
  for (;;) {
    const body = (await (await fetch(PROXY)).json()) as { recent: number };
    if (body.recent <= MAX_RECENT_REQUESTS || Date.now() >= deadline) return;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}
