'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { SUPPORTED_LOCALES } from '@echo-grid-feedback/shared-types';
import { correctCustomerLanguageAction, type LanguageCorrectionState } from '@/lib/actions/platform-customers';
import { Button, Label, Select, Textarea } from '@/components/ui';

const initialState: LanguageCorrectionState = {};

/** Only mounted for administrators; the API enforces the role again and writes an audit entry with the reason. */
export function LanguageCorrectionForm({ customerId, current }: { customerId: string; current: string | null }) {
  const t = useTranslations('platform.console.customer.languageForm');
  const [state, action, pending] = useActionState(correctCustomerLanguageAction.bind(null, customerId), initialState);
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="locale">{t('localeLabel')}</Label>
        <Select id="locale" name="locale" defaultValue={current ?? 'en'} required>
          {SUPPORTED_LOCALES.map((l) => <option key={l} value={l}>{l}</option>)}
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="language-reason">{t('reasonLabel')}</Label>
        <Textarea id="language-reason" name="reason" required minLength={5} maxLength={300} />
      </div>
      {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      {state.success && <p role="status" className="text-sm text-success">{t('success')}</p>}
      <Button type="submit" disabled={pending} className="self-start">{pending ? t('saving') : t('submit')}</Button>
    </form>
  );
}
