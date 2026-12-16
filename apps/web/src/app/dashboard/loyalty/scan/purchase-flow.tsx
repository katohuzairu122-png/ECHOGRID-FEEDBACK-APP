'use client';

import { useState, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { currencyExponent } from '@echo-grid-feedback/shared-types';
import taskStyles from '@/components/cashier/cashier-task.module.css';
import { Button, Input, Label } from '@/components/ui';
import type { StaffQrState } from '@/lib/actions/unified-qr';

/** Digits allowed after the decimal point, from the business currency (KWD 3, USD 2, UGX 0). Permissive only when the API sent no currency; the server enforces either way. */
export function amountDecimals(currency: string | null | undefined): number {
  if (!currency) return 3;
  try { return currencyExponent(currency); } catch { return 3; }
}

export function isValidAmount(text: string, decimals: number): boolean {
  const pattern = decimals === 0 ? /^\d{1,7}$/ : new RegExp(`^\\d{1,7}(\\.\\d{1,${decimals}})?$`);
  return pattern.test(text) && Number(text) > 0;
}

/**
 * CASHIER-CX-02C/E: ADD flow. The amount field exists only once ADD was chosen; REVIEW asks the server what the programme would do (read-only),
 * and only CONFIRM records the purchase. The cashier never decides points. The confirm form carries the idempotency key, so a repeated
 * confirmation replays instead of crediting twice.
 */
export function PurchaseFlow({ state, action, pending, cashierPresentation, currency, customerName, hidden, previewOperation, confirmOperation, confirmDisabled }: {
  state: StaffQrState;
  action: (form: FormData) => void;
  pending: boolean;
  cashierPresentation: boolean;
  currency: string | null | undefined;
  customerName: string;
  /** The identification handle (QR token or lookup token) and the business and branch context. */
  hidden: ReactNode;
  previewOperation: string;
  confirmOperation: string;
  confirmDisabled?: boolean;
}) {
  const copy = useTranslations('loyalty.staff.serve.continuation');
  const format = useFormatter();
  const decimals = amountDecimals(currency);
  const [amount, setAmount] = useState('');
  const [armed, setArmed] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const preview = armed && !pending && state.preview && state.previewAmount === amount.trim() ? state.preview : null;
  const money = (value: number) => (currency ? format.number(value, { style: 'currency', currency }) : format.number(value));
  const actionClass = cashierPresentation ? taskStyles.taskAction : undefined;
  return (
    <div className={cashierPresentation ? taskStyles.stepPanel : 'space-y-3'}>
      <form
        action={action}
        className="space-y-3"
        onSubmit={(event) => {
          if (!isValidAmount(amount.trim(), decimals)) { event.preventDefault(); setInvalid(true); setArmed(false); return; }
          setInvalid(false);
          setArmed(true);
        }}
      >
        {hidden}
        <input type="hidden" name="operation" value={previewOperation} />
        <h2 className="font-semibold">{copy('purchaseTitle')}</h2>
        <p className={cashierPresentation ? taskStyles.muted : 'text-sm'}>{copy('purchaseHint')}</p>
        <Label htmlFor="purchaseAmount">{copy('amount')}{currency ? <> (<bdi dir="ltr">{currency}</bdi>)</> : null}</Label>
        <Input
          id="purchaseAmount"
          name="purchaseAmount"
          type="text"
          inputMode={decimals === 0 ? 'numeric' : 'decimal'}
          dir="ltr"
          autoComplete="off"
          value={amount}
          onChange={(event) => { setAmount(event.target.value); setArmed(false); setInvalid(false); }}
          aria-invalid={invalid}
          aria-describedby={invalid ? 'purchaseAmountError' : undefined}
          className={cashierPresentation ? taskStyles.field : undefined}
          required
          disabled={state.purchaseCompleted}
        />
        {invalid ? <p id="purchaseAmountError" role="alert" className="text-sm font-medium text-red-700">{copy('amountInvalid', { currency: currency ?? '' })}</p> : null}
        <Button className={actionClass} disabled={pending || state.purchaseCompleted}>{copy('review')}</Button>
      </form>
      {preview ? (
        <form action={action} className="space-y-3" data-testid="purchase-confirmation">
          {hidden}
          <input type="hidden" name="operation" value={confirmOperation} />
          <input type="hidden" name="idempotencyKey" value={state.purchaseRequestKey ?? ''} />
          <input type="hidden" name="purchaseAmount" value={state.previewAmount ?? ''} />
          <h3 className="font-semibold">{copy('previewTitle')}</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt>{copy('previewCustomer')}</dt><dd><bdi>{customerName}</bdi></dd>
            <dt>{copy('previewType')}</dt><dd>{copy('previewTypeValue')}</dd>
            <dt>{copy('previewAmount')}</dt><dd>{money(Number(state.previewAmount))}</dd>
            <dt>{copy('previewBefore')}</dt><dd>{format.number(preview.pointsBefore)}</dd>
            <dt>{copy('previewEarned')}</dt><dd>{format.number(preview.pointsEarned)}</dd>
            <dt>{copy('previewAfter')}</dt><dd>{format.number(preview.pointsAfter)}</dd>
            {preview.stampsAfter !== null && preview.stampThreshold !== null ? (
              <><dt>{copy('previewStamps')}</dt><dd>{copy('previewStampsValue', { before: format.number(preview.stampsBefore ?? 0), after: format.number(preview.stampsAfter), total: format.number(preview.stampThreshold) })}</dd></>
            ) : null}
            {preview.newRewards > 0 ? <><dt>{copy('previewRewardsLabel')}</dt><dd>{copy('previewRewards', { count: preview.newRewards })}</dd></> : null}
          </dl>
          <div className="flex flex-wrap gap-3">
            <Button className={actionClass} disabled={pending || state.purchaseCompleted || confirmDisabled}>{copy('confirmPurchase')}</Button>
            <Button type="button" variant="outline" className={actionClass} disabled={pending} onClick={() => setArmed(false)}>{copy('cancel')}</Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
