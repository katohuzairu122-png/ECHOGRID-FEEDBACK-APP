/**
 * CONT-16: terminal registry and check-in recording. A check-in is a VISIT RECORD ONLY: it never creates a purchase, points, a reward or any ledger entry, and a
 * customer QR scan is an identity claim, never proof of purchase. Every check is re-made per request against current rows (terminal active, customer active and
 * QR not revoked, active membership of THIS business, active loyalty account), so revocation and suspension take effect on the very next request.
 */
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { branches } from '../db/schema/branches';
import { customers } from '../db/schema/customers';
import { businessCustomerMemberships } from '../db/schema/business-customer-memberships';
import { loyaltyAccounts } from '../db/schema/loyalty-accounts';
import { kioskCheckins, kioskTerminals } from '../db/schema/kiosk';
import { verifyCustomerQrToken, isCustomerQrRevoked } from '../qr/customer-qr-token';
import { AppError } from '../lib/errors';
import { displayRef, hashSecret, newCredential, sameHash } from './kiosk-credential';

/** The same customer is not recorded twice at one business inside this window (duplicate-operation prevention). A code constant, not configuration. */
export const KIOSK_DUPLICATE_WINDOW_MS = 10 * 60_000;
export const MAX_TERMINALS_PER_BUSINESS = 50;
const NONCE = /^[A-Za-z0-9_-]{16,64}$/;

export interface KioskPrincipal { terminalId: string; businessId: string; branchId: string }
/** What a staff user may see of a terminal: never the credential hash. */
export type TerminalView = Omit<typeof kioskTerminals.$inferSelect, 'credentialHash'>;
const view = ({ credentialHash: _hash, ...rest }: typeof kioskTerminals.$inferSelect): TerminalView => rest;

export class KioskService {
  constructor(private readonly db: Db) {}

  /** Registers a terminal and returns its credential ONCE. */
  async register(businessId: string, actor: string, input: { label: string; branchId: string }, pepper: string): Promise<{ terminal: TerminalView; credential: string }> {
    const label = input.label.trim();
    if (label.length < 1 || label.length > 60) throw new AppError('The label must be 1 to 60 characters.', 422, 'KIOSK_INVALID');
    const [branch] = await this.db.select({ id: branches.id }).from(branches).where(and(eq(branches.id, input.branchId), eq(branches.businessId, businessId))).limit(1);
    if (!branch) throw new AppError('Branch not found.', 404, 'NOT_FOUND');
    const [{ n } = { n: 0 }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(kioskTerminals).where(and(eq(kioskTerminals.businessId, businessId), eq(kioskTerminals.status, 'active')));
    if (n >= MAX_TERMINALS_PER_BUSINESS) throw new AppError('Too many active terminals. Revoke one first.', 409, 'KIOSK_LIMIT');
    const id = crypto.randomUUID();
    const { credential, secret } = newCredential(id);
    const [row] = await this.db.insert(kioskTerminals).values({ id, businessId, branchId: input.branchId, label, credentialHash: await hashSecret(secret, pepper), createdBy: actor }).returning();
    return { terminal: view(row!), credential };
  }

  async list(businessId: string): Promise<TerminalView[]> {
    const rows = await this.db.select().from(kioskTerminals).where(eq(kioskTerminals.businessId, businessId)).orderBy(desc(kioskTerminals.createdAt));
    return rows.map(view);
  }

  async revoke(businessId: string, id: string, actor: string, now: Date): Promise<TerminalView> {
    const [row] = await this.db.update(kioskTerminals).set({ status: 'revoked', revokedAt: now, revokedBy: actor }).where(and(eq(kioskTerminals.id, id), eq(kioskTerminals.businessId, businessId), eq(kioskTerminals.status, 'active'))).returning();
    if (!row) {
      const [exists] = await this.db.select({ id: kioskTerminals.id }).from(kioskTerminals).where(and(eq(kioskTerminals.id, id), eq(kioskTerminals.businessId, businessId))).limit(1);
      if (!exists) throw new AppError('Terminal not found.', 404, 'NOT_FOUND');
      throw new AppError('This terminal is already revoked.', 409, 'KIOSK_ALREADY_REVOKED');
    }
    return view(row);
  }

  async revokeAll(businessId: string, actor: string, now: Date): Promise<number> {
    const rows = await this.db.update(kioskTerminals).set({ status: 'revoked', revokedAt: now, revokedBy: actor }).where(and(eq(kioskTerminals.businessId, businessId), eq(kioskTerminals.status, 'active'))).returning({ id: kioskTerminals.id });
    return rows.length;
  }

  /** Resolves a presented credential to a principal, or null. A revoked terminal, an unknown id and a wrong secret are indistinguishable to the caller. */
  async authenticate(parsed: { terminalId: string; secret: string }, pepper: string): Promise<KioskPrincipal | null> {
    const [row] = await this.db.select().from(kioskTerminals).where(eq(kioskTerminals.id, parsed.terminalId)).limit(1);
    const expected = row?.credentialHash ?? '0'.repeat(64);
    const presented = await hashSecret(parsed.secret, pepper);
    const match = sameHash(expected, presented);
    if (!row || !match || row.status !== 'active') return null;
    return { terminalId: row.id, businessId: row.businessId, branchId: row.branchId };
  }

  /** Records one visit. Refusals use one generic message per class so a terminal cannot probe which customers exist or why a scan failed. */
  async checkin(principal: KioskPrincipal, input: { customerQrToken: string; nonce: string }, now: Date, secrets: { QR_TOKEN_SECRET: string; QR_TOKEN_SECRET_PREVIOUS?: string | undefined }): Promise<{ recorded: true; displayRef: string }> {
    if (!NONCE.test(input.nonce)) throw new AppError('A valid one-time nonce is required.', 422, 'KIOSK_INVALID');
    const refused = () => new AppError('This check-in could not be recorded.', 404, 'KIOSK_CHECKIN_REFUSED');
    let payload;
    try { payload = await verifyCustomerQrToken(input.customerQrToken, secrets.QR_TOKEN_SECRET, secrets.QR_TOKEN_SECRET_PREVIOUS); } catch { throw refused(); }
    const [customer] = await this.db.select({ id: customers.id, status: customers.status, epoch: customers.qrRevocationEpoch }).from(customers).where(eq(customers.id, payload.sub)).limit(1);
    if (!customer || customer.status !== 'active' || isCustomerQrRevoked(payload, customer.epoch)) throw refused();
    const [membership] = await this.db.select({ id: businessCustomerMemberships.id }).from(businessCustomerMemberships).where(and(eq(businessCustomerMemberships.customerId, customer.id), eq(businessCustomerMemberships.businessId, principal.businessId), eq(businessCustomerMemberships.status, 'active'))).limit(1);
    const [account] = membership ? await this.db.select({ id: loyaltyAccounts.id }).from(loyaltyAccounts).where(and(eq(loyaltyAccounts.customerId, customer.id), eq(loyaltyAccounts.businessId, principal.businessId), eq(loyaltyAccounts.status, 'active'))).limit(1) : [];
    if (!membership || !account) throw refused();
    const [recent] = await this.db.select({ id: kioskCheckins.id }).from(kioskCheckins).where(and(eq(kioskCheckins.businessId, principal.businessId), eq(kioskCheckins.customerId, customer.id), gte(kioskCheckins.createdAt, new Date(now.getTime() - KIOSK_DUPLICATE_WINDOW_MS)))).limit(1);
    if (recent) throw new AppError('This customer was already checked in a moment ago.', 409, 'KIOSK_DUPLICATE');
    try {
      await this.db.insert(kioskCheckins).values({ terminalId: principal.terminalId, businessId: principal.businessId, branchId: principal.branchId, customerId: customer.id, nonce: input.nonce, createdAt: now });
    } catch (e) {
      const text = String((e as { message?: string; cause?: { message?: string } }).message ?? '') + String((e as { cause?: { message?: string } }).cause?.message ?? '');
      if (/kiosk_checkins_terminal_nonce_uq|duplicate key/.test(text)) throw new AppError('This check-in was already submitted.', 409, 'KIOSK_REPLAY');
      if (/active terminal/.test(text)) throw refused();
      throw e;
    }
    return { recorded: true, displayRef: await displayRef(principal.businessId, customer.id) };
  }
}
