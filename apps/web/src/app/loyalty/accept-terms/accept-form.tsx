'use client';

import { useActionState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui';
import { AcceptanceFields } from '@/components/legal-center/acceptance-fields';
import { acceptLegalAction, type LegalAcceptanceActionState } from '@/lib/actions/legal-acceptance';
import type { AcceptanceRequirements } from '@/lib/legal/legal-acceptance';

const initial: LegalAcceptanceActionState = {};

export function AcceptTermsForm({ requirements, locale }: { requirements: AcceptanceRequirements; locale: string }) {
  const t = useTranslations('legal.acceptance');
  const router = useRouter();
  const [state, action, pending] = useActionState(acceptLegalAction, initial);
  useEffect(() => { if (state.error === 'stale') router.refresh(); }, [state.error, router]);
  return (
    <form action={action} className="flex flex-col gap-4">
      <AcceptanceFields requirements={requirements} locale={locale} />
      {state.error ? <p role="alert" className="text-sm text-danger">{t(`errors.${state.error}`)}</p> : null}
      <Button type="submit" disabled={pending} className="w-full">{pending ? t('reaccept.pending') : t('reaccept.submit')}</Button>
    </form>
  );
}
