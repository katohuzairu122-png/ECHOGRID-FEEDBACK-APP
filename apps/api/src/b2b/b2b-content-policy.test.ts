import { describe, expect, it } from 'vitest';
import { rejectB2bPersonalContact } from './b2b-content-policy';

describe('B2B personal-contact content policy', () => {
  it('rejects email addresses and phone numbers in network and report text', () => {
    for (const text of [
      'Contact me at person@example.com',
      'Call me at +965 5555 1234',
      'Customer phone: 0772-123-456',
    ]) {
      expect(() => rejectB2bPersonalContact(text)).toThrowError(
        expect.objectContaining({ code: 'B2B_PERSONAL_CONTACT_RESTRICTED' }),
      );
    }
  });

  it('allows moderation context without direct personal contact details', () => {
    expect(() =>
      rejectB2bPersonalContact('The listing claims a partnership that does not exist.'),
    ).not.toThrow();
  });
});
