import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CompactCopyLink } from './compact-copy-link';

const URL_ = 'https://example.test/loyalty/' + 'x'.repeat(400);
const props = { url: URL_, label: 'Join link', copyLabel: 'Copy', copiedLabel: 'Copied', copyFailedLabel: 'Copy failed' };

describe('CompactCopyLink', () => {
  beforeEach(() => { Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } }); });

  it('shows the link on ONE line with an ellipsis (no wrapping, no overflow) and left-to-right', () => {
    render(<CompactCopyLink {...props} />);
    const span = screen.getByTestId('compact-link-text');
    expect(span.className).toMatch(/whitespace-nowrap/);
    expect(span.className).toMatch(/text-ellipsis/);
    expect(span.className).toMatch(/overflow-hidden/);
    expect(span.className).not.toMatch(/break-all/);
    expect(span).toHaveAttribute('dir', 'ltr');
  });
  it('copies the COMPLETE authoritative URL and confirms accessibly', async () => {
    render(<CompactCopyLink {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /Copy: Join link/ }));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(URL_));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Copied'));
  });
  it('reports a failed copy instead of failing silently', async () => {
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    document.execCommand = vi.fn().mockReturnValue(false);
    render(<CompactCopyLink {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /Copy/ }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Copy failed'));
  });
});
