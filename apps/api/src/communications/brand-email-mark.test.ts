import { describe, expect, it } from 'vitest';
import { renderPasswordResetEmail, renderPasswordChangedEmail, renderEmailVerificationEmail } from '../auth/auth-emails';
import { renderRecoveryNotice } from '../customer-auth/customer-recovery-delivery';

describe('GLOBAL-LOGO: approved email branding', () => {
  it('uses a common non-personal PNG and preserves actionable text and links', () => {
    const reset = 'https://echo-grid.uk/reset-password?token=synthetic-check';
    const verification = 'https://echo-grid.uk/verify-email?token=synthetic-email-check';
    const resetEmail = renderPasswordResetEmail('Test Customer', reset);
    expect(resetEmail.html).toContain(`href="${reset}"`);
    for (const message of [
      resetEmail, renderPasswordChangedEmail('Test Customer'),
      renderEmailVerificationEmail('Test Customer', verification), renderRecoveryNotice('completed', {}),
    ]) {
      expect(message.subject).toContain('Tentaship');
      expect(message.html.match(/<img src="([^"]+)"/)?.[1]).toBe('https://echo-grid.uk/icon');
      expect(message.html).toContain('alt=""');
    }
  });
});
