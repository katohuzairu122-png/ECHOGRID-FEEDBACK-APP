import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import loyalty from '../../../messages/en/loyalty.json';
import dashboard from '../../../messages/en/dashboard.json';

const action = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/communications', () => ({ communicationAction: action }));
import { CampaignComposer } from './campaign-composer';

afterEach(() => { cleanup(); action.mockReset(); });
const open = () => render(<NextIntlClientProvider locale="en" messages={{ loyalty, dashboard }}><CampaignComposer /></NextIntlClientProvider>);
const sent = () => (action.mock.calls.map((c) => c[1] as FormData));

describe('GUIDED-UX-01F: the campaign composer is three steps', () => {
  it('keeps typed values through Preview, blocks Next until a preview exists, and sends the typed values', async () => {
    action.mockResolvedValue({ preview: { subject: null, body: 'Hello there', characters: 11, smsSegments: null } });
    open();
    fireEvent.change(screen.getByLabelText(/^Campaign name|^Name/i), { target: { value: 'Spring' } });
    fireEvent.change(screen.getByLabelText(/^Message|^Body/i), { target: { value: 'Hello there' } });
    fireEvent.click(screen.getByTestId('campaign-next'));
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeTruthy();
    fireEvent.click(screen.getByTestId('campaign-next')); // blocked: no preview yet, still step 2
    fireEvent.click(screen.getByRole('button', { name: /^Preview$/ }));
    await waitFor(() => expect(sent().length).toBe(1));
    expect(sent()[0]?.get('intent')).toBe('preview');
    expect(sent()[0]?.get('body')).toBe('Hello there');
    fireEvent.click(screen.getByTestId('campaign-back'));
    expect((screen.getByLabelText(/^Message|^Body/i) as HTMLTextAreaElement).value).toBe('Hello there');
  });

  it('returns to the first step instead of submitting when a required field is empty', () => {
    open();
    fireEvent.click(screen.getByTestId('campaign-next'));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(action).not.toHaveBeenCalled();
    expect(screen.queryByTestId('campaign-back')).toBeNull();
  });
});
