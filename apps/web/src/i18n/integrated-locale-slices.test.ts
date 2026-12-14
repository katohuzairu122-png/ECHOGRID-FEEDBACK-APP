import { BATCH_2_DRAFT_LOCALES, SUPPORTED_LOCALES } from '@echo-grid-feedback/shared-types';
import { describe, expect, it } from 'vitest';
import { createBranchQrTranslator } from './branch-qr';
import { loadMessages } from './load-messages';

describe('integrated runtime and offline catalogue ownership', () => {
  it.each(BATCH_2_DRAFT_LOCALES)(
    '%s renders branch QR controls and staff operational labels without translating governing copy',
    async (locale) => {
      const english = await loadMessages('en');
      const preview = await loadMessages(locale, true);
      const activeGate = await loadMessages(locale);
      const englishQr = createBranchQrTranslator('en', english);
      const previewQr = createBranchQrTranslator(locale, preview);
      expect(previewQr('feedback')).not.toBe(englishQr('feedback'));
      expect(previewQr('survey', { name: 'Fixture survey' })).toContain('Fixture survey');
      expect(preview).toHaveProperty('platform.legalAdmin.registryLoadError', expect.any(String));
      expect(preview).not.toHaveProperty(
        'platform.legalAdmin.registryLoadError',
        (english.platform as { legalAdmin: { registryLoadError: string } }).legalAdmin.registryLoadError,
      );
      expect(preview.legal).toEqual(english.legal);
      expect(preview).toHaveProperty('auth.signup.acceptTermsPrefix', 'I agree to the');
      expect(activeGate).toEqual(SUPPORTED_LOCALES.includes(locale) ? preview : english);
    },
  );
});
