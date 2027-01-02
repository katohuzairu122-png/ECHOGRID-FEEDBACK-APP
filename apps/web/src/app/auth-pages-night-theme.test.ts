import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * STG-REPAIR-03 (OD-31): /signup, /forgot-password and /reset-password hard-code light Tailwind scales (bg-neutral-50, text-neutral-*).
 * The approved Night tokens re-point those scales inside any element carrying data-ws-root (app/globals.css, html[data-theme='dark']),
 * so each page's <main> must carry it. Day is unchanged: html[data-theme='light'] [data-ws-root] restores the light token set.
 */
const PAGES = [
  'signup/page.tsx', 'signup/signup-form.tsx', 'forgot-password/page.tsx', 'reset-password/page.tsx',
  // ENV/UX (Owner report 2027-01-02): the email-verification and other sign-in-adjacent pages also follow Day/Night.
  'verify-email/page.tsx', 'staff-invitation/page.tsx', 'account/choose/page.tsx', 'account/recovery/recovery-form.tsx',
  'loyalty/signup/verify/signup-verify-form.tsx', 'loyalty/signup/signup-request-form.tsx', 'loyalty/join/page.tsx', 'appeal-access/page.tsx',
];
const css = readFileSync(join(__dirname, 'globals.css'), 'utf8');

describe('STG-REPAIR-03 auth pages follow the Day/Night choice', () => {
  for (const page of PAGES) {
    it(`${page}: <main> is a themed scope`, () => {
      const source = readFileSync(join(__dirname, page), 'utf8');
      expect(source).toMatch(/<main data-ws-root=""/);
      expect(source).not.toMatch(/<main className=/);
    });
  }
  it('globals.css re-points the neutral scale for data-ws-root in Night and restores it in Day', () => {
    expect(css).toMatch(/html\[data-theme='dark'\] \[data-ws-root\]/);
    expect(css).toMatch(/html\[data-theme='light'\] \[data-ws-root\]/);
    expect(css).toMatch(/--color-neutral-50: #0a2a3c/);
  });
});
