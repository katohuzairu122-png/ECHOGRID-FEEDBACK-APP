import { z } from 'zod';

/**
 * CX-27/30: linking one customer identity to one business user. Every request re-enters a password (the proof of control);
 * bodies are strict so nothing else can be smuggled in. Passwords are never returned.
 */
const email = z.string().trim().min(3).max(254).email();
const password = z.string().min(1).max(1024);

export const linkFromCustomerSchema = z.object({ businessEmail: email, businessPassword: password }).strict();
export const linkFromStaffSchema = z.object({ customerEmail: email, customerPassword: password }).strict();
export const unlinkAccountSchema = z.object({ currentPassword: password }).strict();

export type LinkFromCustomerInput = z.infer<typeof linkFromCustomerSchema>;
export type LinkFromStaffInput = z.infer<typeof linkFromStaffSchema>;
export type UnlinkAccountInput = z.infer<typeof unlinkAccountSchema>;

/** What a signed-in person sees of their own link: whether one is active, and the other account's login email to pre-fill a switch. */
export interface LinkedAccountDto {
  linked: boolean;
  otherLoginEmail: string | null;
}
