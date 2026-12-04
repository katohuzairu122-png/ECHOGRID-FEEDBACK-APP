import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProfileCompleteness } from './profile-completeness';

vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string, values?: Record<string, number>) =>
    values ? `${key}:${values.done}/${values.total}` : key,
}));

async function show(input: Parameters<typeof ProfileCompleteness>[0]['input']) {
  render(await ProfileCompleteness({ input }));
}

describe('ProfileCompleteness', () => {
  it('counts the finished steps and links each open step to the tab that completes it', async () => {
    await show({ hasDisplayName: true, hasAvatar: false, emailVerified: false, phoneVerified: true });
    expect(screen.getByText('completenessProgress:2/4')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
    expect(screen.getByRole('link', { name: /stepTodo stepAvatar/ })).toHaveAttribute('href', '/loyalty/dashboard/profile');
    expect(screen.getByRole('link', { name: /stepTodo stepEmail/ })).toHaveAttribute('href', '/loyalty/dashboard/profile/security');
    expect(screen.queryByText('completenessAllDone')).not.toBeInTheDocument();
  });

  it('shows the all-done message and no action links when everything is complete', async () => {
    await show({ hasDisplayName: true, hasAvatar: true, emailVerified: true, phoneVerified: true });
    expect(screen.getByText('completenessAllDone')).toBeInTheDocument();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  });
});
