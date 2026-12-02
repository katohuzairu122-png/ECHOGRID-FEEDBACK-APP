import { AppError } from '../lib/errors';
import type { IdentityLinkRepository } from '../repositories/identity-link.repository';

/**
 * CX-27/30: secure linking of ONE customer identity to ONE business user, with password re-entry as the proof of control.
 *
 * Rules (owner ruling 2026-12-01): matching email or phone alone never links; the person must re-enter the OTHER account's
 * password; a link grants no session and no privilege (every switch re-asks that account's password); managed cashier
 * identities and platform administrators can never be linked (enforced by the credential check); every failure to prove control
 * is the same generic error, so the endpoints cannot be used to learn which accounts exist.
 */
export type LinkOrigin = 'customer_session' | 'staff_session';

export interface IdentityLinkVerifiers {
  /** Business credentials by email+password (verification only, no session). */
  staff(email: string, password: string): Promise<{ userId: string } | null>;
  /** Customer credentials by verified email+password (verification only, no session). */
  customer(email: string, password: string): Promise<{ customerId: string } | null>;
  ownStaff(userId: string, password: string): Promise<boolean>;
  ownCustomer(customerId: string, password: string): Promise<boolean>;
}

export interface LinkedAccountView {
  linked: boolean;
  /** The other account's login email: shown only to the signed-in owner of an ACTIVE link, to pre-fill the switch form. */
  otherLoginEmail: string | null;
}

export interface IdentityLinkLookups {
  userEmail(userId: string): Promise<string | null>;
  customerEmail(customerId: string): Promise<string | null>;
}

const invalid = () => new AppError('The details could not be verified.', 400, 'IDENTITY_LINK_INVALID');

export class IdentityLinkService {
  constructor(
    private readonly links: Pick<IdentityLinkRepository, 'findActiveForCustomer' | 'findActiveForUser' | 'create' | 'revoke'>,
    private readonly verify: IdentityLinkVerifiers,
    private readonly lookups: IdentityLinkLookups,
  ) {}

  /** Customer session signed in; the business email and password were re-entered. */
  async linkFromCustomer(input: { customerId: string; businessEmail: string; businessPassword: string }) {
    const staff = await this.verify.staff(input.businessEmail.trim().toLowerCase(), input.businessPassword);
    if (!staff) throw invalid();
    return this.create(input.customerId, staff.userId, 'customer_session');
  }

  /** Business session signed in; the customer email and password were re-entered. */
  async linkFromStaff(input: { userId: string; customerEmail: string; customerPassword: string }) {
    const customer = await this.verify.customer(input.customerEmail.trim().toLowerCase(), input.customerPassword);
    if (!customer) throw invalid();
    return this.create(customer.customerId, input.userId, 'staff_session');
  }

  private async create(customerId: string, userId: string, via: LinkOrigin) {
    // Both sides must be free: one active link per customer and per user (the database also enforces it).
    if ((await this.links.findActiveForCustomer(customerId)) || (await this.links.findActiveForUser(userId))) {
      throw new AppError('One of these accounts is already linked.', 409, 'IDENTITY_LINK_CONFLICT');
    }
    try {
      return await this.links.create({ customerId, userId, linkedVia: via });
    } catch {
      throw new AppError('One of these accounts is already linked.', 409, 'IDENTITY_LINK_CONFLICT');
    }
  }

  async statusForCustomer(customerId: string): Promise<LinkedAccountView> {
    const link = await this.links.findActiveForCustomer(customerId);
    return link ? { linked: true, otherLoginEmail: await this.lookups.userEmail(link.userId) } : { linked: false, otherLoginEmail: null };
  }

  async statusForUser(userId: string): Promise<LinkedAccountView> {
    const link = await this.links.findActiveForUser(userId);
    return link ? { linked: true, otherLoginEmail: await this.lookups.customerEmail(link.customerId) } : { linked: false, otherLoginEmail: null };
  }

  /** Unlinking is a sensitive action: the signed-in account's own current password is required again. */
  async unlinkFromCustomer(input: { customerId: string; currentPassword: string }): Promise<void> {
    if (!(await this.verify.ownCustomer(input.customerId, input.currentPassword))) throw invalid();
    const link = await this.links.findActiveForCustomer(input.customerId);
    if (!link || !(await this.links.revoke(link.id, 'customer_session'))) throw new AppError('No linked account.', 404, 'IDENTITY_LINK_NOT_FOUND');
  }

  async unlinkFromStaff(input: { userId: string; currentPassword: string }): Promise<void> {
    if (!(await this.verify.ownStaff(input.userId, input.currentPassword))) throw invalid();
    const link = await this.links.findActiveForUser(input.userId);
    if (!link || !(await this.links.revoke(link.id, 'staff_session'))) throw new AppError('No linked account.', 404, 'IDENTITY_LINK_NOT_FOUND');
  }
}
