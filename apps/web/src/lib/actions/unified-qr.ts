'use server';

import type {
  CardFaceDesign,
  LoyaltyResolvedActionDto,
  LoyaltyTransactionDto,
  LookupCandidateDto,
  LookupCustomerResultDto,
} from '@echo-grid-feedback/shared-types';
import { apiFetch, ApiError } from '@/lib/api-client';
import type { RedemptionAvailability } from '@echo-grid-feedback/shared-types';
import { redemptionCodeSegment } from '@/lib/redemption-code';
import { getActiveBusiness } from '@/lib/business';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { classifyQrFailure, type StaffQrErrorKind } from '@/lib/qr-failure';
import { classifyCashierInput } from '@/lib/cashier-identifier';
import { normalizePhone } from '@echo-grid-feedback/shared-types';
import { isCashierSurface } from '@/lib/cashier/surface';
import { parseCounterRedemption, parseCounterTickets, parseProductOffers, parseProductSale, type CounterProductOffer, type CounterProductSale, type CounterRedemption, type CounterTicket } from '@/lib/tcsa-counter';

export type { StaffQrErrorKind };

const IDENTIFICATION_TIMEOUT_MS = 12_000;

/** The member's card at the scanning business, as the API returns it to staff who may serve loyalty. First name only; never an id or contact detail. */
export interface StaffCustomerCardDto {
  displayName: string;
  points: number;
  tier: { name: string } | null;
  visitCount: number;
  lastVisitAt: string | null;
  rewards: { id: string; name: string; pointsCost: number; enoughPoints: boolean; pointsNeeded: number; redemptionAvailability?: RedemptionAvailability }[];
  /** Programme rewards the member has earned and not yet received (LPC-06). Absent from an API that predates them. */
  redemptionAvailability?: RedemptionAvailability;
  earnedRewards?: { id: string; name: string; expiresAt: string | null; redemptionAvailability?: RedemptionAvailability }[];
  /** Published visual settings for the scanning business only. No draft, asset references, or QR. */
  design?: CardFaceDesign | null;
  imageSlots?: ('logo' | 'background' | 'product')[];
  /** CASHIER-CX-02B/G: the scanning business and its currency (ISO 4217), from the server. Amounts are entered and shown in this currency only. */
  businessName?: string | null;
  currency?: string | null;
}

/** CASHIER-CX-02C: what a purchase would do under the real programme rules (read-only; the cashier never decides points). */
export interface StaffPurchasePreviewDto {
  currency: string | null;
  pointsBefore: number;
  pointsAfter: number;
  pointsEarned: number;
  stampsBefore: number | null;
  stampsAfter: number | null;
  stampThreshold: number | null;
  newRewards: number;
}
/** A phone lookup result with the same business-scoped card as a QR scan. */
export type StaffLookup = LookupCustomerResultDto & { card?: StaffCustomerCardDto | null };
export interface StaffQrResult {
  customerId: string;
  loyaltyAccountId: string | null;
  membershipStatus: 'active' | 'none';
  actions: LoyaltyResolvedActionDto[];
  /** Absent from an API that predates the card; null for a non-member or staff who may not serve loyalty. */
  card?: StaffCustomerCardDto | null;
}
export interface StaffQrState {
  token?: string;
  purchaseRequestKey?: string;
  purchaseCompleted?: boolean;
  /** Mutation committed but the fresh card could not be loaded. Never present stale balances as current. */
  refreshRequired?: boolean;
  error?: string;
  /** Machine-readable outcome so the UI can show a precise, localized message; never carries token data. */
  errorKind?: StaffQrErrorKind;
  result?: StaffQrResult;
  /** Customer identified by phone lookup (D-C2). The lookup token is the only handle: no ids are ever shown. */
  lookup?: StaffLookup;
  /** CASHIER-CX-02C: the previewed outcome of the amount just entered, shown for CONFIRM or CANCEL. Never a write. */
  preview?: StaffPurchasePreviewDto;
  previewAmount?: string;
  businessId?: string;
  branchId?: string | undefined;
  transaction?: LoyaltyTransactionDto;
  success?: boolean;
  /** Which operation the server has just persisted; drives the one success dialog. Absent on every failure. */
  completed?: StaffQrCompletion;
}
export type StaffQrCompletion = 'rewarded' | 'redeemed';

// Scope selectors are untrusted input. Tenant middleware validates both the
// active business grant and any branch grant on every API request.
async function resolve(token: string, branchId: string, expectedBusinessId?: string, signal?: AbortSignal) {
  const business = await getActiveBusiness();
  if (!business || (expectedBusinessId && business.id !== expectedBusinessId)) {
    throw new ApiError(
      'Business context changed. Resolve the QR again.',
      403,
      'BUSINESS_CONTEXT_CHANGED',
    );
  }
  const scope = {
    businessId: business.id,
    ...(branchId ? { branchId } : {}),
    cache: 'no-store' as const,
  };
  const result = await apiFetch<StaffQrResult>('/loyalty/actions/resolve-customer', {
    ...scope,
    ...(signal ? { signal } : {}),
    method: 'POST',
    body: JSON.stringify({ customerQrToken: token }),
  });
  return { result, scope };
}

function failure(err: unknown): StaffQrState {
  rethrowControlFlow(err);
  return {
    error: err instanceof ApiError ? err.message : 'Unable to complete this action. Try again.',
    errorKind: classifyQrFailure(err),
  };
}

async function businessScope(branchId: string, expectedBusinessId?: string) {
  const business = await getActiveBusiness();
  if (!business || (expectedBusinessId && business.id !== expectedBusinessId)) {
    throw new ApiError(
      'Business context changed. Look the customer up again.',
      403,
      'BUSINESS_CONTEXT_CHANGED',
    );
  }
  return {
    businessId: business.id,
    ...(branchId ? { branchId } : {}),
    cache: 'no-store' as const,
  };
}

export async function resolveStaffQrAction(
  _prev: StaffQrState,
  form: FormData,
): Promise<StaffQrState> {
  let deadline: AbortSignal | undefined;
  try {
    // Native form data is authoritative for the typed number and explicitly selected prefix.
    // Resolve it here under the existing cashier boundary, never by rewriting the input during
    // browser submit. Camera input stays raw, and the classifier never rewrites signed tokens.
    const raw = String(form.get('token') ?? '');
    // CASHIER-CX-02K: the cashier surface joins the typed number with the selected country (ISO alpha-2) through the shared E.164
    // normalizer. A pasted international number wins over the selection, a trunk zero is dropped, and nothing is guessed. Camera input
    // and QR tokens are never rewritten: a value the normalizer cannot read as a phone falls through to the unchanged classifier.
    const iso = form.get('countryIso');
    const normalized =
      isCashierSurface() && form.get('identifierSource') === 'manual' && typeof iso === 'string'
        ? normalizePhone(raw, iso)
        : null;
    const input = classifyCashierInput(normalized?.ok ? normalized.e164 : raw);
    if (input.kind === 'invalid') {
      return {
        error:
          input.reason === 'countryCode'
            ? 'Enter the phone number with the country code, for example +15551234567.'
            : 'Scan a QR code or enter a phone number.',
        errorKind: input.reason === 'countryCode' ? 'phoneCountryCode' : 'unrecognizedInput',
      };
    }
    const branchId = String(form.get('branchId') ?? '').trim();

    if (input.kind === 'phone') {
      const scope = await businessScope(branchId);
      deadline = AbortSignal.timeout(IDENTIFICATION_TIMEOUT_MS);
      const lookup = await apiFetch<LookupCustomerResultDto>('/loyalty/actions/lookup-customer', {
        ...scope,
        signal: deadline,
        method: 'POST',
        body: JSON.stringify({ phone: input.value }),
      });
      return {
        lookup,
        businessId: scope.businessId,
        branchId: scope.branchId,
        purchaseRequestKey: crypto.randomUUID(),
      };
    }

    const token = input.value;
    deadline = AbortSignal.timeout(IDENTIFICATION_TIMEOUT_MS);
    const { result, scope } = await resolve(token, branchId, undefined, deadline);
    return {
      result,
      token,
      businessId: scope.businessId,
      branchId: scope.branchId,
      purchaseRequestKey:
        !_prev.purchaseCompleted &&
        _prev.token === token &&
        _prev.businessId === scope.businessId &&
        _prev.branchId === scope.branchId
          ? (_prev.purchaseRequestKey ?? crypto.randomUUID())
          : crypto.randomUUID(),
    };
  } catch (err) {
    // Only identification reads use this deadline. Purchase and redemption retain their existing write semantics.
    if (deadline?.aborted) {
      rethrowControlFlow(err);
      return { error: 'Customer identification timed out. Try again.', errorKind: 'unavailable' };
    }
    return failure(err);
  }
}

/**
 * Records a purchase for a customer identified by phone lookup. The lookup token is the only handle: it is
 * re-verified server-side (binding, expiry, membership, daily caps) and the loyalty account id is never sent to
 * or from the browser. Reward redemption is not offered on this path (it needs the customer's own code).
 */
export async function staffLookupPurchaseAction(
  _prev: StaffQrState,
  form: FormData,
): Promise<StaffQrState> {
  const lookupToken = String(form.get('lookupToken') ?? '');
  const businessId = String(form.get('businessId') ?? '');
  const branchId = String(form.get('branchId') ?? '').trim();
  const idempotencyKey = String(form.get('idempotencyKey') ?? _prev.purchaseRequestKey ?? '');
  const kept: StaffQrState = {
    ...(_prev.lookup ? { lookup: _prev.lookup } : {}),
    businessId,
    branchId: branchId || undefined,
    purchaseRequestKey: idempotencyKey,
    purchaseCompleted: Boolean(_prev.purchaseCompleted),
  };
  try {
    const scope = await businessScope(branchId, businessId);
    const done = await apiFetch<{ success: boolean; card?: StaffCustomerCardDto | null }>('/loyalty/actions/lookup-purchase', {
      ...scope,
      method: 'POST',
      body: JSON.stringify({
        lookupToken,
        purchaseAmount: Number(form.get('purchaseAmount')),
        idempotencyKey,
      }),
    });
    // The card is read back from the server after the write. Without it the old balance is never shown as current.
    const lookup = _prev.lookup && done.card ? { ..._prev.lookup, card: done.card } : _prev.lookup;
    return { ...kept, ...(lookup ? { lookup } : {}), success: true, purchaseCompleted: true, completed: 'rewarded', ...(done.card ? {} : { refreshRequired: true }) };
  } catch (err) {
    return { ...kept, ...failure(err) };
  }
}

/** A purchase amount is a plain positive decimal. The business currency's own precision is enforced by the server, never rounded. */
function previewAmountOf(form: FormData): string {
  const amount = String(form.get('purchaseAmount') ?? '').trim();
  if (!/^\d{1,7}(\.\d{1,3})?$/.test(amount) || Number(amount) <= 0) {
    throw new ApiError('Enter a valid purchase amount.', 422, 'INVALID_PURCHASE_AMOUNT');
  }
  return amount;
}

/** CASHIER-CX-02C: previews a phone-identified purchase. Read-only; the lookup token is re-verified by the API. */
export async function staffLookupPreviewAction(_prev: StaffQrState, form: FormData): Promise<StaffQrState> {
  const businessId = String(form.get('businessId') ?? '');
  const branchId = String(form.get('branchId') ?? '').trim();
  const kept: StaffQrState = {
    ...(_prev.lookup ? { lookup: _prev.lookup } : {}),
    businessId,
    branchId: branchId || undefined,
    purchaseRequestKey: _prev.purchaseRequestKey ?? crypto.randomUUID(),
    purchaseCompleted: Boolean(_prev.purchaseCompleted),
  };
  try {
    const purchaseAmount = previewAmountOf(form);
    const scope = await businessScope(branchId, businessId);
    const preview = await apiFetch<StaffPurchasePreviewDto>('/loyalty/actions/purchase-preview', {
      ...scope,
      method: 'POST',
      body: JSON.stringify({ lookupToken: String(form.get('lookupToken') ?? ''), purchaseAmount }),
    });
    return { ...kept, preview, previewAmount: purchaseAmount };
  } catch (err) {
    return { ...kept, ...failure(err) };
  }
}

export async function staffQrTransactionAction(
  token: string,
  branchId: string,
  businessId: string,
  _prev: StaffQrState,
  form: FormData,
): Promise<StaffQrState> {
  let verifiedState: StaffQrState = {};
  try {
    const { result, scope } = await resolve(token, branchId, businessId);
    verifiedState = {
      purchaseCompleted: Boolean(_prev.purchaseCompleted),
      result,
      token,
      businessId: scope.businessId,
      branchId: scope.branchId,
      purchaseRequestKey: String(form.get('idempotencyKey') ?? _prev.purchaseRequestKey ?? ''),
    };
    const committed = async (completed: StaffQrCompletion, purchaseCompleted = Boolean(verifiedState.purchaseCompleted)): Promise<StaffQrState> => {
      try {
        const fresh = await resolve(token, branchId, businessId);
        return { ...verifiedState, result: fresh.result, success: true, purchaseCompleted, completed };
      } catch {
        // The write has already committed. Do not report it as a failed purchase or redemption.
        return { token, businessId: scope.businessId, branchId: scope.branchId, purchaseRequestKey: String(form.get('idempotencyKey') ?? _prev.purchaseRequestKey ?? ''), success: true, purchaseCompleted, completed, refreshRequired: true };
      }
    };
    const operation = String(form.get('operation') ?? '');
    if (!result.loyaltyAccountId) throw new ApiError('No eligible loyalty membership.', 403);
    if (operation === 'preview') {
      if (!result.actions.includes('VALIDATE_PURCHASE') || !result.actions.includes('GRANT_LOYALTY_PROGRESS')) {
        throw new ApiError('Purchase validation is not permitted.', 403);
      }
      const purchaseAmount = previewAmountOf(form);
      const preview = await apiFetch<StaffPurchasePreviewDto>('/loyalty/actions/purchase-preview', {
        ...scope,
        method: 'POST',
        body: JSON.stringify({ customerQrToken: token, purchaseAmount }),
      });
      return { ...verifiedState, preview, previewAmount: purchaseAmount };
    }
    if (operation === 'purchase') {
      if (
        !result.actions.includes('VALIDATE_PURCHASE') ||
        !result.actions.includes('GRANT_LOYALTY_PROGRESS')
      ) {
        throw new ApiError('Purchase validation is not permitted.', 403);
      }
      await apiFetch(`/loyalty/accounts/${result.loyaltyAccountId}/purchase`, {
        ...scope,
        method: 'POST',
        body: JSON.stringify({
          purchaseAmount: Number(form.get('purchaseAmount')),
          idempotencyKey: String(form.get('idempotencyKey') ?? ''),
          channel: 'other',
        }),
      });
      return await committed('rewarded', true);
    }
    if (operation === 'redeem-entitlement') {
      // A reward the programme granted: the API re-checks business, account, branch, expiry and single use.
      if (!result.actions.includes('REDEEM_REWARD')) throw new ApiError('Reward redemption is not permitted.', 403);
      const entitlementId = String(form.get('entitlementId') ?? '').trim();
      if (!/^[0-9a-f-]{36}$/i.test(entitlementId)) throw new ApiError('Choose a reward to hand over.', 422);
      await apiFetch(`/loyalty/accounts/${result.loyaltyAccountId}/entitlements/${entitlementId}/redeem`, {
        ...scope,
        method: 'POST',
      });
      return await committed('redeemed');
    }
    if (!result.actions.includes('REDEEM_REWARD') || !['lookup', 'confirm'].includes(operation)) {
      throw new ApiError('Reward redemption is not permitted.', 403);
    }
    const code = redemptionCodeSegment(String(form.get('code') ?? ''));
    if (code === null) throw new ApiError('Enter the redemption code exactly as shown.', 422);
    const transaction = await apiFetch<LoyaltyTransactionDto>(
      `/loyalty/redemptions/${code}`,
      scope,
    );
    // The existing endpoint scopes to this business; additionally bind this
    // handoff to the freshly verified scanned customer's account.
    if (transaction.loyaltyAccountId !== result.loyaltyAccountId) {
      throw new ApiError('This reward does not belong to the scanned membership.', 403);
    }
    if (operation === 'lookup') return { ...verifiedState, transaction };
    if (
      String(form.get('reviewedCode') ?? '')
        .trim()
        .toUpperCase() !== transaction.redemptionCode
    ) {
      throw new ApiError('Review this reward code before confirming the handoff.', 409);
    }
    await apiFetch(`/loyalty/redemptions/${code}/confirm`, { ...scope, method: 'POST' });
    return await committed('redeemed');
  } catch (err) {
    return { ...verifiedState, ...failure(err) };
  }
}

/**
 * NGMP-06: opens a customer who just checked in at a kiosk in the SAME serving workflow as a phone lookup. The API re-verifies the check-in (business, branch,
 * recency, active membership) and answers in the exact shape of a phone lookup, so previews, purchases and redemptions keep their own server-side validation.
 */
export async function staffKioskCheckinAction(_prev: StaffQrState, form: FormData): Promise<StaffQrState> {
  let deadline: AbortSignal | undefined;
  try {
    const checkinId = String(form.get('checkinId') ?? '');
    const scope = await businessScope(String(form.get('branchId') ?? '').trim());
    deadline = AbortSignal.timeout(IDENTIFICATION_TIMEOUT_MS);
    const lookup = await apiFetch<LookupCustomerResultDto>('/loyalty/actions/resolve-kiosk-checkin', { ...scope, signal: deadline, method: 'POST', body: JSON.stringify({ checkinId }) });
    return { lookup, businessId: scope.businessId, branchId: scope.branchId, purchaseRequestKey: crypto.randomUUID() };
  } catch (err) {
    return failure(err);
  }
}

/**
 * HFR-11-R02 progressive recognition (counter surface). The typed partial number is normalised on the server with the selected country, and only a normalised
 * prefix of seven or more digits is sent. Candidates are this business's own members, masked, with a short-lived handle. A throttle or any failure shows no
 * candidates and says so; it never reveals whether a number exists elsewhere on the platform.
 */
export type CounterCandidatesState =
  | { status: 'ready'; candidates: LookupCandidateDto[] }
  | { status: 'throttled' }
  | { status: 'error' };
export async function counterCandidatesAction(raw: string, countryIso: string, branchId: string): Promise<CounterCandidatesState> {
  try {
    const normalized = normalizePhone(String(raw).slice(0, 40), countryIso, { prefix: true });
    if (!normalized.ok) return { status: 'ready', candidates: [] };
    const scope = await businessScope(String(branchId).trim());
    const body = await apiFetch<{ candidates: LookupCandidateDto[] }>('/loyalty/actions/lookup-candidates', { ...scope, method: 'POST', body: JSON.stringify({ prefix: normalized.e164 }) });
    return Array.isArray(body?.candidates) ? { status: 'ready', candidates: body.candidates.slice(0, 5) } : { status: 'error' };
  } catch (err) {
    rethrowControlFlow(err);
    return err instanceof ApiError && err.status === 429 ? { status: 'throttled' } : { status: 'error' };
  }
}

/** Opens one candidate in the existing serving workflow: the same lookup shape (signed token, business card) as a phone lookup. */
export async function staffCandidateAction(_prev: StaffQrState, form: FormData): Promise<StaffQrState> {
  let deadline: AbortSignal | undefined;
  try {
    const handle = String(form.get('handle') ?? '');
    const scope = await businessScope(String(form.get('branchId') ?? '').trim());
    deadline = AbortSignal.timeout(IDENTIFICATION_TIMEOUT_MS);
    const lookup = await apiFetch<LookupCustomerResultDto>('/loyalty/actions/resolve-candidate', { ...scope, signal: deadline, method: 'POST', body: JSON.stringify({ handle }) });
    return { lookup, businessId: scope.businessId, branchId: scope.branchId, purchaseRequestKey: crypto.randomUUID() };
  } catch (err) {
    return failure(err);
  }
}

// A single state owner also preserves the resolved menu across native form
// submissions before hydration. Previous state never grants authorization.
export async function staffUnifiedQrAction(
  prev: StaffQrState,
  form: FormData,
): Promise<StaffQrState> {
  if (form.get('operation') === 'resolve') return resolveStaffQrAction(prev, form);
  if (form.get('operation') === 'kiosk-checkin') return staffKioskCheckinAction(prev, form);
  if (form.get('operation') === 'candidate-resolve') return staffCandidateAction(prev, form);
  if (form.get('operation') === 'lookup-purchase') return staffLookupPurchaseAction(prev, form);
  if (form.get('operation') === 'lookup-preview') return staffLookupPreviewAction(prev, form);
  return staffQrTransactionAction(
    String(form.get('token') ?? ''),
    String(form.get('branchId') ?? ''),
    String(form.get('businessId') ?? ''),
    prev,
    form,
  );
}


/**
 * TCSA counter tickets: the identified customer's active campaign tickets, and applying one to the purchase just recorded. Both calls use the signed lookup token
 * (the customer is never chosen by the client) and the cashier's own branch scope. While the feature is off the API answers 404, which is shown as "no tickets" only
 * in the sense that the panel stays hidden; a real failure is reported, never as an empty list.
 */
export type CounterTicketsState = { status: 'ready'; tickets: CounterTicket[] } | { status: 'off' } | { status: 'error' };
export type CounterRedeemState = { status: 'idle' } | ({ status: 'redeemed' } & CounterRedemption) | { status: 'denied' } | { status: 'error' };

export async function counterTicketsAction(lookupToken: string, businessId: string, branchId: string): Promise<CounterTicketsState> {
  try {
    const scope = await businessScope(branchId, businessId);
    const body = await apiFetch<unknown>('/loyalty/actions/customer-tickets', { ...scope, method: 'POST', body: JSON.stringify({ lookupToken }) });
    const tickets = parseCounterTickets(body);
    return tickets ? { status: 'ready', tickets } : { status: 'error' };
  } catch (err) {
    rethrowControlFlow(err);
    return err instanceof ApiError && err.status === 404 ? { status: 'off' } : { status: 'error' };
  }
}

export async function counterRedeemAction(lookupToken: string, ticketId: string, purchaseKey: string, businessId: string, branchId: string): Promise<CounterRedeemState> {
  try {
    const scope = await businessScope(branchId, businessId);
    const body = await apiFetch<unknown>('/loyalty/actions/redeem-ticket', { ...scope, method: 'POST', body: JSON.stringify({ lookupToken, ticketId, purchaseKey }) });
    const done = parseCounterRedemption(body);
    return done ? { status: 'redeemed', ...done } : { status: 'error' };
  } catch (err) {
    rethrowControlFlow(err);
    return err instanceof ApiError && (err.status === 404 || err.status === 409) ? { status: 'denied' } : { status: 'error' };
  }
}

export type ProductOffersState = { status: 'ready'; offers: CounterProductOffer[] } | { status: 'off' } | { status: 'error' };
export type ProductSaleState = { status: 'idle' } | ({ status: 'confirmed' } & CounterProductSale) | { status: 'exhausted' } | { status: 'denied' } | { status: 'error' };

export async function productOffersAction(lookupToken: string, businessId: string, branchId: string): Promise<ProductOffersState> {
  try {
    const scope = await businessScope(branchId, businessId);
    const body = await apiFetch<unknown>('/loyalty/actions/customer-product-offers', { ...scope, method: 'POST', body: JSON.stringify({ lookupToken }) });
    const offers = parseProductOffers(body);
    return offers ? { status: 'ready', offers } : { status: 'error' };
  } catch (err) {
    rethrowControlFlow(err);
    return err instanceof ApiError && err.status === 404 ? { status: 'off' } : { status: 'error' };
  }
}

/** The cashier sends only what it can see: the ticket, the units and the promotional price shown on screen. The API compares the price with the campaign and decides everything else. */
export async function confirmProductSaleAction(lookupToken: string, ticketId: string, units: number, promoUnitMinor: number, idempotencyKey: string, businessId: string, branchId: string): Promise<ProductSaleState> {
  try {
    const scope = await businessScope(branchId, businessId);
    const body = await apiFetch<unknown>('/loyalty/actions/confirm-product-sale', { ...scope, method: 'POST', body: JSON.stringify({ lookupToken, ticketId, units, promoUnitMinor, idempotencyKey }) });
    const sale = parseProductSale(body);
    return sale ? { status: 'confirmed', ...sale } : { status: 'error' };
  } catch (err) {
    rethrowControlFlow(err);
    if (err instanceof ApiError && err.code === 'ALLOCATION_EXHAUSTED') return { status: 'exhausted' };
    return err instanceof ApiError && [404, 409].includes(err.status) ? { status: 'denied' } : { status: 'error' };
  }
}
