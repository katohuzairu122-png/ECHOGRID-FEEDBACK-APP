import { describe, expect, it } from 'vitest';
import { sweepTcsaExpiry } from './tcsa-expiry';

describe('sweepTcsaExpiry (TCSA-09F)', () => {
  it('is a no-op that never opens a database connection unless TCSA_COMMERCIAL_ENABLED is exactly "true"', async () => {
    for (const v of [undefined, 'false', 'TRUE', '1', ' true']) {
      // No HYPERDRIVE binding: an attempt to connect would throw.
      await expect(sweepTcsaExpiry({ TCSA_COMMERCIAL_ENABLED: v } as never)).resolves.toBe(0);
    }
  });
});
