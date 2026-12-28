import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, openSecret, sealSecret, totpCode, verifyTotp } from './totp';

describe('RFC 6238 TOTP', () => {
  const rfcSecret = new TextEncoder().encode('12345678901234567890');
  it('matches the RFC 6238 SHA-1 test vectors (6-digit truncation)', async () => {
    expect(await totpCode(rfcSecret, Math.floor(59 / 30))).toBe('287082');
    expect(await totpCode(rfcSecret, Math.floor(1111111109 / 30))).toBe('081804');
    expect(await totpCode(rfcSecret, Math.floor(1234567890 / 30))).toBe('005924');
  });
  it('accepts one step of skew, rejects two, and reports the matched step', async () => {
    const now = 1_700_000_000_000; const step = Math.floor(now / 30000);
    expect(await verifyTotp(rfcSecret, await totpCode(rfcSecret, step), now)).toBe(step);
    expect(await verifyTotp(rfcSecret, await totpCode(rfcSecret, step - 1), now)).toBe(step - 1);
    expect(await verifyTotp(rfcSecret, await totpCode(rfcSecret, step + 2), now)).toBeNull();
    expect(await verifyTotp(rfcSecret, '12345', now)).toBeNull();
    expect(await verifyTotp(rfcSecret, 'abcdef', now)).toBeNull();
  });
  it('base32 round-trips', () => { const s = new Uint8Array([1, 2, 3, 250, 251, 252, 0, 9]); expect(base32Decode(base32Encode(s))).toEqual(s); });
  it('seals a secret to one user: wrong key or wrong user cannot open it', async () => {
    const sealed = await sealSecret(rfcSecret, 'k1', 'user-a');
    expect(await openSecret(sealed, 'k1', 'user-a')).toEqual(rfcSecret);
    await expect(openSecret(sealed, 'k2', 'user-a')).rejects.toBeDefined();
    await expect(openSecret(sealed, 'k1', 'user-b')).rejects.toBeDefined();
    expect(sealed).not.toContain(Buffer.from(rfcSecret).toString('base64'));
  });
});
