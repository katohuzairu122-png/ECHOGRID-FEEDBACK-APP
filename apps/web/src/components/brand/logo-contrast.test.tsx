import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Logo } from './logo';

describe('Logo on dark backgrounds', () => {
  it('horizontal-dark renders the whole wordmark in light colours (no dark text on the dark footer)', () => {
    const { container } = render(<Logo variant="horizontal-dark" />);
    const spans = [...container.querySelectorAll('span span span')];
    const tenta = spans.find((s) => s.textContent === 'Tenta')!;
    const ship = spans.find((s) => s.textContent === 'ship')!;
    expect(tenta.className).toContain('text-white');
    expect(tenta.className).not.toContain('text-neutral-900');
    expect(ship.className).toContain('text-brand-400');
  });
  it('the default horizontal logo keeps its dark text for light backgrounds', () => {
    const { container } = render(<Logo variant="horizontal" />);
    expect([...container.querySelectorAll('span')].find((s) => s.textContent === 'Tenta')!.className).toContain('text-neutral-900');
  });
});

describe('LogoMark outline', () => {
  it('every mark on a page owns a distinct gradient id, so a hidden copy cannot break the outline of the others', () => {
    const { container } = render(<><Logo variant="horizontal" /><Logo variant="horizontal-dark" /><Logo variant="icon" /></>);
    const ids = [...container.querySelectorAll('linearGradient')].map((g) => g.id);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    for (const path of container.querySelectorAll('svg > path')) {
      expect(path.getAttribute('stroke')).toMatch(/^url\(#[\w-]+\) #10b981$/);
      expect(ids).toContain(/url\(#([\w-]+)\)/.exec(path.getAttribute('stroke')!)![1]);
    }
  });
});
