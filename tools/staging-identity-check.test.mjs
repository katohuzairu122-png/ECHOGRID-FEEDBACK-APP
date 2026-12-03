import test from 'node:test';
import assert from 'node:assert/strict';
import { checkHost, STAGING_HOSTS } from './staging-identity-check.mjs';
const mk = (h, db = 'neondb') => `postgres://u:p@${h}/${db}?sslmode=require`;
test('accepts only the staging endpoints on neondb', () => {
  for (const h of STAGING_HOSTS) assert.equal(checkHost(mk(h)).ok, true);
  assert.equal(checkHost(mk(STAGING_HOSTS[0], 'other')).ok, false);
});
test('rejects other hosts and garbage (fail closed)', () => {
  assert.equal(checkHost(mk('ep-other-x.c-10.us-east-1.aws.neon.tech')).ok, false);
  assert.equal(checkHost(mk('localhost')).ok, false);
  assert.equal(checkHost('').ok, false);
  assert.equal(checkHost('not a url').ok, false);
});
