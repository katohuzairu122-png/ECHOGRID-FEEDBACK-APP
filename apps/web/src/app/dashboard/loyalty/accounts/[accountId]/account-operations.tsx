'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { recordPurchaseAction, adjustPointsAction, type LoyaltyFormState } from '@/lib/actions/loyalty';
import { Button, Input, Label } from '@/components/ui';
import styles from './account-workspace.module.css';

const initialState: LoyaltyFormState = {};

function PurchaseOperation({ accountId }: { accountId: string }) {
  const t = useTranslations('loyalty.staff.accountDialog');
  const common = useTranslations('common');
  const [state, action, pending] = useActionState(recordPurchaseAction.bind(null, accountId), initialState);
  // Stable across retries, including ambiguous failures; rotate only after acknowledged success.
  // Initialize after hydration so server markup never contains a different random key.
  const [key, setKey] = useState('');
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!key) setKey(crypto.randomUUID());
  }, [key]);
  useEffect(() => {
    if (state.success) {
      form.current?.reset();
      setKey(crypto.randomUUID());
    }
  }, [state]);
  return <form ref={form} action={action} className={styles.operation} aria-labelledby="purchase-heading">
    <h3 id="purchase-heading">{t('purchaseTab')}</h3>
    <input type="hidden" name="idempotencyKey" value={key} />
    <div className={styles.field}>
      <Label htmlFor="workspace-purchase-amount">{t('purchaseAmountLabel')}</Label>
      <Input id="workspace-purchase-amount" name="purchaseAmount" type="number" min="0.001" step="0.001" required readOnly={pending} />
    </div>
    {state.error && <p role="alert" className={styles.error}>{state.error}</p>}
    {state.success && <p role="status" className={styles.success}>{common('status.success')}</p>}
    <Button type="submit" disabled={pending || !key} className={styles.submit}>{pending ? t('recording') : t('recordPurchase')}</Button>
  </form>;
}

function AdjustmentOperation({ accountId }: { accountId: string }) {
  const t = useTranslations('loyalty.staff.accountDialog');
  const common = useTranslations('common');
  const [state, action, pending] = useActionState(adjustPointsAction.bind(null, accountId), initialState);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.success) form.current?.reset();
  }, [state]);
  return <form ref={form} action={action} className={styles.operation} aria-labelledby="adjustment-heading">
    <h3 id="adjustment-heading">{t('adjustTab')}</h3>
    <div className={styles.field}>
      <Label htmlFor="workspace-points">{t('pointsLabel')}</Label>
      <Input id="workspace-points" name="points" type="number" step="1" required readOnly={pending} />
    </div>
    <div className={styles.field}>
      <Label htmlFor="workspace-reason">{t('reasonLabel')}</Label>
      <Input id="workspace-reason" name="notes" maxLength={500} readOnly={pending} />
    </div>
    {state.error && <p role="alert" className={styles.error}>{state.error}</p>}
    {state.success && <p role="status" className={styles.success}>{common('status.success')}</p>}
    <Button type="submit" disabled={pending} variant="outline" className={styles.submit}>{pending ? t('saving') : t('saveAdjustment')}</Button>
  </form>;
}

/** UI-only replacement for the account detail modal. The two existing actions
 * still resolve the authenticated business and enforce authorization at the API. */
export function AccountOperations({ accountId, canPurchase, canAdjust }: { accountId: string; canPurchase: boolean; canAdjust: boolean }) {
  if (!canPurchase && !canAdjust) return null;
  return <div className={styles.operations} data-two={canPurchase && canAdjust ? 'true' : 'false'}>
    {canPurchase && <PurchaseOperation key={accountId} accountId={accountId} />}
    {canAdjust && <AdjustmentOperation key={accountId} accountId={accountId} />}
  </div>;
}
