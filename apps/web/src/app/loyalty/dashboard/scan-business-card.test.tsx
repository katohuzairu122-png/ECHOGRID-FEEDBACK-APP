import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, screen } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import { ScanBusinessCard } from './scan-business-card';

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
    expect(navigate).toHaveBeenCalledWith(`/feedback/${TOKEN}`);
  });

  it('refuses a code that is not a business QR and opens nothing', () => {
    renderWithIntl(<ScanBusinessCard />);
    act(() => detect('https://evil.example/'));
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/not a business QR code/i);
  });
});
