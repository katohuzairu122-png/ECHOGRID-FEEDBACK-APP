import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import { OPEN_SLOW_AFTER_MS, ScanBusinessCard } from './scan-business-card';

const navigate = vi.fn();
vi.mock('@/lib/camera-routes', () => ({ navigateFromCamera: (target: string) => navigate(target) }));

let detect: (value: string) => void = () => undefined;
vi.mock('@/components/qr-camera-scanner', () => ({
  QrCameraScanner: ({ onDetect, namespace }: { onDetect: (v: string) => void; namespace?: string }) => {
    detect = onDetect;
    return <div data-testid="scanner" data-namespace={namespace} />;
  },
}));

const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJxciJ9.c2lnbmF0dXJlLWJ5dGVz';

describe('ScanBusinessCard (customer account)', () => {
  beforeEach(() => navigate.mockClear());

  it('renders the camera scanner directly with customer wording', () => {
    renderWithIntl(<ScanBusinessCard />);
    expect(screen.getByTestId('scanner').getAttribute('data-namespace')).toBe('loyalty.customer.scanBusiness');
  });

  it('opens the same-site business page when a business QR is scanned', () => {
    renderWithIntl(<ScanBusinessCard />);
    act(() => detect(`https://printed.example/feedback/${TOKEN}`));
    expect(navigate).toHaveBeenCalledWith(`/loyalty/${TOKEN}`);
  });

  it('refuses a code that is not a business QR and opens nothing', () => {
    renderWithIntl(<ScanBusinessCard />);
    act(() => detect('https://evil.example/'));
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/not a business QR code/i);
  });

  it('accepts a keyboard-emulating hardware scanner: typed value plus Enter opens the same-site business page and clears the field', () => {
    renderWithIntl(<ScanBusinessCard />);
    const input = screen.getByLabelText(/hardware scanner or business link/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: `https://printed.example/loyalty/${TOKEN}` } });
    fireEvent.submit(input.closest('form')!);
    expect(navigate).toHaveBeenCalledWith(`/loyalty/${TOKEN}`);
    expect(input.value).toBe('');
  });

  it('refuses typed or pasted text that is not a business QR (including another site) and opens nothing', () => {
    renderWithIntl(<ScanBusinessCard />);
    const input = screen.getByLabelText(/hardware scanner or business link/i);
    fireEvent.change(input, { target: { value: 'https://evil.example/loyalty/x' } });
    fireEvent.submit(input.closest('form')!);
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/not a business QR code/i);
  });

  it('ignores a duplicate detection while the business page is opening', () => {
    renderWithIntl(<ScanBusinessCard />);
    act(() => detect(`/loyalty/${TOKEN}`));
    act(() => detect(`/loyalty/${TOKEN}`));
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('never leaves the customer waiting: after the bound it offers Retry and Cancel, and Cancel returns to the scanner', () => {
    vi.useFakeTimers();
    try {
      renderWithIntl(<ScanBusinessCard />);
      act(() => detect(`/loyalty/${TOKEN}`));
      expect(screen.getByRole('status').textContent).toMatch(/opening the business page/i);
      act(() => { vi.advanceTimersByTime(OPEN_SLOW_AFTER_MS + 10); });
      expect(screen.getByRole('status').textContent).toMatch(/taking longer/i);
      act(() => { fireEvent.click(screen.getByRole('button', { name: /try again/i })); });
      expect(navigate).toHaveBeenCalledTimes(2);
      act(() => { fireEvent.click(screen.getByRole('button', { name: /cancel/i })); });
      expect(screen.queryByRole('status')).toBeNull();
      act(() => detect(`/loyalty/${TOKEN}`));
      expect(navigate).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
