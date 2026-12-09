import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Night mode inverts the neutral scale (`--color-neutral-900` becomes near-white). A button styled `bg-neutral-900 text-white` is therefore
 * white-on-white at night and looks disabled (the survey builder's "Next" in production acceptance). Primary actions must use `ws-solid`
 * (or the Button primitive), which has theme-aware background and foreground.
 */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}

describe('night-mode contrast guard', () => {
  it('no component pairs bg-neutral-900 with text-white', () => {
    const offenders = sources(join(__dirname, '..')).filter((file) => /bg-neutral-900[^'"`]*text-white|text-white[^'"`]*bg-neutral-900/.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
