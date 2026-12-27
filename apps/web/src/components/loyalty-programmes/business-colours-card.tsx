'use client';

import { useActionState, useState } from 'react';
import { useTranslations } from 'next-intl';
import { colourContrast, STARTER_MIN_ACCENT_CONTRAST, STARTER_MIN_TEXT_CONTRAST, STARTER_PALETTES } from '@echo-grid-feedback/shared-types';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from '@/components/ui';
import { saveBusinessColoursAction, type BusinessColoursState } from '@/lib/actions/business-colours';

export interface BusinessColours { primaryColor: string | null; secondaryColor: string | null; accentColor: string | null }

/**
 * D12-MASTER-R02A (PROF-01): business-level brand colours with the same contrast rules and a live preview. Programme identity starts from these and may
 * override them per programme. Uses the shared design system only; a read-only user sees the saved colours without the save control.
 */
export function BusinessColoursCard({ initial, canEdit }: { initial: BusinessColours; canEdit: boolean }) {
  const t = useTranslations('loyalty.starter.identity');
  const tb = useTranslations('loyalty.starter.identity.brand');
  const seed = STARTER_PALETTES[0];
  const [c, setC] = useState({ primaryColor: initial.primaryColor ?? seed.backgroundColor, secondaryColor: initial.secondaryColor ?? seed.textColor, accentColor: initial.accentColor ?? seed.accentColor });
  const [state, action, pending] = useActionState<BusinessColoursState, FormData>(saveBusinessColoursAction, {});
  const ok = colourContrast(c.secondaryColor, c.primaryColor) >= STARTER_MIN_TEXT_CONTRAST && colourContrast(c.accentColor, c.primaryColor) >= STARTER_MIN_ACCENT_CONTRAST;
  const fields = [['primaryColor', 'primary'], ['secondaryColor', 'secondary'], ['accentColor', 'accent']] as const;
  return (
    <Card data-testid="business-colours">
      <CardHeader>
        <CardTitle>{tb('title')}</CardTitle>
        <CardDescription>{tb('description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-3">
            {fields.map(([name, key]) => (
              <div key={name} className="flex min-w-0 flex-col gap-1">
                <Label htmlFor={`brand-${name}`}>{tb(key)}</Label>
                <Input id={`brand-${name}`} name={name} type="color" value={c[name]} disabled={!canEdit} onChange={(e) => setC((v) => ({ ...v, [name]: e.target.value }))} className="h-11" />
              </div>
            ))}
          </div>
          <div className="rounded-xl p-4 text-sm font-medium" style={{ backgroundColor: c.primaryColor, color: c.secondaryColor }} data-testid="business-colours-preview" aria-hidden>
            <span>{t('card.member')}</span> <span style={{ color: c.accentColor }}>●</span>
          </div>
          {!ok ? <p role="alert" className="text-sm text-danger" data-testid="business-colours-contrast">{t('contrast')}</p> : null}
          {state.status === 'saved' ? <p role="status" className="text-sm" data-testid="business-colours-saved">{tb('saved')}</p> : null}
          {state.status === 'error' ? <p role="alert" className="text-sm text-danger">{tb('error')}</p> : null}
          {canEdit ? <Button type="submit" disabled={!ok || pending} className="self-start">{tb('save')}</Button> : null}
        </form>
      </CardContent>
    </Card>
  );
}
