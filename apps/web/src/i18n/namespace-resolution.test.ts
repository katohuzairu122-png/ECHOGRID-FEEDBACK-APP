import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadMessages } from './load-messages';
import { INTENDED_UI_LOCALES } from '@echo-grid-feedback/shared-types';

/**
 * CCP-FINAL-08: every literal namespace passed to useTranslations()/getTranslations() must resolve in the messages the APP actually loads (loadMessages nests each
 * file under its file name, e.g. `loyalty.kioskTerminals`, not `kioskTerminals`). Component tests that hand-build a message object cannot see a wrong namespace,
 * which shipped three screens that showed raw message keys. This test resolves each namespace against the real loaded messages.
 */
const SRC = join(__dirname, '..');
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === 'node_modules' ? [] : walk(p);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [p] : [];
  });
}
const resolvePath = (messages: unknown, path: string): unknown => path.split('.').reduce<unknown>((acc, key) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[key] : undefined), messages);

describe('translation namespaces resolve in the loaded messages', () => {
  const uses: Array<{ file: string; ns: string }> = [];
  for (const file of walk(SRC)) {
    if (file.endsWith('load-messages.ts')) continue; // its comments quote a placeholder namespace
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/\b(?:useTranslations|getTranslations)\(\s*'([^'`$]+)'\s*\)/g)) uses.push({ file: file.slice(SRC.length + 1), ns: m[1]! });
  }
  it('finds namespace uses to check', () => { expect(uses.length).toBeGreaterThan(50); });
  for (const locale of INTENDED_UI_LOCALES) {
    it(`${locale}: every namespace exists`, async () => {
      const messages = await loadMessages(locale, true);
      const missing = uses.filter((u) => { const v = resolvePath(messages, u.ns); return !v || typeof v !== 'object'; }).map((u) => `${u.file}: ${u.ns}`);
      expect(missing).toEqual([]);
    });
  }
});
