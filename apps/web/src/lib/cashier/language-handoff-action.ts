'use server';

import { localeSchema } from '@echo-grid-feedback/shared-types';
import { setLanguageAction } from '@/lib/actions/language';
import { canOfferCashierLanguage } from './language-handoff-server';

export async function acceptCashierLanguageOffer(candidate: string): Promise<boolean> {
  const locale = localeSchema.safeParse(candidate);
  if (!locale.success || !(await canOfferCashierLanguage())) return false;
  // Browser-only: the existing action writes the host-only ff_locale cookie
  // and must never update a customer account or business language.
  return (await setLanguageAction(locale.data, true)).ok;
}
