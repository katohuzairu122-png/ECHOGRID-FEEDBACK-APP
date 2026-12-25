import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderWithIntl as render, screen } from '@/test-utils';
import userEvent from '@testing-library/user-event';
import { CUSTOMER_NOTIFICATION_CATEGORY_KEYS, REQUIRED_NOTIFICATION_CATEGORY_KEYS, type CustomerNotificationCategoriesDto } from '@echo-grid-feedback/shared-types';

const save = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/customer-notification-categories', () => ({ saveNotificationCategoriesAction: save }));

import { NotificationCategoriesForm } from './notification-categories-form';

const dto = (on: string[] = []): CustomerNotificationCategoriesDto => ({
  required: REQUIRED_NOTIFICATION_CATEGORY_KEYS,
  optional: CUSTOMER_NOTIFICATION_CATEGORY_KEYS.map((category) => ({ category, enabled: on.includes(category) })),
});

describe('NotificationCategoriesForm', () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it('shows the four required notifications locked and the ten optional categories off by default', () => {
    render(<NotificationCategoriesForm value={dto()} />);
    for (const key of REQUIRED_NOTIFICATION_CATEGORY_KEYS) {
      const row = screen.getByTestId(`nc-required-${key}`);
      expect(row).toBeInTheDocument();
      expect(row.querySelector('input')).toBeNull();
    }
    const boxes = CUSTOMER_NOTIFICATION_CATEGORY_KEYS.map((k) => screen.getByTestId(`nc-${k}`) as HTMLInputElement);
    expect(boxes).toHaveLength(10);
    expect(boxes.every((b) => !b.checked)).toBe(true);
    expect(screen.getByText('Change your preferences anytime.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save preferences' })).toBeInTheDocument();
  });

  it('selects individually, and Enable all / Disable all change every optional category without saving', async () => {
    const user = userEvent.setup();
    render(<NotificationCategoriesForm value={dto(['surveys'])} />);
    expect((screen.getByTestId('nc-surveys') as HTMLInputElement).checked).toBe(true);
    await user.click(screen.getByTestId('nc-advertisements'));
    expect((screen.getByTestId('nc-advertisements') as HTMLInputElement).checked).toBe(true);
    await user.click(screen.getByTestId('nc-enable-all'));
    expect(CUSTOMER_NOTIFICATION_CATEGORY_KEYS.every((k) => (screen.getByTestId(`nc-${k}`) as HTMLInputElement).checked)).toBe(true);
    await user.click(screen.getByTestId('nc-disable-all'));
    expect(CUSTOMER_NOTIFICATION_CATEGORY_KEYS.some((k) => (screen.getByTestId(`nc-${k}`) as HTMLInputElement).checked)).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it('submits only the optional categories; required ones are never part of the form', async () => {
    save.mockResolvedValue({ saved: true });
    const user = userEvent.setup();
    render(<NotificationCategoriesForm value={dto()} />);
    await user.click(screen.getByTestId('nc-surveys'));
    await user.click(screen.getByRole('button', { name: 'Save preferences' }));
    expect(save).toHaveBeenCalledTimes(1);
    const form = save.mock.calls[0]![1] as FormData;
    expect([...form.keys()]).toEqual(['surveys']);
    expect(await screen.findByText('Preferences saved.')).toBeInTheDocument();
  });

  it('says so when the preferences could not be saved', async () => {
    save.mockResolvedValue({ error: 'unavailable' });
    const user = userEvent.setup();
    render(<NotificationCategoriesForm value={dto()} />);
    await user.click(screen.getByRole('button', { name: 'Save preferences' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved');
  });
});
