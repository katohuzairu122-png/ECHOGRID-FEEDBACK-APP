import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShowcaseCarousel } from './showcase-carousel';

const labels = { region: 'Businesses', previous: 'Previous', next: 'Next', view: 'View' };

describe('ShowcaseCarousel', () => {
  afterEach(() => vi.restoreAllMocks());

  it('lists two different businesses that share a name without a duplicate-key warning (the handle is the key)', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <ShowcaseCarousel
        businesses={[
          { handle: 'aaaaaaaaaaaaaaaaaaaaaa', name: 'Cafe Aroma', category: null },
          { handle: 'bbbbbbbbbbbbbbbbbbbbbb', name: 'Cafe Aroma', category: null },
        ]}
        labels={labels}
      />,
    );
    expect(screen.getAllByRole('heading', { name: 'Cafe Aroma' })).toHaveLength(2);
    expect(error.mock.calls.filter((call) => String(call[0]).includes('same key'))).toHaveLength(0);
  });

  it('still renders entries that carry no handle', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<ShowcaseCarousel businesses={[{ name: 'Cafe Aroma', category: null }, { name: 'Cafe Aroma', category: null }]} labels={labels} />);
    expect(screen.getAllByRole('heading', { name: 'Cafe Aroma' })).toHaveLength(2);
    expect(error.mock.calls.filter((call) => String(call[0]).includes('same key'))).toHaveLength(0);
  });
});
