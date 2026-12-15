import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runPublicLocaleSmoke, verifyLocaleDocument } from './i18n-deployed-smoke.mjs';
import { SUPPORTED_LOCALES, INTENDED_UI_LOCALES, RTL_LOCALES } from '../../../packages/shared-types/src/locale-registry.ts';

const html = locale => '<html lang="' + locale + '" dir="' + (RTL_LOCALES.includes(locale) ? 'rtl' : 'ltr') + '"><body>Test</body></html>';
const response = (body, status = 200) => new globalThis.Response(body, { status, headers: { 'content-type': 'text/html' } });

test('staging probes all intended locales and invalid fallback with anonymous GET only', async () => {
  const seen = [];
  const result = await runPublicLocaleSmoke('staging', async (url, options) => {
    assert.ok(url.startsWith('https://echo-grid-feedback-web-staging.katohuzairu122.workers.dev/'));
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, undefined);
    const locale = options.headers.Cookie.split('=')[1];
    seen.push(locale);
    return response(html(SUPPORTED_LOCALES.includes(locale) ? locale : 'en'));
  });
  assert.equal(seen.length, INTENDED_UI_LOCALES.length * 2 + 1);
  assert.ok(INTENDED_UI_LOCALES.every(locale => seen.includes(locale)));
  assert.ok(seen.includes('invalid-locale'));
  assert.equal(result.publicSmokePassed, true);
  assert.equal(result.authenticatedAcceptanceVerified, false);
  assert.equal(result.deployedRevisionVerified, false);
  assert.equal(result.deploymentPerformed, false);
});
test('production is fixed to the public web origin', async () => {
  const result = await runPublicLocaleSmoke('production', async (url, options) => {
    assert.ok(url.startsWith('https://echo-grid.uk/'));
    const locale = options.headers.Cookie.split('=')[1];
    return response(html(SUPPORTED_LOCALES.includes(locale) ? locale : 'en'));
  });
  assert.equal(result.origin, 'https://echo-grid.uk');
});
test('rejects arbitrary hosts before network access', async () => {
  await assert.rejects(runPublicLocaleSmoke('https://other.example', () => { throw Error('Unexpected network'); }), /Only staging or production/);
});
test('rejects inactive locale leakage, wrong RTL and draft preview', () => {
  assert.throws(() => verifyLocaleDocument(html('ur'), 'en', false), /Unexpected document language/);
  assert.throws(() => verifyLocaleDocument('<html lang="ar" dir="ltr">', 'ar', true), /Unexpected document direction/);
  assert.throws(() => verifyLocaleDocument(html('en') + 'Local language preview. Drafts are not approved for release.', 'en', false), /Draft preview leaked/);
  assert.throws(() => verifyLocaleDocument('<body>no root</body>', 'en', false), /Missing HTML root/);
});
test('fails closed on HTTP errors', async () => {
  await assert.rejects(runPublicLocaleSmoke('staging', async () => response('Unavailable', 503)), /Non-200 status/);
});
test('fails closed on non-HTML', async () => {
  await assert.rejects(runPublicLocaleSmoke('staging', async () => new globalThis.Response('{}', { headers: { 'content-type': 'application/json' } })), /Expected HTML/);
});
