// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl as render } from '@/test-utils';
import { JoinLinkCopy, guidedJoinLink } from './join-link';
import { businessQrTarget } from '@/lib/business-qr-target';

const token = 'abcdefgh.ijklmnop.qrstuvwx';

describe('guided join link (UGS-02)', () => {
  it('points to the customer guide with the business token, which the page accepts as a business code', () => {
    const link = guidedJoinLink(token, 'https://app.example.test');
    expect(link).toBe('https://app.example.test/loyalty/dashboard/loyalties?join=' + token);
    expect(businessQrTarget(new URL(link).searchParams.get('join')!)).toBe('/loyalty/' + token);
  });
  it('copies the link and says so', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<JoinLinkCopy link={'https://app.example.test/loyalty/dashboard/loyalties?join=' + token} />);
    await user.click(screen.getByRole('button', { name: 'Copy join link' }));
    expect(writeText).toHaveBeenCalledWith('https://app.example.test/loyalty/dashboard/loyalties?join=' + token);
    expect(await screen.findByRole('status')).toHaveTextContent('Join link copied.');
  });
});
