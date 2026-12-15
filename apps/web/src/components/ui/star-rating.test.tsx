import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl as render } from '@/test-utils';
import userEvent from '@testing-library/user-event';
import { StarRating } from './star-rating';

describe('StarRating', () => {
  it('renders 5 radio options with "N of 5" accessible names', () => {
    render(<StarRating name="rating" />);
    expect(screen.getByRole('radio', { name: '1 of 5' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '5 of 5' })).toBeInTheDocument();
  });

  it('selects a star on click', async () => {
    const user = userEvent.setup();
    render(<StarRating name="rating" />);

    await user.click(screen.getByRole('radio', { name: '3 of 5' }));

    expect(screen.getByRole('radio', { name: '3 of 5' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '5 of 5' })).not.toBeChecked();
  });

  it('marks only the first radio required -- the browser enforces the whole group off one attribute', () => {
    render(<StarRating name="rating" required />);

    expect(screen.getByRole('radio', { name: '1 of 5' })).toBeRequired();
    expect(screen.getByRole('radio', { name: '2 of 5' })).not.toBeRequired();
  });

  it('submits the selected value under the given field name via native FormData', async () => {
    const user = userEvent.setup();
    render(
      <form data-testid="form">
        <StarRating name="rating" />
      </form>,
    );

    await user.click(screen.getByRole('radio', { name: '4 of 5' }));

    const form = screen.getByTestId('form') as HTMLFormElement;
    expect(new FormData(form).get('rating')).toBe('4');
  });
});
