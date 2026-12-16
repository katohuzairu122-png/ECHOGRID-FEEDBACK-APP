'use client';

import { useActionState, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import styles from '@/components/cashier/cashier-task.module.css';
import { QrCameraScanner } from '@/components/qr-camera-scanner';
import {
  lookupRedemptionAction,
  confirmRedemptionAction,
  type RedemptionLookupState,
} from '@/lib/actions/loyalty';
import { ApiError } from '@/lib/api-error';
import { normalizeRedemptionCode, redemptionCodeSegment } from '@/lib/redemption-code';
import { Badge, Button, Card, CardContent, Input, Label } from '@/components/ui';
import { SuccessConfirmationDialog } from '@/components/loyalty-confirmation/success-confirmation-dialog';

const initialState: RedemptionLookupState = {};

// Native lookup is safe before hydration. Confirmation is deliberately a
// JS-driven, explicit click, so advertise it only once React can handle it.
const subscribeToHydration = () => () => undefined;
const clientHydrated = () => true;
const serverHydrated = () => false;

/**
 * Looking up a code and confirming its handoff are deliberately separate
 * operations. The cashier camera feeds the same input as a keyboard scanner;
 * merely detecting a QR code must never look up or consume a reward.
 */
export function RedeemLookupForm({
  lookupAction = lookupRedemptionAction,
  confirmAction = confirmRedemptionAction,
  presentation = 'shared',
}: {
  /** The cashier app passes wrappers that run the same actions under the cashier credentials. */
  lookupAction?: typeof lookupRedemptionAction;
  confirmAction?: typeof confirmRedemptionAction;
  presentation?: 'shared' | 'cashier';
} = {}) {
  const [state, formAction, lookupPending] = useActionState(lookupAction, initialState);
  const [confirmPending, startTransition] = useTransition();
  const [confirmedTransactionId, setConfirmedTransactionId] = useState<string>();
  const [confirmError, setConfirmError] = useState<string>();
  const [scanError, setScanError] = useState(false);
  const [codeEdited, setCodeEdited] = useState(false);
  const hydrated = useSyncExternalStore(subscribeToHydration, clientHydrated, serverHydrated);
  const codeRef = useRef<HTMLInputElement>(null);
  const confirming = useRef(false);
  const t = useTranslations('loyalty.staff.redeemForm');
  const cashier = useTranslations('cashier.redeem');
  const format = useFormatter();
  const isCashier = presentation === 'cashier';
  const busy = lookupPending || confirmPending;

  // The existing native form may submit before hydration (including from a
  // keyboard scanner). Receipts come from the lookup response, not client-
  // side input state, yet a subsequent edit hides the older confirmation.
  const transaction = codeEdited || lookupPending ? undefined : state.transaction;
  const alreadyConfirmed = Boolean(
    transaction?.redemptionConfirmedAt || (transaction && confirmedTransactionId === transaction.id),
  );

  const clearEntryMessages = () => {
    setConfirmError(undefined);
    setScanError(false);
  };

  const editCode = () => {
    setCodeEdited(true);
    clearEntryMessages();
  };

  const acceptCameraCode = (value: string) => {
    const rawCode = value.trim();
    const segment = /^[A-Za-z0-9]{8}$/.test(rawCode) ? redemptionCodeSegment(rawCode) : null;
    editCode();
    if (codeRef.current) codeRef.current.value = segment ? normalizeRedemptionCode(rawCode) : '';
    if (!segment) {
      setScanError(true);
      return;
    }
    codeRef.current?.focus();
  };

  const handleConfirm = () => {
    if (!hydrated || !transaction?.redemptionCode || busy || alreadyConfirmed || confirming.current) return;
    const { id, redemptionCode } = transaction;
    confirming.current = true;
    setConfirmError(undefined);
    startTransition(async () => {
      try {
        await confirmAction(redemptionCode);
        setConfirmedTransactionId(id);
      } catch (err) {
        setConfirmError(err instanceof ApiError ? err.message : t('confirmError'));
      } finally {
        confirming.current = false;
      }
    });
  };

  const lookup = (
    <form
      action={formAction}
      className={isCashier ? styles.actions : 'flex items-end gap-3'}
      onSubmit={() => {
        setCodeEdited(false);
        clearEntryMessages();
      }}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Label htmlFor="code">{t('codeLabel')}</Label>
        <Input
          ref={codeRef}
          id="code"
          name="code"
          placeholder="ABC23XYZ"
          maxLength={8}
          autoComplete="off"
          autoCapitalize="characters"
          enterKeyHint="search"
          spellCheck={false}
          dir="ltr"
          required
          readOnly={busy}
          aria-describedby={isCashier ? 'cashier-code-hint' : undefined}
          className={isCashier ? `uppercase ${styles.field}` : 'uppercase'}
          defaultValue={state.transaction?.redemptionCode ?? ''}
          onChange={editCode}
        />
      </div>
      {isCashier ? <p id="cashier-code-hint" className={styles.muted}>{cashier('entryHint')}</p> : null}
      <Button type="submit" disabled={busy} className={isCashier ? styles.taskAction : undefined}>
        {lookupPending ? t('lookingUp') : t('lookUp')}
      </Button>
    </form>
  );

  const result = transaction && (
    <Card className={isCashier ? styles.stepPanel : undefined}>
      <CardContent className={isCashier ? 'grid min-w-0 gap-3 p-0' : 'flex items-center justify-between py-4'}>
        <div className="min-w-0">
          {isCashier ? <h3 className="font-semibold">{cashier('reviewTitle')}</h3> : null}
          <p className="font-medium text-neutral-900">
            {isCashier
              ? cashier('reviewPoints', { points: format.number(Math.abs(transaction.points)) })
              : t('pointsRedeemed', { points: format.number(Math.abs(transaction.points)) })}
          </p>
          <p className="text-xs text-neutral-500">
            {t('codePrefix', { code: `\u2066${transaction.redemptionCode ?? ''}\u2069` })}
          </p>
        </div>
        {alreadyConfirmed ? (
          <div role="status"><Badge variant="brand">{t('confirmed')}</Badge></div>
        ) : (
          <Button type="button" onClick={handleConfirm} disabled={!hydrated || busy} className={isCashier ? styles.taskAction : undefined}>
            {confirmPending ? t('confirming') : t('confirmHandoff')}
          </Button>
        )}
      </CardContent>
    </Card>
  );

  const notices = (
    <>
      {state.error ? <p role="alert" className={styles.alert}>{state.error}</p> : null}
      {confirmError ? <p role="alert" className={styles.alert}>{confirmError}</p> : null}
      {transaction && confirmedTransactionId === transaction.id ? (
        <SuccessConfirmationDialog
          kind="redeemed"
          outcome={transaction}
          onDone={() => codeRef.current?.focus()}
        />
      ) : null}
    </>
  );

  if (!isCashier) {
    return <div className="flex flex-col gap-4">{lookup}{notices}{result}</div>;
  }

  return (
    <div className={styles.grid}>
      <section className={styles.panel} aria-labelledby="cashier-code-camera-heading">
        <h2 id="cashier-code-camera-heading" className={styles.panelHeading}>{cashier('scanTitle')}</h2>
        <QrCameraScanner namespace="cashier.redeem.camera" counter disabled={busy} onDetect={acceptCameraCode} />
        {scanError ? <p role="alert" className={styles.alert}>{cashier('invalidScan')}</p> : null}
      </section>
      <section className={styles.panel} aria-labelledby="cashier-code-entry-heading">
        <h2 id="cashier-code-entry-heading" className={styles.panelHeading}>{cashier('entryTitle')}</h2>
        {lookup}
        {lookupPending ? <p role="status" className={styles.muted}>{t('lookingUp')}</p> : null}
        {notices}
        {result}
      </section>
    </div>
  );
}
