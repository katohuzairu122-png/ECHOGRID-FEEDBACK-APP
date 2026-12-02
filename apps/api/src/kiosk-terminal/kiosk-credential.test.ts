import { describe, expect, it } from 'vitest';
import { displayRef, hashSecret, newCredential, parseCredential, sameHash } from './kiosk-credential';

const PEPPER = 'p'.repeat(40);
const ID = '123e4567-e89b-42d3-a456-426614174000';

describe('kiosk credentials', () => {
  it('round-trips through the Kiosk scheme and carries the terminal id', () => {
    const { credential, secret } = newCredential(ID);
    expect(credential.startsWith('kt_123e4567e89b42d3a456426614174000.')).toBe(true);
    expect(parseCredential(`Kiosk ${credential}`)).toEqual({ terminalId: ID, secret });
  });
  it('is 256 bits of secret and never repeats', () => {
    const a = newCredential(ID); const b = newCredential(ID);
    expect(a.secret).toHaveLength(43);
    expect(a.secret).not.toBe(b.secret);
  });
  it('accepts ONLY the Kiosk scheme: Bearer, Basic, raw, malformed and empty are refused', () => {
    const { credential } = newCredential(ID);
    for (const h of [undefined, null, '', credential, `Bearer ${credential}`, `Basic ${credential}`, 'Kiosk ', 'Kiosk kt_short.x', `kiosk ${credential}`, `Kiosk ${credential}x`, `Kiosk ${credential} extra`]) {
      expect(parseCredential(h as string | undefined)).toBeNull();
    }
  });
  it('hashes with the pepper (keyed): different pepper or secret gives a different hash; a short pepper is refused', async () => {
    const h = await hashSecret('s'.repeat(43), PEPPER);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toBe(await hashSecret('s'.repeat(43), 'q'.repeat(40)));
    expect(h).not.toBe(await hashSecret('t'.repeat(43), PEPPER));
    expect(h).toBe(await hashSecret('s'.repeat(43), PEPPER));
    await expect(hashSecret('x', 'short')).rejects.toThrow();
    await expect(hashSecret('x', '')).rejects.toThrow();
  });
  it('compares hashes in constant form', () => {
    expect(sameHash('a'.repeat(64), 'a'.repeat(64))).toBe(true);
    expect(sameHash('a'.repeat(64), `${'a'.repeat(63)}b`)).toBe(false);
    expect(sameHash('a', 'aa')).toBe(false);
  });
  it('display reference is opaque, stable and business-scoped', async () => {
    const a = await displayRef('biz1', 'cust1');
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).toBe(await displayRef('biz1', 'cust1'));
    expect(a).not.toBe(await displayRef('biz2', 'cust1'));
    expect(a).not.toContain('cust1');
  });
});
