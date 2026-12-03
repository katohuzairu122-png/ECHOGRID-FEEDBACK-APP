import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'src/app/login/login.module.css'), 'utf8');
const night = css.slice(css.indexOf('STG-REPAIR-02'));

function lum(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number]; return (hi + 0.05) / (lo + 0.05); };
// Reads the declared colour of a Night rule, so the assertion tracks the file rather than a copy of it.
function colour(selector: string, prop: string) {
  const start = night.indexOf(selector);
  expect(start, `missing Night rule ${selector}`).toBeGreaterThan(-1);
  const block = night.slice(start, night.indexOf('}', start));
  const m = block.match(new RegExp(`(?:^|[\\s;{])${prop}:\\s*(#[0-9a-fA-F]{6})`));
  expect(m, `${selector} has no ${prop}`).not.toBeNull();
  return m![1]!;
}

describe('sign-in Night mode (STG-REPAIR-02)', () => {
  const panel = colour(":global(html[data-theme='dark']) .page {", 'background');
  it('has a dark form panel (Day mode keeps its white panel)', () => {
    expect(lum(panel)).toBeLessThan(0.05);
    expect(css.slice(0, css.indexOf('STG-REPAIR-02'))).toContain('background: #fff;');
  });
  it.each([
    ['page text', colour(":global(html[data-theme='dark']) .page {", 'color'), panel],
    ['muted text', colour(":global(html[data-theme='dark']) .formHeader > p:last-child", 'color'), panel],
    ['field labels', colour(":global(html[data-theme='dark']) .page label {", 'color'), panel],
    ['links and eyebrow', colour(":global(html[data-theme='dark']) .textLink", 'color'), panel],
    ['input text', colour(":global(html[data-theme='dark']) .page .input {", 'color'), colour(":global(html[data-theme='dark']) .page .input {", 'background')],
    ['input placeholder', colour(":global(html[data-theme='dark']) .page .input::placeholder", 'color'), colour(":global(html[data-theme='dark']) .page .input {", 'background')],
    ['error message', colour(":global(html[data-theme='dark']) .error {", 'color'), colour(":global(html[data-theme='dark']) .error {", 'background')],
  ])('%s meets WCAG AA (4.5:1)', (_name, fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
});
