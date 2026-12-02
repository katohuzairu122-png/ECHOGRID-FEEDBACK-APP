import { describe, expect, it } from 'vitest';
import { buildWalletPass, SyntheticWalletProvider, WalletPassError, type WalletPassInput } from './wallet-pass';

const ok: WalletPassInput = { serial: 'acct_000001', businessName: 'Brew Club', programmeName: 'Coffee stamps', holderDisplayName: 'Sam', tierName: 'Gold', points: 120, balanceText: '12.500', backgroundColor: '#112233', textColor: '#ffffff', barcodeToken: 'tok_0123456789abcdef', termsText: 'One per visit.' };
const bad = (over: Partial<WalletPassInput>) => { try { buildWalletPass({ ...ok, ...over }); return 'ok'; } catch (e) { return e instanceof WalletPassError ? e.field : 'other'; } };

describe('buildWalletPass', () => {
  it('builds a neutral descriptor carrying only display data and an opaque barcode token', () => {
    const p = buildWalletPass(ok);
    expect(p).toMatchObject({ serial: 'acct_000001', organizationName: 'Brew Club', primary: { label: 'points', value: 120 }, barcode: { format: 'qr', token: 'tok_0123456789abcdef' } });
    expect(p.secondary).toEqual([{ label: 'tier', value: 'Gold' }, { label: 'balance', value: '12.500' }]);
    expect(Object.keys(p).sort()).toEqual(['barcode', 'colors', 'description', 'holder', 'organizationName', 'primary', 'schemaVersion', 'secondary', 'serial', 'terms']);
  });
  it('omits optional fields cleanly', () => {
    const p = buildWalletPass({ ...ok, tierName: undefined, balanceText: undefined, termsText: undefined });
    expect(p.secondary).toEqual([]);
    expect(p.terms).toBe('');
  });
  it('rejects invalid values by field name', () => {
    expect(bad({ serial: 'x' })).toBe('serial');
    expect(bad({ barcodeToken: 'short' })).toBe('barcodeToken');
    expect(bad({ backgroundColor: 'red' })).toBe('backgroundColor');
    expect(bad({ points: -1 })).toBe('points');
    expect(bad({ points: 1.5 })).toBe('points');
    expect(bad({ balanceText: '1.2345' })).toBe('balanceText');
    expect(bad({ balanceText: '1e3' })).toBe('balanceText');
    expect(bad({ holderDisplayName: '' })).toBe('holderDisplayName');
    expect(bad({ holderDisplayName: 'x'.repeat(61) })).toBe('holderDisplayName');
    expect(bad({ termsText: 'bad\u0000text' })).toBe('termsText');
    expect(bad({ businessName: '<script>' })).toBe('businessName');
  });
  it('has no field for contact details', () => {
    expect(JSON.stringify(buildWalletPass(ok))).not.toMatch(/phone|email|address/i);
  });
});

describe('SyntheticWalletProvider', () => {
  it('records in memory, returns a synthetic location, and revokes', async () => {
    const provider = new SyntheticWalletProvider();
    const pass = buildWalletPass(ok);
    expect(await provider.publish(pass)).toEqual({ location: 'synthetic://wallet/acct_000001' });
    expect(provider.published.size).toBe(1);
    expect(await provider.revoke('acct_000001')).toBe(true);
    expect(await provider.revoke('acct_000001')).toBe(false);
  });
});
