import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * Night mode gives the workspace a light default text colour. A pale notice panel (bg-amber-50) that does not name its own dark text colour
 * inherits that light colour and becomes unreadable (kiosk credential notice, found in staging review). Every such panel must say text-amber-9xx.
 * The full-screen kiosk terminal is a separate surface and is exempt.
 */
const EXEMPT = new Set([path.join('components', 'kiosk', 'kiosk-terminal.tsx')]);
const SRC = path.resolve(__dirname, '..');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.tsx') && !p.endsWith('.test.tsx')) out.push(p);
  }
  return out;
}

describe('pale notice panels name their own text colour', () => {
  it('every bg-amber-50 panel also sets text-amber-9xx', () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      if (EXEMPT.has(path.relative(SRC, file))) continue;
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        if (line.includes('bg-amber-50') && !/text-amber-9\d\d/.test(line)) offenders.push(`${path.relative(SRC, file)}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
