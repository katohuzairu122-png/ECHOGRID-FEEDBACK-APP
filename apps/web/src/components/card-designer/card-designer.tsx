'use client';

import { useActionState, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { cardDesignAction, type CardDesignState } from '@/lib/actions/card-designs';
import { uploadCardAssetAction, type CardAssetDto, type CardAssetState } from '@/lib/actions/card-assets';
import { ASSET_SLOTS, CARD_LAYOUTS, CARD_TYPOGRAPHY, PROGRESS_STYLES, STAMP_ICONS, type AssetSlot, type CardDesignValues } from '@/lib/card-designs';
import { type StampCardState } from '@echo-grid-feedback/shared-types';
import { LoyaltyCardFace } from '@/components/loyalty-card/loyalty-card-face';

const SAMPLE_THRESHOLD = 8;
const sampleStamps = (state: StampCardState) => (state === 'new' || state === 'redeemed' ? 0 : state === 'reward_ready' ? SAMPLE_THRESHOLD : 5);

export interface StarterOption { id: string; style: string; design: Partial<CardDesignValues> }

interface Props {
  /** Five editable starting looks for this programme's type (GET /loyalty-card-designs/starters). Picking one only fills the form; nothing is saved until Save. */
  starters?: StarterOption[] | undefined;
  programmeId: string;
  designId?: string | undefined;
  publishedId?: string | undefined;
  initial: CardDesignValues;
  /** The business's ready images, or null when image upload is not available. */
  assets?: CardAssetDto[] | null | undefined;
}

/** Live preview is presentation only (colours, layout). Whether a design is allowed is decided by the API on save, preview-check and publish. */
export function CardDesigner({ programmeId, designId, publishedId, initial, starters = [], assets = null }: Props) {
  const t = useTranslations('loyalty.cardDesigner');
  const [values, setValues] = useState<CardDesignValues>(initial);
  const [state, action, pending] = useActionState<CardDesignState, FormData>(cardDesignAction, {});
  const [previewState, setPreviewState] = useState<StampCardState>('in_progress');
  const set = <K extends keyof CardDesignValues>(key: K, value: CardDesignValues[K]) => setValues((v) => ({ ...v, [key]: value }));
  const activeId = state.designId ?? designId;
  const [library, setLibrary] = useState<CardAssetDto[]>(assets ?? []);
  const [upload, uploadAction, uploading] = useActionState<CardAssetState, FormData>(uploadCardAssetAction, {});
  // A freshly uploaded image joins the library and is selected for the slot that takes its kind.
  useEffect(() => {
    const a = upload.asset;
    if (!a) return;
    setLibrary((l) => (l.some((x) => x.id === a.id) ? l : [a, ...l]));
    const slots = (Object.keys(ASSET_SLOTS) as AssetSlot[]).filter((k) => ASSET_SLOTS[k] === a.kind);
    // A stamp image fills the earned slot first, then the unearned one.
    setValues((v) => {
      const slot = slots.find((k) => !v[k]) ?? slots[0];
      return slot ? { ...v, [slot]: a.id } : v;
    });
  }, [upload.asset]);
  const preview = (slot: AssetSlot) => (values[slot] ? `/dashboard/loyalty/card/asset/${values[slot]}` : undefined);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {starters.length > 0 ? (
        <section className="flex flex-col gap-2 lg:col-span-2" aria-labelledby="starters-title">
          <h2 id="starters-title" className="text-sm font-semibold text-neutral-800">{t('starters.title')}</h2>
          <p className="text-xs text-neutral-500">{t('starters.hint')}</p>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {starters.map((st) => (
              <li key={st.id}>
                <button
                  type="button"
                  onClick={() => setValues((v) => ({ ...v, ...st.design }))}
                  className="flex w-full flex-col gap-2 rounded-xl border border-neutral-200 p-2 text-start transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline focus-visible:outline-2"
                  aria-label={t('starters.use', { style: t(`starters.styles.${st.style}`) })}
                >
                  <span className="block h-14 rounded-lg p-2 text-xs font-semibold" style={{ backgroundColor: st.design.backgroundColor, color: st.design.textColor }} aria-hidden="true">
                    {st.design.programmeName}
                    <span className="mt-1 block h-2 rounded-full" style={{ backgroundColor: st.design.accentColor }} />
                  </span>
                  <span className="text-xs text-neutral-700">{t(`starters.styles.${st.style}`)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <form action={action} className="flex flex-col gap-4" aria-label={t('formLabel')}>
        <input type="hidden" name="programmeId" value={programmeId} />
        <input type="hidden" name="designId" value={activeId ?? ''} />
        <div className="flex flex-col gap-1">
          <Label htmlFor="programmeName">{t('fields.name')}</Label>
          <Input id="programmeName" name="programmeName" maxLength={40} required value={values.programmeName} onChange={(e) => set('programmeName', e.target.value)} />
        </div>
        <div className="grid grid-cols-3 gap-3">
          {(['backgroundColor', 'textColor', 'accentColor'] as const).map((key) => (
            <div key={key} className="flex flex-col gap-1">
              <Label htmlFor={key}>{t(`fields.${key}`)}</Label>
              <Input id={key} name={key} type="color" value={values[key]} onChange={(e) => set(key, e.target.value)} className="p-1" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="stampIcon">{t('fields.stampIcon')}</Label>
            <Select id="stampIcon" name="stampIcon" value={values.stampIcon} onChange={(e) => set('stampIcon', e.target.value as CardDesignValues['stampIcon'])}>
              {STAMP_ICONS.map((i) => <option key={i} value={i}>{t(`icons.${i}`)}</option>)}
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="progressStyle">{t('fields.progressStyle')}</Label>
            <Select id="progressStyle" name="progressStyle" value={values.progressStyle} onChange={(e) => set('progressStyle', e.target.value as CardDesignValues['progressStyle'])}>
              {PROGRESS_STYLES.map((s) => <option key={s} value={s}>{t(`styles.${s}`)}</option>)}
            </Select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="layout">{t('fields.layout')}</Label>
            <Select id="layout" name="layout" value={values.layout} onChange={(e) => set('layout', e.target.value as CardDesignValues['layout'])}>
              {CARD_LAYOUTS.map((l) => <option key={l} value={l}>{t(`layouts.${l}`)}</option>)}
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="typography">{t('fields.typography')}</Label>
            <Select id="typography" name="typography" value={values.typography} onChange={(e) => set('typography', e.target.value as CardDesignValues['typography'])}>
              {CARD_TYPOGRAPHY.map((f) => <option key={f} value={f}>{t(`typography.${f}`)}</option>)}
            </Select>
          </div>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">{t('fields.show')}</legend>
          {(['showTier', 'showRewardAvailability', 'showQr'] as const).map((key) => (
            <label key={key} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name={key} checked={values[key]} onChange={(e) => set(key, e.target.checked)} />
              {t(`fields.${key}`)}
            </label>
          ))}
        </fieldset>
        {assets !== null ? (
          <fieldset className="flex flex-col gap-3" data-testid="asset-pickers">
            <legend className="text-sm font-medium">{t('assets.title')}</legend>
            <p className="text-xs text-neutral-500">{t('assets.hint')}</p>
            {(Object.keys(ASSET_SLOTS) as AssetSlot[]).map((slot) => (
              <div key={slot} className="flex flex-col gap-1">
                <Label htmlFor={slot}>{t(`assets.slots.${slot}`)}</Label>
                <Select id={slot} name={slot} value={values[slot] ?? ''} onChange={(e) => set(slot, e.target.value || undefined)}>
                  <option value="">{t('assets.none')}</option>
                  {library.filter((a) => a.kind === ASSET_SLOTS[slot]).map((a) => <option key={a.id} value={a.id}>{t('assets.option', { kind: t(`assets.kinds.${a.kind}`), width: a.width, height: a.height })}</option>)}
                </Select>
              </div>
            ))}
            <p className="text-xs text-neutral-500" data-testid="stamp-hint">{t('assets.stampHint')}</p>
          </fieldset>
        ) : (
          <p className="text-xs text-neutral-500" data-testid="assets-unavailable">{t('assets.unavailable')}</p>
        )}
        <div className="flex flex-col gap-1">
          <Label htmlFor="termsText">{t('fields.terms')}</Label>
          <Textarea id="termsText" name="termsText" maxLength={600} value={values.termsText} onChange={(e) => set('termsText', e.target.value)} />
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="submit" name="intent" value="preview" variant="secondary" disabled={pending}>{t('actions.check')}</Button>
          <Button type="submit" name="intent" value="save" disabled={pending}>{t('actions.save')}</Button>
        </div>

        {activeId ? (
          <div className="flex flex-col gap-2 rounded-md border p-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="confirm" value="yes" />
              {t('confirm')}
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" name="intent" value="publish" disabled={pending}>{t('actions.publish')}</Button>
              {publishedId ? <Button type="submit" name="intent" value="archive" variant="secondary" disabled={pending} formAction={(fd) => { fd.set('designId', publishedId); return action(fd); }}>{t('actions.archive')}</Button> : null}
            </div>
          </div>
        ) : null}

        <div role="status" aria-live="polite" className="text-sm">
          {state.errorCode ? <p className="text-danger">{t(`errors.${state.errorCode}`)}{state.errorCode === 'INVALID' && state.detail ? ` ${state.detail}` : ''}</p> : null}
          {state.saved ? <p>{t(`saved.${state.saved}`)}</p> : null}
          {state.contrast ? <p>{t('contrast', { text: state.contrast.text, accent: state.contrast.accent })}</p> : null}
        </div>
      </form>

      <div aria-label={t('previewLabel')} role="group" className="flex flex-col gap-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor="previewState">{t('fields.previewState')}</Label>
          <Select id="previewState" value={previewState} onChange={(e) => setPreviewState(e.target.value as StampCardState)}>
            {(['new', 'in_progress', 'reward_ready', 'redeemed'] as const).map((st) => <option key={st} value={st}>{t(`previewStates.${st}`)}</option>)}
          </Select>
        </div>
        <div data-testid="card-preview" style={{ backgroundColor: values.backgroundColor }} className="rounded-2xl">
          <LoyaltyCardFace
            sample
            images={{ logo: preview('logoAssetId'), background: preview('backgroundAssetId'), product: preview('productAssetId'), earnedStamp: preview('earnedStampAssetId'), unearnedStamp: preview('unearnedStampAssetId') }}
            design={{ ...values, programmeName: values.programmeName || t('previewName') }}
            state={previewState}
            stamps={sampleStamps(previewState)}
            threshold={SAMPLE_THRESHOLD}
            labels={{ count: t('previewCount', { stamps: sampleStamps(previewState), threshold: SAMPLE_THRESHOLD }), reward: t('previewRewardSample'), state: t(`stateLabels.${previewState}`), poweredBy: t('poweredBy'), qr: t('previewQr') }}
          />
        </div>
        <p className="text-xs text-neutral-500">{t('previewNote')}</p>
      </div>
      {assets !== null ? (
        <form action={uploadAction} className="flex flex-col gap-2 rounded-md border p-3 lg:col-span-2" aria-label={t('assets.upload')} data-testid="asset-upload">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="uploadKind">{t('assets.uploadKind')}</Label>
              <Select id="uploadKind" name="kind" defaultValue="card_logo">
                {Object.values(ASSET_SLOTS).map((k) => <option key={k} value={k}>{t(`assets.kinds.${k}`)}</option>)}
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="uploadFile">{t('assets.uploadFile')}</Label>
              <Input id="uploadFile" name="file" type="file" accept="image/png,image/jpeg,image/webp" />
            </div>
          </div>
          <div><Button type="submit" variant="secondary" disabled={uploading}>{t('assets.upload')}</Button></div>
          <div role="status" aria-live="polite" className="text-sm">
            {upload.errorCode ? <p className="text-danger">{t(`assets.errors.${upload.errorCode}`)}</p> : null}
            {upload.asset ? <p>{t('assets.uploaded')}</p> : null}
          </div>
        </form>
      ) : null}
    </div>
  );
}
