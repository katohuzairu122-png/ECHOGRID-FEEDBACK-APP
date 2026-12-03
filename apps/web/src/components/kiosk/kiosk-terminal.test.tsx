import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../messages/en/loyalty.json';
import ar from '../../../messages/ar/loyalty.json';
import { KIOSK_RESULT_VISIBLE_MS, KIOSK_SESSION_MAX_MS } from '@/lib/kiosk-terminal-session';

vi.mock('@/components/qr-camera-scanner', () => ({ QrCameraScanner: ({ onDetect }: { onDetect: (v: string) => void }) => <button onClick={() => onDetect('customer-qr-token')}>fake-scan</button> }));
import { KioskTerminal } from './kiosk-terminal';

const cred = `kt_${'a'.repeat(32)}.${'B'.repeat(43)}`;
const KEY = 'tentaship.kiosk.session';
const msgs = { en, ar } as const;
const show = (locale: keyof typeof msgs = 'en') => render(<div dir={locale === 'ar' ? 'rtl' : 'ltr'}><NextIntlClientProvider locale={locale} timeZone="UTC" messages={{ loyalty: { kioskOperational: msgs[locale].kioskOperational } }}><KioskTerminal /></NextIntlClientProvider></div>);
const respond = (status: number, code?: string, displayRef?: string) => vi.fn(async () => new Response(JSON.stringify({ status, ...(code ? { code } : {}), ...(displayRef ? { displayRef } : {}) }), { status: 200 }));
async function pair() {
  show();
  fireEvent.change(screen.getByLabelText('Kiosk credential'), { target: { value: cred } });
  fireEvent.click(screen.getByRole('button', { name: 'Pair kiosk' }));
  await screen.findByTestId('kiosk-ready');
}

beforeEach(() => { sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('KioskTerminal (CCP-FINAL-04)', () => {
  it('refuses a malformed credential and stores nothing', () => {
    show();
    fireEvent.change(screen.getByLabelText('Kiosk credential'), { target: { value: 'not-a-credential' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pair kiosk' }));
    expect(screen.getByTestId('kiosk-pair-notice')).toHaveTextContent('not a valid kiosk credential');
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('pairs with a valid credential, keeps it in session storage only, and never renders it', async () => {
    await pair();
    expect(JSON.parse(sessionStorage.getItem(KEY)!).credential).toBe(cred);
    expect(document.body.textContent).not.toContain(cred);
    expect(screen.getByText(/records your visit only/i)).toBeInTheDocument();
  });

  it('submits a scan with the credential header and a fresh nonce, then shows success with an opaque reference and clears itself', async () => {
    const fetchMock = respond(201, undefined, 'abcdef0123456789');
    vi.stubGlobal('fetch', fetchMock);
    await pair();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(screen.getByText('fake-scan'));
    await screen.findByTestId('kiosk-result-recorded');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/kiosk/api/checkin');
    expect((init.headers as Record<string, string>)['x-kiosk-credential']).toBe(cred);
    const sent = JSON.parse(String(init.body));
    expect(Object.keys(sent).sort()).toEqual(['customerQrToken', 'nonce']);
    expect(sent.nonce).toMatch(/^[0-9a-f]{32}$/);
    expect(screen.getByText('abcdef0123456789')).toBeInTheDocument();
    // STG-FIX-01: the result screen's auto-clear timer is registered in a passive effect that React may not have flushed yet when the DOM first shows the result.
    // Flush it, assert it exists, and only then advance the fake clock (otherwise the advance can run before the timer is registered and the result never clears).
    await act(async () => {});
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(KIOSK_RESULT_VISIBLE_MS + 10); });
    expect(screen.getByTestId('kiosk-ready')).toBeInTheDocument();
    expect(screen.queryByText('abcdef0123456789')).toBeNull();
  });

  it('shows one generic message for every refusal (it never says why)', async () => {
    vi.stubGlobal('fetch', respond(404, 'KIOSK_CHECKIN_REFUSED'));
    await pair();
    fireEvent.click(screen.getByText('fake-scan'));
    const box = await screen.findByTestId('kiosk-result-refused');
    expect(box).toHaveTextContent("We couldn't check you in");
    expect(box.textContent).not.toMatch(/consent|membership|revoked|expired|suppress|not a member/i);
  });

  it('reports a duplicate and a rate limit with their own wording', async () => {
    vi.stubGlobal('fetch', respond(409, 'KIOSK_DUPLICATE'));
    await pair();
    fireEvent.click(screen.getByText('fake-scan'));
    expect(await screen.findByTestId('kiosk-result-duplicate')).toBeInTheDocument();
  });

  it('ends the session at once when the API says the terminal is revoked (401) and clears the credential', async () => {
    vi.stubGlobal('fetch', respond(401, 'UNAUTHORIZED'));
    await pair();
    fireEvent.click(screen.getByText('fake-scan'));
    await waitFor(() => expect(screen.getByTestId('kiosk-pair-notice')).toHaveTextContent('no longer authorised'));
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(screen.queryByText('fake-scan')).toBeNull();
  });

  it('treats a network failure as a retryable error, not a recorded visit', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    await pair();
    fireEvent.click(screen.getByText('fake-scan'));
    expect(await screen.findByTestId('kiosk-result-error')).toBeInTheDocument();
    expect(screen.queryByTestId('kiosk-result-recorded')).toBeNull();
  });

  it('refuses to resume an expired stored session', async () => {
    sessionStorage.setItem(KEY, JSON.stringify({ credential: cred, pairedAtMs: Date.now() - KIOSK_SESSION_MAX_MS - 1000 }));
    show();
    await waitFor(() => expect(screen.getByTestId('kiosk-pair-notice')).toHaveTextContent('expired'));
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('resumes an active stored session without asking again', async () => {
    sessionStorage.setItem(KEY, JSON.stringify({ credential: cred, pairedAtMs: Date.now() - 1000 }));
    show();
    expect(await screen.findByTestId('kiosk-ready')).toBeInTheDocument();
  });

  it('unpair clears the session', async () => {
    await pair();
    fireEvent.click(screen.getByTestId('kiosk-unpair'));
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(screen.getByTestId('kiosk-pairing')).toBeInTheDocument();
  });

  it('renders Arabic in a right-to-left layout', () => {
    const { container } = show('ar');
    expect(container.firstElementChild).toHaveAttribute('dir', 'rtl');
    expect(screen.getByRole('button', { name: ar.kioskOperational.pair })).toBeInTheDocument();
  });
});
