import { describe, expect, it } from 'vitest';
import config from '../../next.config';
import { crossesCameraBoundary, isCameraPath } from './camera-routes';

async function allowsCamera(path: string): Promise<boolean> {
  const rules = await (config as unknown as { headers: () => Promise<{ source: string; headers: { key: string; value: string }[] }[]> }).headers();
  let value = '';
  for (const rule of rules) {
    const pattern = new RegExp('^' + rule.source.replace(/\/:path\*$/, '(?:/.*)?').replace(/\//g, '\\/') + '$');
    if (!pattern.test(path)) continue;
    for (const h of rule.headers) if (h.key === 'Permissions-Policy') value = h.value;
  }
  return /camera=\(self\)/.test(value);
}

describe('isCameraPath', () => {
  it.each(['/dashboard/loyalty/scan', '/dashboard/loyalty/scan?x=1', '/cashier', '/cashier/redeem', '/cashier/#a', '/loyalty/dashboard', '/loyalty/dashboard?x=1', '/loyalty/dashboard/loyalties', '/loyalty/dashboard/loyalties#a'])(
    'treats %s as a camera page',
    (href) => expect(isCameraPath(href)).toBe(true),
  );
  it.each(['/dashboard', '/dashboard/loyalty', '/dashboard/loyalty/scanner', '/cashierx', '/loyalty/dashboard/qr', '/loyalty/dashboard/loyaltiesx', '/loyalty/dashboard/loyalties/x', '/support'])(
    'does not treat %s as a camera page',
    (href) => expect(isCameraPath(href)).toBe(false),
  );
  it('requires a new document when entering or leaving the customer wallet', () => {
    expect(crossesCameraBoundary('/loyalty/dashboard/community', '/loyalty/dashboard')).toBe(true);
    expect(crossesCameraBoundary('/loyalty/dashboard', '/loyalty/dashboard/profile')).toBe(true);
    expect(crossesCameraBoundary('/loyalty/dashboard/qr', '/loyalty/dashboard/profile')).toBe(false);
  });
  it('requires a new document into and out of the wallet page that hosts the scanner (QR-SCAN-REPAIR-02)', () => {
    for (const other of ['/loyalty/dashboard/community', '/loyalty/dashboard/qr', '/loyalty/dashboard/profile/account', '/loyalty/dashboard/settlements']) {
      expect(crossesCameraBoundary(other, '/loyalty/dashboard/loyalties'), other).toBe(true);
      expect(crossesCameraBoundary('/loyalty/dashboard/loyalties', other), other).toBe(true);
    }
  });
  it('agrees with the routes next.config.ts actually allows the camera on', async () => {
    for (const path of ['/dashboard/loyalty/scan', '/cashier', '/cashier/redeem', '/dashboard', '/dashboard/loyalty', '/support', '/loyalty/dashboard/qr', '/loyalty/dashboard', '/loyalty/dashboard/loyalties', '/loyalty/dashboard/community', '/loyalty/dashboard/profile', '/loyalty/dashboard/settlements']) {
      expect(isCameraPath(path), path).toBe(await allowsCamera(path));
    }
  });
});
