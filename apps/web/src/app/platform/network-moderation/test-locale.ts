import { createFormatter, createTranslator } from 'next-intl';
import commonEn from '../../../../messages/en/common.json';
import commonAr from '../../../../messages/ar/common.json';
import communityEn from '../../../../messages/en/businessCommunity.json';
import communityAr from '../../../../messages/ar/businessCommunity.json';
import platformEn from '../../../../messages/en/platform.json';
import platformAr from '../../../../messages/ar/platform.json';
import b2bEn from '../../../../messages/en/b2b.json';
import b2bAr from '../../../../messages/ar/b2b.json';

type ModerationNamespace = 'platform.communityModeration' | 'platform.nav' | 'platform.auditLog.filters' | 'b2b.moderation' | 'common.actions' | 'platform.verification' | 'businessCommunity.posts.reasons' | 'businessCommunity.posts.composer' | 'platform.legalAdmin';

export function moderationClientIntl(getLocale: () => string) {
  return { useTranslations: (namespace: ModerationNamespace) => translator(getLocale(), namespace) };
}

function translator(locale: string, namespace: ModerationNamespace) {
  return createTranslator({ locale, namespace, messages: locale === 'ar'
    ? { platform: platformAr, b2b: b2bAr, common: commonAr, businessCommunity: communityAr }
    : { platform: platformEn, b2b: b2bEn, common: commonEn, businessCommunity: communityEn } });
}

export function moderationIntl(getLocale: () => string) {
  return {
    getTranslations: async (namespace: ModerationNamespace) => {
      const locale = getLocale();
      return translator(locale, namespace);
    },
    getFormatter: async () => createFormatter({ locale: getLocale(), timeZone: 'UTC' }),
  };
}
