'use client';

import { useActionState, useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { QUALITY_DESCRIPTION_MAX, QUALITY_REPORT_CATEGORIES, QUALITY_CONFIDENTIAL_CATEGORY, type QualityDeviceCategory } from '@echo-grid-feedback/shared-types';
import { Button, Select, Textarea } from '@/components/ui';
import type { QualityReportState } from '@/lib/actions/quality-report';
import { cashierSubmitQualityReportAction } from '@/lib/cashier/quality-report-action';
import styles from './cashier-task.module.css';

const INITIAL: QualityReportState = {};
const CATEGORIES = QUALITY_REPORT_CATEGORIES.filter((c) => c !== QUALITY_CONFIDENTIAL_CATEGORY);

function detectDevice(): QualityDeviceCategory {
  try {
    if (window.matchMedia('(display-mode: standalone)').matches) return 'installed_app';
    const w = window.innerWidth;
    return w < 640 ? 'phone' : w < 1024 ? 'tablet' : 'desktop';
  } catch { return 'unknown'; }
}

/**
 * QUALITY-01 batch 5: report a problem from the cashier Account screen only (never on Serve or Redeem, so it can never interrupt a transaction). It is an
 * inline card, not a floating panel. Wording reuses the shared `common.reportIssue` strings. Controlled fields plus a remount key, with the status region
 * outside the remounted form (React 19 resets uncontrolled fields after an action). The confidential category is not offered here at all.
 */
export function CashierReportIssue() {
  const t = useTranslations('common.reportIssue');
  const id = useId();
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [device, setDevice] = useState<QualityDeviceCategory>('unknown');
  const [epoch, setEpoch] = useState(0);
  const [state, action, pending] = useActionState(cashierSubmitQualityReportAction, INITIAL);

  useEffect(() => { setDevice(detectDevice()); }, []);
  useEffect(() => {
    if (state.ok) { setCategory(''); setDescription(''); }
    setEpoch((n) => n + 1);
  }, [state]);

  const message = state.ok === 'sent' ? t('success') : state.ok === 'duplicate' ? t('duplicate')
    : state.error === 'invalid' || state.error === 'confidential' ? t('invalid') : state.error === 'limit' ? t('limit') : state.error === 'unavailable' ? t('unavailable') : null;

  return (
    <section className={styles.panel} aria-labelledby={`${id}-title`} data-testid="cashier-report-issue">
      <h2 className={styles.panelHeading} id={`${id}-title`}><span>{t('title')}</span></h2>
      <p className={styles.muted}>{t('intro')}</p>
      <form key={epoch} action={action} className="mt-3 space-y-3">
        <input type="hidden" name="deviceCategory" value={device} />
        <div>
          <label htmlFor={`${id}-category`} className="mb-1 block text-sm font-medium">{t('categoryLabel')}</label>
          <Select id={`${id}-category`} name="category" value={category} required onChange={(e) => setCategory(e.target.value)}>
            <option value="" disabled>{t('categoryLabel')}</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{t(`categories.${c}`)}</option>)}
          </Select>
        </div>
        <div>
          <label htmlFor={`${id}-description`} className="mb-1 block text-sm font-medium">{t('descriptionLabel')}</label>
          <Textarea id={`${id}-description`} name="description" value={description} required minLength={5} maxLength={QUALITY_DESCRIPTION_MAX}
            onChange={(e) => setDescription(e.target.value)} aria-describedby={`${id}-hint ${id}-count`} />
          <p id={`${id}-hint`} className="mt-1 text-xs">{t('descriptionHint')}</p>
          <p id={`${id}-count`} className="text-xs">{t('characters', { count: description.length, max: QUALITY_DESCRIPTION_MAX })}</p>
        </div>
        <p className="text-xs">{t('contextBody')}</p>
        <Button type="submit" disabled={pending || category === ''} className={styles.taskAction}>{pending ? t('sending') : t('submit')}</Button>
      </form>
      <div aria-live="polite" role="status" className="mt-2 min-h-5 text-sm">{message}</div>
    </section>
  );
}
