import { describe, expect, it } from 'vitest';
import { contactSettingsSchema } from './b2b-commercial-contacts';

const no = { publish: false } as const;
const draft = { version: 0, telephone: no, email: no, whatsapp: no, website: no, address: no };
describe('commercial contacts require a distinct consent per field', () => {
  it('allows revoking all fields without retaining unconsented values', () => {
    expect(contactSettingsSchema.parse(draft)).toEqual(draft);
    expect(contactSettingsSchema.safeParse({ ...draft, email: { publish: false, value: 'private@example.test' } }).success).toBe(false);
  });
  it('rejects non-HTTPS, credentialed and internal commercial website links', () => {
    for (const value of ['http://example.test', 'https://jane:secret@example.test', 'https://host.local/', 'javascript:void(0)']) {
      expect(contactSettingsSchema.safeParse({ ...draft, website: { publish: true, value } }).success).toBe(false);
    }
    expect(contactSettingsSchema.parse({ ...draft, website: { publish: true, value: 'https://example.test/' } }).website).toEqual({ publish: true, value: 'https://example.test/' });
  });
});
