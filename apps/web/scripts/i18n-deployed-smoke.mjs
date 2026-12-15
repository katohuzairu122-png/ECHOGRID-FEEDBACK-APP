// Read-only deployed public locale smoke. Not authenticated or deployment provenance evidence.
import { pathToFileURL } from 'node:url';
import { INTENDED_UI_LOCALES, SUPPORTED_LOCALES, RTL_LOCALES } from '../../../packages/shared-types/src/locale-registry.ts';

const origins = Object.freeze({
  staging: 'https://echo-grid-feedback-web-staging.katohuzairu122.workers.dev',
  production: 'https://echo-grid.uk',
});
const assert = (condition, message) => { if (!condition) throw new Error(message); };

function htmlAttribute(tag, attribute) {
  return tag.match(new RegExp('\\s' + attribute + '=["\\\']([^"\\\']+)["\\\']', 'i'))?.[1];
}

export function verifyLocaleDocument(html, expected, rtl) {
  const tag = html.match(/<html\b[^>]*>/i)?.[0];
  assert(tag, 'Missing HTML root');
  assert(htmlAttribute(tag, 'lang') === expected, 'Unexpected document language: expected ' + expected);
  assert(htmlAttribute(tag, 'dir') === (rtl ? 'rtl' : 'ltr'), 'Unexpected document direction: ' + expected);
  assert(!html.includes('Local language preview. Drafts are not approved for release.'), 'Draft preview leaked into deployed response');
}

export async function runPublicLocaleSmoke(environment, request = globalThis.fetch) {
  assert(Object.hasOwn(origins, environment), 'Only staging or production is permitted');
  const origin = origins[environment];
  const results = [];
  // A new anonymous request per locale; never send authentication, submit forms or follow redirects.
  const probes = [...INTENDED_UI_LOCALES, 'invalid-locale'];
  for (const requested of probes) {
    const expected = SUPPORTED_LOCALES.includes(requested) ? requested : 'en';
    const routes = requested === 'invalid-locale' ? ['/'] : ['/', '/login'];
    for (const route of routes) {
      const response = await request(origin + route, {
        method: 'GET', redirect: 'error', cache: 'no-store',
        headers: { Cookie: 'ff_locale=' + requested, Accept: 'text/html' },
        signal: globalThis.AbortSignal.timeout(20_000),
      });
      assert(response.status === 200, 'Non-200 status: ' + route + ' ' + response.status);
      assert(response.headers.get('content-type')?.includes('text/html'), 'Expected HTML: ' + route);
      verifyLocaleDocument(await response.text(), expected, RTL_LOCALES.includes(expected));
      results.push({ route, requested, expected, passed: true });
    }
  }
  return { environment, origin, expectedActiveLocales: [...SUPPORTED_LOCALES], results, publicSmokePassed: true, authenticatedAcceptanceVerified: false, deployedRevisionVerified: false, deploymentPerformed: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    assert(process.argv.length === 3, 'Usage: node --experimental-strip-types i18n-deployed-smoke.mjs staging|production');
    const report = await runPublicLocaleSmoke(process.argv[2]);
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } catch (error) {
    console.error('Deployed public locale smoke failed: ' + error.message);
    process.exitCode = 1;
  }
}
