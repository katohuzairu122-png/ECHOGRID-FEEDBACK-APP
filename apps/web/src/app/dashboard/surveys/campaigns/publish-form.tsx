'use client';

import { useActionState, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button, Card, CardContent, Input, Label, Select } from '@/components/ui';
import { publishCampaignAction, type TcsaPublishState } from '@/lib/actions/tcsa';
import { PUBLISHABLE_TEMPLATES, TEMPLATE_RULES, type PublishableTemplate } from '@/lib/tcsa-types';

/** Publish a member campaign. The merchant funds 100% of the reward; Tentaship assumes no liability. The API re-checks plan, quota and tenant on every submit. */
export function PublishForm({ currency, surveys }: { currency: string; surveys: { id: string; name: string }[] }) {
  const t = useTranslations('dashboard.campaigns');
  const router = useRouter();
  const [state, action, pending] = useActionState<TcsaPublishState, FormData>(publishCampaignAction, {});
  const [template, setTemplate] = useState<PublishableTemplate>('referral');
  useEffect(() => { if (state.ok) router.refresh(); }, [state.ok, router]);
  const kinds = TEMPLATE_RULES[template];
  return (
    <Card>
      <CardContent className="py-5">
        <form action={action} className="grid gap-4 sm:grid-cols-2" aria-label={t('form.title')}>
          <h2 className="text-base font-semibold text-neutral-900 sm:col-span-2">{t('form.title')}</h2>
          <p className="text-sm text-neutral-600 sm:col-span-2">{t('form.fundingNote')}</p>
          <div className="flex flex-col gap-1 sm:col-span-2">
            <Label htmlFor="tcsa-template">{t('form.template')}</Label>
            <Select id="tcsa-template" name="template" value={template} onChange={(e) => setTemplate(e.target.value as PublishableTemplate)}>
              {PUBLISHABLE_TEMPLATES.map((id) => <option key={id} value={id}>{t(`templates.${id}`)}</option>)}
            </Select>
          </div>
          {kinds.includes('survey') ? (
            <div className="flex flex-col gap-1 sm:col-span-2">
              <Label htmlFor="tcsa-survey">{t('form.survey')}</Label>
              <Select id="tcsa-survey" name="surveyId" required defaultValue="">
                <option value="" disabled>{t('form.surveyPick')}</option>
                {surveys.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
              {surveys.length === 0 ? <p className="text-xs text-neutral-600">{t('form.noSurveys')}</p> : null}
            </div>
          ) : null}
          {kinds.map((k) => (
            <div key={k} className="flex flex-col gap-1">
              <Label htmlFor={`tcsa-count-${k}`}>{t(`form.count.${k}`)}</Label>
              <Input id={`tcsa-count-${k}`} name={`count_${k}`} type="number" inputMode="numeric" min={1} max={1000} defaultValue={1} required />
            </div>
          ))}
          {kinds.includes('purchase') ? (
            <div className="flex flex-col gap-1">
              <Label htmlFor="tcsa-minspend">{t('form.minSpend', { currency })}</Label>
              <Input id="tcsa-minspend" name="minSpend" inputMode="decimal" placeholder="0" />
            </div>
          ) : null}
          <div className="flex flex-col gap-1">
            <Label htmlFor="tcsa-reward">{t('form.reward', { currency })}</Label>
            <Input id="tcsa-reward" name="reward" inputMode="decimal" required />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="tcsa-minredeem">{t('form.minRedeem', { currency })}</Label>
            <Input id="tcsa-minredeem" name="minRedeem" inputMode="decimal" placeholder="0" />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="tcsa-quantity">{t('form.quantity')}</Label>
            <Input id="tcsa-quantity" name="quantity" type="number" inputMode="numeric" min={1} defaultValue={100} required />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="tcsa-maxheld">{t('form.maxHeld')}</Label>
            <Input id="tcsa-maxheld" name="maxHeld" type="number" inputMode="numeric" min={1} max={100} defaultValue={1} required />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="tcsa-starts">{t('form.starts')}</Label>
            <Input id="tcsa-starts" name="starts" type="datetime-local" required />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="tcsa-ends">{t('form.ends')}</Label>
            <Input id="tcsa-ends" name="ends" type="datetime-local" required />
          </div>
          <div className="flex flex-col gap-2 sm:col-span-2">
            <Button type="submit" disabled={pending} className="min-h-11 self-start">{pending ? t('form.publishing') : t('form.publish')}</Button>
            {state.ok ? <p role="status" className="text-sm text-green-800">{t('form.published')}</p> : null}
            {state.error ? <p role="alert" className="text-sm text-red-700">{t(`errors.${state.error}`)}</p> : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
