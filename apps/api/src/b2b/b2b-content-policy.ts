import { AppError } from '../lib/errors';

/** Prevent direct personal contact details from entering B2B-visible or moderation text. */
export function rejectB2bPersonalContact(text: string): void {
  if (
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(text) ||
    /(?:\+?\d[\d().\s-]{7,}\d)/.test(text)
  ) {
    throw new AppError(
      'Do not include customer or personal contact details in Business Network content.',
      422,
      'B2B_PERSONAL_CONTACT_RESTRICTED',
    );
  }
}
