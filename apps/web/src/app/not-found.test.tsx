import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const back = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ back }) }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => (key === 'back' ? 'Back' : key) }));

import NotFound from './not-found';

describe('app 404', () => {
  afterEach(cleanup);
  it('is not a dead end: it offers a Back action', () => {
    render(<NotFound />);
    expect(screen.getByRole('status').textContent).toMatch(/404/);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(back).toHaveBeenCalledOnce();
  });
});
