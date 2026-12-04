import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

/** OD-35 guard: es/fr/ar must keep key, ICU-argument and rich-text-tag parity with English, with no empty values and no certification claims. Automated review only; it is not native-speaker certification. */
describe('translation structure (es, fr, ar)', () => {
  it('has no structural problems against en', () => {
    const script = resolve(process.cwd(), 'scripts/i18n-review.mjs');
    expect(() => execFileSync('node', [script], { stdio: 'pipe' })).not.toThrow();
  });
});
