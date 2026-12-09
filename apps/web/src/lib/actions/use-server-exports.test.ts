import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A "use server" module may export ONLY async functions (and types): Next.js refuses to load any action from a file that exports a value, so every action in it
 * fails at runtime while unit tests that mock the module stay green. COMMUNITY-FINAL-01 found exactly this in the Community social actions through a real browser.
 */
const SRC = path.resolve(__dirname, '../..');
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const full = path.join(dir, name);
  return statSync(full).isDirectory() ? files(full) : /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
});

describe('"use server" modules export only async functions', () => {
  const actionFiles = files(SRC).filter((f) => /^\s*['"]use server['"]/.test(readFileSync(f, 'utf8').slice(0, 200)));
  it('finds the action modules', () => expect(actionFiles.length).toBeGreaterThan(10));
  it.each(actionFiles.map((f) => [path.relative(SRC, f), f]))('%s', (_name, file) => {
    const bad = readFileSync(file as string, 'utf8').split('\n')
      .filter((line) => /^export\s+(const|let|var|class|enum|default|function\*)\b/.test(line) || /^export\s+\{/.test(line) || /^export\s+function\b/.test(line));
    expect(bad, 'only `export async function` is allowed').toEqual([]);
  });
});
