'use client';

import { RedemptionScheduleNotice } from '@/components/loyalty-programmes/redemption-schedule-notice';
import { useActionState, useEffect, useRef, useState } from 'react';
import { PhoneCandidates } from './phone-candidates';
import { useOperationalBusy } from '@/lib/guidance/operational-busy';
import { useFormatter, useTranslations } from 'next-intl';
import taskStyles from '@/components/cashier/cashier-task.module.css';
import { KioskCheckinsPanel } from '@/components/kiosk/kiosk-checkins-panel';
import { CounterTicketsPanel } from '@/components/tcsa/counter-tickets-panel';
import { ProductPromotionsPanel } from '@/components/tcsa/product-promotions-panel';
import { QrCameraScanner } from '@/components/qr-camera-scanner';
import { staffUnifiedQrAction, type StaffQrState } from '@/lib/actions/unified-qr';
import { Button, Input, Label } from '@/components/ui';
import styles from '@/components/cashier/cashier-counter.module.css';
import { PhoneCountryField } from '@/components/cashier/phone-country-field';
import { PurchaseFlow } from './purchase-flow';
import { SuccessConfirmationDialog } from '@/components/loyalty-confirmation/success-confirmation-dialog';
import { CustomerCard, NotAMemberNotice } from './customer-card';

export function StaffQrMenu({
  contexts,
  serveAction = staffUnifiedQrAction,
  presentation = 'shared',
  branchCountryCode = null,
  kioskCheckinsEndpoint,
}: {
  contexts: { branchId: string | null; branchName: string | null }[];
  /** The cashier app passes its own wrapper, which runs the same action under the cashier credentials. */
  serveAction?: typeof staffUnifiedQrAction;
  presentation?: 'shared' | 'cashier';
  /** CASHIER-CX-02K: the authorized branch's ISO alpha-2 country, the default of the phone country selector. */
  branchCountryCode?: string | null;
  /** NGMP-06: where the Recent kiosk check-ins panel reads from. Omitted: no panel. */
  kioskCheckinsEndpoint?: string;
}) {
  const [served, action, pending] = useActionState(serveAction, {});
  // CASHIER-CX-02F: Back and Serve Next clear the customer. The server state object that was current is set aside, so nothing of it renders.
  const [cleared, setCleared] = useState<StaffQrState | null>(null);
  const state: StaffQrState = served === cleared ? {} : served;
  const t = useTranslations('loyalty.staff.serve');
  const formRef = useRef<HTMLFormElement>(null);
  const kioskFormRef = useRef<HTMLFormElement>(null);
  const kioskIdRef = useRef<HTMLInputElement>(null);
  const candidateFormRef = useRef<HTMLFormElement>(null);
  const candidateHandleRef = useRef<HTMLInputElement>(null);
  const [selectedBranch, setSelectedBranch] = useState<string>(contexts[0]?.branchId ?? '');
  const tokenRef = useRef<HTMLInputElement>(null);
  const identifierSource = useRef<HTMLInputElement>(null);
  const counter = presentation === 'cashier';
  const continuation = useTranslations('loyalty.staff.serve.continuation');
  const identified = counter && Boolean((state.lookup || state.result) && state.businessId);
  const done = Boolean(state.purchaseCompleted || state.completed);
  // HFR-09B: a customer on screen or a transaction in flight is service in progress; automatic tutorial offers wait.
  useOperationalBusy(pending || Boolean(state.lookup || state.result));
  // A hardware scanner types into whichever field has focus, so the field must be ready for the next
  // customer: focused on load, and again after a finished action or an error.
  useEffect(() => {
    if (!pending && (state.success || state.error)) {
      tokenRef.current?.focus();
      tokenRef.current?.select();
    }
  }, [pending, state.success, state.error]);
  const scanner = (
    <QrCameraScanner
      large
      counter={counter}
      disabled={counter && pending}
      onDetect={(value) => {
        if (tokenRef.current) tokenRef.current.value = value;
        // Preserve the decoded value verbatim. The server remains responsible for interpreting it.
        const source = identifierSource.current;
        if (source) source.value = 'camera';
        try {
          formRef.current?.requestSubmit();
        } finally {
          if (source) source.value = 'manual';
        }
      }}
    />
  );
  const lookup = (
    <div id="cashier-scan-field" className={counter ? styles.panel : undefined}>
      <form
        ref={formRef}
        action={action}
        className={counter ? styles.form : 'space-y-3'}
        aria-busy={pending}
      >
        <input type="hidden" name="operation" value="resolve" />
        {counter && <input ref={identifierSource} type="hidden" name="identifierSource" defaultValue="manual" />}
        <Label htmlFor="token" className={counter ? styles.heading : undefined}>{t('scanField')}</Label>
        {counter ? (
          <PhoneCountryField
            ref={tokenRef}
            branchCountryCode={branchCountryCode}
            defaultValue={state.token ?? ''}
            placeholder={t('counter.phonePlaceholder')}
          />
        ) : (
          <div>
            <Input
              ref={tokenRef}
              id="token"
              name="token"
              defaultValue={state.token ?? ''}
              required
              autoFocus
              autoComplete="off"
              autoCapitalize="off"
              enterKeyHint="search"
              spellCheck={false}
              aria-describedby="token-hint"
              onFocus={(event) => event.currentTarget.select()}
            />
          </div>
        )}
        <p id="token-hint" className={counter ? styles.hint : 'text-sm text-neutral-600'}>
          {t('scanFieldHint')}
        </p>
        {counter ? (
          <PhoneCandidates
            formRef={formRef}
            branchId={selectedBranch}
            disabled={pending}
            onChoose={(handle) => { if (candidateHandleRef.current) candidateHandleRef.current.value = handle; candidateFormRef.current?.requestSubmit(); }}
          />
        ) : null}
        {/* A cashier with a single location has nothing to choose; the same authenticated scope is used. */}
        {contexts.length > 1 ? (
          <>
            <Label htmlFor="branchId">{t('branchLabel')}</Label>
            <select
              id="branchId"
              name="branchId"
              defaultValue={state.branchId ?? contexts[0]?.branchId ?? ''}
              onChange={(event) => setSelectedBranch(event.currentTarget.value)}
              className="w-full rounded border p-3"
            >
              {contexts.map((context) => (
                <option key={context.branchId ?? 'business'} value={context.branchId ?? ''}>
                  {context.branchName ?? t('businessWide')}
                </option>
              ))}
            </select>
          </>
        ) : (
          <input type="hidden" name="branchId" value={contexts[0]?.branchId ?? ''} />
        )}
        <Button disabled={pending} className={counter ? styles.action : 'w-full'}>
          {counter && (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.3" /><path d="m15.1 15.1 5.2 5.2" />
            </svg>
          )}
          {counter && pending ? t('counter.finding') : t('findCustomer')}
        </Button>
        {counter && pending && <p role="status" className="sr-only">{t('counter.finding')}</p>}
      </form>
      {counter ? (
        // HFR-11-R02: a chosen candidate opens through the same serving action as every other identification (signed handle, server re-check).
        <form ref={candidateFormRef} action={action} hidden>
          <input type="hidden" name="operation" value="candidate-resolve" />
          <input ref={candidateHandleRef} type="hidden" name="handle" defaultValue="" />
          <input type="hidden" name="branchId" value={selectedBranch} />
        </form>
      ) : null}
    </div>
  );
  return (
    <div className={counter ? 'min-w-0 space-y-5' : 'space-y-5 [&_button]:h-auto [&_button]:min-h-10 [&_button]:max-w-full [&_button]:whitespace-normal [&_button]:py-2'}>
      {counter ? (
        // CASHIER-CX-02F: once a customer is identified the camera stops (the scanner unmounts) and the scanner and phone sections collapse;
        // the card is the working screen. Back and Serve Next restore them.
        identified ? (
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="outline"
              className={taskStyles.taskAction}
              onClick={() => setCleared(served)}
              data-testid={done ? 'serve-next' : 'back-to-identify'}
            >
              {done ? continuation('serveNext') : continuation('back')}
            </Button>
          </div>
        ) : (
          <div className={styles.counterGrid}>
            <section className={styles.panel} aria-labelledby="cashier-scan-heading">
              <h2 id="cashier-scan-heading" className={`${styles.heading} ${styles.scanHeading}`}>{t('scanHint')}</h2>
              {scanner}
            </section>
            {lookup}
            {kioskCheckinsEndpoint ? (
              <div className="min-w-0 md:col-span-2">
                <KioskCheckinsPanel
                  key={`${kioskCheckinsEndpoint}:${selectedBranch}`}
                  endpoint={kioskCheckinsEndpoint}
                  branchId={selectedBranch || null}
                  businessKey={selectedBranch}
                  disabled={pending}
                  onOpen={(id) => { if (kioskIdRef.current) kioskIdRef.current.value = id; kioskFormRef.current?.requestSubmit(); }}
                />
                {/* Opens the check-in through the same action as every other identification, so nothing else about serving changes. */}
                <form ref={kioskFormRef} action={action} hidden>
                  <input type="hidden" name="operation" value="kiosk-checkin" />
                  <input ref={kioskIdRef} type="hidden" name="checkinId" defaultValue="" />
                  <input type="hidden" name="branchId" value={selectedBranch} />
                </form>
              </div>
            ) : null}
          </div>
        )
      ) : <>{scanner}{lookup}</>}
      {state.error && (
        <p role="alert" className={counter ? styles.error : undefined}>
          {state.errorKind && state.errorKind !== 'other'
            ? t(`errors.${state.errorKind}`)
            : state.error}
        </p>
      )}
      {!pending && state.success && state.completed && (
        <SuccessConfirmationDialog
          kind={state.completed}
          cardPending={Boolean(state.refreshRequired)}
          outcome={state}
          onDone={() => {
            tokenRef.current?.focus();
            tokenRef.current?.select();
          }}
        />
      )}
      {!pending && state.lookup && state.businessId && (
        <LookupMenu
          key={`${state.lookup.lookupToken}:${state.businessId}:${state.branchId}`}
          state={state}
          action={action}
          pending={pending}
          cashierPresentation={counter}
        />
      )}
      {!pending && state.result && state.businessId && (
        <ResolvedMenu
          key={`${state.token}:${state.businessId}:${state.branchId}`}
          state={state}
          action={action}
          pending={pending}
          cashierPresentation={counter}
        />
      )}
    </div>
  );
}

function ResolvedMenu({
  state,
  action,
  pending,
  cashierPresentation = false,
}: {
  state: StaffQrState;
  action: (form: FormData) => void;
  pending: boolean;
  cashierPresentation?: boolean;
}) {
  const result = state.result!;
  const outcome = state;
  const t = useTranslations('loyalty.staff.serve.card');
  const copy = useTranslations('loyalty.staff.serve.continuation');
  const format = useFormatter();
  const [mode, setMode] = useState<'add' | 'redeem' | null>(state.transaction ? 'redeem' : null);
  const canAdd = result.actions.includes('VALIDATE_PURCHASE') && result.actions.includes('GRANT_LOYALTY_PROGRESS');
  const canRedeem = result.actions.includes('REDEEM_REWARD');
  const actionClass = cashierPresentation ? taskStyles.taskAction : undefined;
  const controls = (
    <div className="space-y-4">
      <div className={cashierPresentation ? 'grid gap-3 sm:grid-cols-2' : 'grid grid-cols-2 gap-3'} aria-label={t('title')}>
        <Button type="button" className={actionClass} disabled={!canAdd || pending || state.purchaseCompleted} aria-expanded={mode === 'add'} onClick={() => setMode(mode === 'add' ? null : 'add')}>{t('add')}</Button>
        <Button type="button" variant="outline" className={actionClass} disabled={!canRedeem || pending} aria-expanded={mode === 'redeem'} onClick={() => setMode(mode === 'redeem' ? null : 'redeem')}>{t('redeem')}</Button>
      </div>
      {mode === 'redeem' && canRedeem && result.card?.earnedRewards?.length ? (
        <EarnedRewards state={state} action={action} pending={pending} cashierPresentation={cashierPresentation} />
      ) : null}
      {result.actions.includes('VIEW_ALLOWED_MEMBERSHIP_STATE') && (
        <p className={cashierPresentation ? taskStyles.muted : undefined}>{copy('membership', { status: copy(`status.${result.membershipStatus}`) })}</p>
      )}
      {result.actions.length === 0 && <p>{copy('noActions')}</p>}
      {mode === 'add' && canAdd && (
        <PurchaseFlow
          state={state}
          action={action}
          pending={pending}
          cashierPresentation={cashierPresentation}
          currency={result.card?.currency}
          customerName={result.card?.displayName ?? ''}
          hidden={<QrContextFields state={state} />}
          previewOperation="preview"
          confirmOperation="purchase"
        />
      )}
      {mode === 'redeem' && canRedeem && (
        <form action={action} className={cashierPresentation ? taskStyles.stepPanel : 'space-y-3'}>
          <QrContextFields state={state} />
          <h2 className="font-semibold">{copy('rewardTitle')}</h2>
          <Label htmlFor="code">{copy('rewardCode')}</Label>
          <Input
            id="code"
            name="code"
            defaultValue={outcome.transaction?.redemptionCode ?? ''}
            required
            maxLength={8}
            autoComplete="off"
            dir="ltr"
            className={cashierPresentation ? taskStyles.field : undefined}
          />
          <Button className={actionClass} name="operation" value="lookup" disabled={pending}>
            {copy('reviewReward')}
          </Button>
          {outcome.transaction && !outcome.transaction.redemptionConfirmedAt && (
            <>
              <p className={cashierPresentation ? taskStyles.muted : undefined}>
                {copy.rich('reviewedReward', {
                  code: outcome.transaction.redemptionCode ?? '',
                  points: format.number(Math.abs(outcome.transaction.points)),
                  machine: (chunks) => <bdi dir="ltr">{chunks}</bdi>,
                })}
              </p>
              <input
                type="hidden"
                name="reviewedCode"
                value={outcome.transaction.redemptionCode ?? ''}
              />
              <Button className={actionClass} name="operation" value="confirm" disabled={pending}>
                {copy('confirmReward')}
              </Button>
            </>
          )}
        </form>
      )}
      {result.actions.includes('REQUEST_ORPHAN_SETTLEMENT_ACCESS') && (
        <p className={cashierPresentation ? taskStyles.muted : 'text-sm'}>{copy('orphanNote')}</p>
      )}
      {cashierPresentation ? <a className={taskStyles.returnAction} href="/cashier">{copy('return')}</a> : null}
    </div>
  );
  return (
    <div className="space-y-4">
      {result.membershipStatus === 'none' ? <NotAMemberNotice /> : null}
      {result.card ? <CustomerCard card={result.card} cashierPresentation={cashierPresentation}
        mediaScope={state.token && state.businessId ? { token: state.token, businessId: state.businessId, branchId: state.branchId || null } : undefined} /> : null}
      {cashierPresentation ? <div className={taskStyles.continuation}>{controls}</div> : controls}
    </div>
  );
}

/** Programme rewards the member has earned (stamp card, milestones, streaks, missions...). One tap hands one over; the API refuses a second try. */
function EarnedRewards({ state, action, pending, cashierPresentation = false }: {
  state: StaffQrState;
  action: (form: FormData) => void;
  pending: boolean;
  cashierPresentation?: boolean;
}) {
  const t = useTranslations('loyalty.staff.serve.earned');
  const format = useFormatter();
  const rewards = state.result?.card?.earnedRewards ?? [];
  return (
    <section aria-label={t('title')} className={cashierPresentation ? taskStyles.stepPanel : 'space-y-3 rounded-xl border bg-white p-5'} data-testid="earned-rewards">
      <h2 className="font-semibold">{t('title')}</h2>
      <p className="text-sm text-neutral-600">{t('hint')}</p>
      <ul className="space-y-2">
        {rewards.map((reward) => (
          <li key={reward.id} className={cashierPresentation ? 'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 px-3 py-2' : 'flex items-center justify-between gap-3 rounded-lg border px-3 py-2'}>
            <div className="min-w-0">
              <p className={cashierPresentation ? 'break-words text-sm font-medium text-neutral-900' : 'truncate text-sm font-medium text-neutral-900'}><bdi>{reward.name}</bdi></p>
              {reward.redemptionAvailability ? <RedemptionScheduleNotice availability={reward.redemptionAvailability} expiry={reward.expiresAt} /> : null}
              {reward.expiresAt ? (
                <p className="text-xs text-neutral-500">{t('expires', { date: format.dateTime(new Date(reward.expiresAt), { dateStyle: 'medium' }) })}</p>
              ) : null}
            </div>
            <form action={action}>
              <QrContextFields state={state} />
              <input type="hidden" name="operation" value="redeem-entitlement" />
              <input type="hidden" name="entitlementId" value={reward.id} />
              <Button className={cashierPresentation ? taskStyles.taskAction : undefined} disabled={pending || state.success || reward.redemptionAvailability?.open === false} data-testid="hand-over">{t('handOver')}</Button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}

function QrContextFields({ state }: { state: StaffQrState }) {
  return (
    <>
      <input type="hidden" name="token" value={state.token ?? ''} />
      <input type="hidden" name="businessId" value={state.businessId ?? ''} />
      <input type="hidden" name="branchId" value={state.branchId ?? ''} />
    </>
  );
}

/**
 * A customer identified by phone lookup (D-C2, CASHIER-CX-02). The business-scoped card comes first with ADD | REDEEM; the amount field
 * exists only after ADD. Redemption is never offered by phone: it needs the customer's own QR (the phone does not bypass it). A registered
 * customer who has not joined this business sees the existing not-a-member notice and nothing else.
 */
function LookupMenu({
  state,
  action,
  pending,
  cashierPresentation = false,
}: {
  state: StaffQrState;
  action: (form: FormData) => void;
  pending: boolean;
  cashierPresentation?: boolean;
}) {
  const t = useTranslations('loyalty.staff.serve.lookup');
  const cardT = useTranslations('loyalty.staff.serve.card');
  const copy = useTranslations('loyalty.staff.serve.continuation');
  const lookup = state.lookup!;
  const [mode, setMode] = useState<'add' | 'redeem' | null>(null);
  const canRecordPurchase =
    lookup.actions.includes('VALIDATE_PURCHASE') && lookup.actions.includes('GRANT_LOYALTY_PROGRESS');
  const actionClass = cashierPresentation ? taskStyles.taskAction : undefined;
  if (lookup.membershipStatus === 'none' || !lookup.lookupToken) {
    return (
      <div className="space-y-3">
        <NotAMemberNotice />
        <p className="text-sm text-neutral-600"><bdi dir="ltr">{lookup.phoneMasked}</bdi></p>
      </div>
    );
  }
  const controls = (
    <div className="space-y-4">
      <div className={cashierPresentation ? 'grid gap-3 sm:grid-cols-2' : 'grid grid-cols-2 gap-3'} aria-label={cardT('title')}>
        <Button type="button" className={actionClass} disabled={!canRecordPurchase || pending || state.purchaseCompleted} aria-expanded={mode === 'add'} onClick={() => setMode(mode === 'add' ? null : 'add')}>{cardT('add')}</Button>
        <Button type="button" variant="outline" className={actionClass} disabled={pending} aria-expanded={mode === 'redeem'} onClick={() => setMode(mode === 'redeem' ? null : 'redeem')}>{cardT('redeem')}</Button>
      </div>
      {mode === 'add' && canRecordPurchase ? (
        <PurchaseFlow
          state={state}
          action={action}
          pending={pending}
          cashierPresentation={cashierPresentation}
          currency={lookup.card?.currency}
          customerName={lookup.card?.displayName ?? lookup.displayName}
          hidden={(
            <>
              <input type="hidden" name="lookupToken" value={lookup.lookupToken} />
              <input type="hidden" name="businessId" value={state.businessId ?? ''} />
              <input type="hidden" name="branchId" value={state.branchId ?? ''} />
            </>
          )}
          previewOperation="lookup-preview"
          confirmOperation="lookup-purchase"
        />
      ) : null}
      <ProductPromotionsPanel lookupToken={lookup.lookupToken} businessId={state.businessId ?? ''} branchId={state.branchId ?? ''} />
      <CounterTicketsPanel lookupToken={lookup.lookupToken} businessId={state.businessId ?? ''} branchId={state.branchId ?? ''} purchaseKey={state.purchaseRequestKey ?? ''} purchaseCompleted={Boolean(state.purchaseCompleted) && Boolean(state.purchaseRequestKey)} />
      {mode === 'redeem' ? <p role="note" className={cashierPresentation ? taskStyles.muted : 'text-sm text-neutral-600'}>{t('redemptionNote')}</p> : null}
      {!canRecordPurchase ? <p className="text-sm">{t('noPurchase')}</p> : null}
      {cashierPresentation ? <a className={taskStyles.returnAction} href="/cashier">{copy('return')}</a> : null}
    </div>
  );
  return (
    <div className="space-y-4">
      <p className="text-sm text-neutral-600">
        {lookup.phoneMasked ? <><bdi dir="ltr">{lookup.phoneMasked}</bdi> · </> : null}{t('identified')}
      </p>
      {lookup.phoneVerified ? null : (
        <p role="note" className="text-sm font-medium text-amber-700">{t('phoneUnverifiedNotice')}</p>
      )}
      {lookup.card ? <CustomerCard card={lookup.card} cashierPresentation={cashierPresentation} /> : (
        <p className="break-words text-lg font-semibold"><bdi>{lookup.displayName}</bdi></p>
      )}
      {cashierPresentation ? <div className={taskStyles.continuation}>{controls}</div> : controls}
    </div>
  );
}
