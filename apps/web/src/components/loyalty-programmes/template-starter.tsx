'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { createFromTemplateAction, type TemplateFormState } from '@/lib/actions/programme-templates';
import type { ProgrammeTemplateDto } from '@/lib/programme-templates';

function TemplateCard({ template, rewards }: { template: ProgrammeTemplateDto; rewards: { id: string; name: string }[] }) {
  const t = useTranslations('loyalty.programmes.templates');
  const [state, action, pending] = useActionState<TemplateFormState, FormData>(createFromTemplateAction, {});
  const fields = [...template.requiredInputs, ...template.overridable.filter((f) => !template.requiredInputs.includes(f))];
  return (
    <Card data-testid={`template-${template.id}`}>
      <CardHeader>
        <CardTitle>{t(`items.${template.id}.name`)}</CardTitle>
        <CardDescription>{t(`items.${template.id}.summary`)}</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} className="flex flex-col gap-3">
          <input type="hidden" name="templateId" value={template.id} />
          {fields.map((name) => {
            const required = template.requiredInputs.includes(name);
            const id = `${template.id}-${name}`;
            return (
              <div key={name} className="flex flex-col gap-1">
                <Label htmlFor={id}>{t(`fields.${name}`)}{required ? ` (${t('required')})` : ''}</Label>
                {name === 'rewardId' ? (
                  <Select id={id} name={name} required defaultValue="">
                    <option value="" disabled>{t('chooseReward')}</option>
                    {rewards.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </Select>
                ) : (
                  <Input id={id} name={name} inputMode="decimal" required={required} placeholder={template.suggested[name] !== undefined ? String(template.suggested[name]) : ''} />
                )}
              </div>
            );
          })}
          <Button type="submit" disabled={pending}>{t('create')}</Button>
          <p role="status" aria-live="polite" className="text-sm text-danger">{state.errorCode ? t(`errors.${state.errorCode}`) : null}</p>
        </form>
      </CardContent>
    </Card>
  );
}

/** Starter templates. Choosing one creates a DRAFT only; the owner reviews it in the normal form and activates it explicitly. */
export function TemplateStarter({ templates, rewards }: { templates: ProgrammeTemplateDto[]; rewards: { id: string; name: string }[] }) {
  const t = useTranslations('loyalty.programmes.templates');
  if (templates.length === 0) return null;
  return (
    <section aria-labelledby="templates-title" className="flex flex-col gap-3">
      <h2 id="templates-title" className="font-semibold">{t('title')}</h2>
      <p className="text-sm text-neutral-600">{t('body')}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {templates.map((template) => <TemplateCard key={template.id} template={template} rewards={rewards} />)}
      </div>
    </section>
  );
}
