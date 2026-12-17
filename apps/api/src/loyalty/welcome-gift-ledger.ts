import { sql, type SQLWrapper } from 'drizzle-orm';

/** NOTIFY-01D: one reserved, domain-separated ledger identity per existing loyalty account.
 * No onboarding event identifier or extra customer data is copied into permanent history.
 * The UUID primary key is the database backstop; the account lock serializes concurrent grants.
 * SHA-256 is a built-in PostgreSQL function, not an extension or security credential. */
export function welcomeGiftLedgerId(accountId: SQLWrapper) {
  return sql<string>`overlay(overlay(substr(encode(sha256(convert_to('tentaship:welcome-gift:v1:' || (${accountId})::text, 'UTF8')), 'hex'), 1, 32) placing '8' from 13 for 1) placing 'a' from 17 for 1)::uuid`;
}

export const WELCOME_GIFT_NOTE = 'Welcome gift';
