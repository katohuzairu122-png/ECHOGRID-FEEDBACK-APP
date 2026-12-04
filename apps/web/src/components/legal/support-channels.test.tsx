import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SupportChannels } from './support-channels';

describe('SupportChannels (SUPPORT-01)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('renders nothing when no channel is configured (no placeholders)', () => {
    const { container } = render(<SupportChannels heading="Find us" />);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText(/@tentaship/)).not.toBeInTheDocument();
  });

  it('shows only the configured, valid channels as links', () => {
    vi.stubEnv('SUPPORT_TELEGRAM_URL', 'https://t.me/example');
    vi.stubEnv('SUPPORT_X_URL', 'http://x.com/insecure');
    render(<SupportChannels heading="Find us" />);
    expect(screen.getByRole('link', { name: 'Telegram' })).toHaveAttribute('href', 'https://t.me/example');
    expect(screen.queryByRole('link', { name: 'X' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});
