import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import spanishFeedback from '../../messages/es/feedback.json';
import arabicFeedback from '../../messages/ar/feedback.json';
import { CustomerQrActions } from './customer-qr-actions';
import { resolveOptionalQrActions } from '@/lib/optional-qr-actions';

vi.mock('@/lib/optional-qr-actions', () => ({ resolveOptionalQrActions: vi.fn() }));

describe('CustomerQrActions localized branch actions', () => {
  it('uses the explicit Spanish QR locale for both anonymous fallback links', async () => {
    vi.mocked(resolveOptionalQrActions).mockResolvedValueOnce(null);
    render(await CustomerQrActions({ token: 'test-token', locale: 'es', messages: { feedback: spanishFeedback } }));
    const nav = screen.getByRole('navigation', { name: 'Actividades de la sucursal' });
    expect(within(nav).getByRole('link', { name: 'Dejar una opinión' })).toHaveAttribute('href', '/feedback/test-token?feedback=1#feedback-form');
    expect(within(nav).getByRole('link', { name: 'Acceder a tu cuenta de fidelización' })).toHaveAttribute('href', '/loyalty/test-token');
  });

  it('keeps the server-authorized action set and interpolates the untouched survey name in Arabic', async () => {
    vi.mocked(resolveOptionalQrActions).mockResolvedValueOnce({
      actions: ['TAKE_SURVEY'],
      surveyCampaigns: [{ campaignId: 'campaign-123', name: 'Morning visit' }],
      businessId: 'biz-1',
    } as NonNullable<Awaited<ReturnType<typeof resolveOptionalQrActions>>>);
    render(await CustomerQrActions({ token: 'test-token', locale: 'ar', messages: { feedback: arabicFeedback } }));
    const nav = screen.getByRole('navigation', { name: 'أنشطة الفرع المصرّح بها' });
    expect(within(nav).getByRole('link', { name: 'الإجابة عن الاستبيان: Morning visit' })).toHaveAttribute('href', '/loyalty/dashboard/surveys/campaign-123');
    expect(within(nav).getAllByRole('link')).toHaveLength(1);
  });
});
