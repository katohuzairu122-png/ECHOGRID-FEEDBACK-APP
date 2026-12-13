import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { changeBranchStatusAction } from '@/lib/actions/branches';
import { renderWithIntl } from '@/test-utils';
import { BranchStatusControl } from './branch-status-control';

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/lib/actions/branches', () => ({ changeBranchStatusAction: vi.fn() }));
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

describe('existing branch status transition', () => {
  it('explains effects and requires confirmation for an exact branch', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.mocked(changeBranchStatusAction).mockResolvedValue(true);
    renderWithIntl(<BranchStatusControl branchId="branch-only" status="active" />);
    expect(screen.getByText(/does not end open cashier sessions/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Mark inactive' }));
    expect(changeBranchStatusAction).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Mark inactive' }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(changeBranchStatusAction).toHaveBeenCalledWith('branch-only', 'inactive');
  });

  it('does not add an archive reactivation workflow', () => {
    renderWithIntl(<BranchStatusControl branchId="historical" status="archived" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
