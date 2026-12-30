import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderWithIntl as render, screen, waitFor } from '@/test-utils';

const mocks = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('./recent-activity-action', () => ({ readRecentActivity: mocks.read }));

import { RecentActivityPanel } from './recent-activity';

const empty = { purchases: [], rewards: [], handovers: [] };

describe('RecentActivityPanel', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('loads customer-owned activity when the QR screen opens', async () => {
    mocks.read.mockResolvedValue(empty);
    render(<RecentActivityPanel />);
    await waitFor(() => expect(mocks.read).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/recorded points, stamps and redemptions appear here/i)).toBeInTheDocument();
    expect(screen.queryByText(/automatically for two minutes/i)).not.toBeInTheDocument(); // no repeated explanation
  });

  it('announces an authorized purchase and benefits returned by the activity service', async () => {
    mocks.read.mockResolvedValueOnce(empty).mockResolvedValueOnce({
      purchases: [
        {
          businessId: 'business-1',
          businessName: 'Demo Cafe',
          occurredAt: '2026-12-01T10:00:00.000Z',
          status: 'confirmed',
          points: 12,
          stampRecorded: true,
          progressRecorded: false,
        },
      ],
      rewards: [],
      handovers: [],
    });
    vi.useFakeTimers();
    render(<RecentActivityPanel />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Activity updated.');
    expect(screen.getByText('Purchase recorded')).toBeInTheDocument();
    expect(screen.getByText('+12 points recorded')).toBeInTheDocument();
    expect(screen.getByText('Stamp recorded')).toBeInTheDocument();
  });

  it('stops automatic status reads after the two-minute window', async () => {
    mocks.read.mockResolvedValue(empty);
    vi.useFakeTimers();
    render(<RecentActivityPanel />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150_000);
    });
    expect(mocks.read).toHaveBeenCalledTimes(8);
  });

  it('cancels scheduled status reads when the customer leaves the QR screen', async () => {
    mocks.read.mockResolvedValue(empty);
    vi.useFakeTimers();
    const view = render(<RecentActivityPanel />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    view.unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    expect(mocks.read).toHaveBeenCalledTimes(1);
  });
});
