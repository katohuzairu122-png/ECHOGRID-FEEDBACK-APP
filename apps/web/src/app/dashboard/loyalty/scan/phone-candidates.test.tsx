import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, renderWithIntl as render, screen } from '@/test-utils';
import { useRef } from 'react';

const mocks = vi.hoisted(() => ({ search: vi.fn() }));
vi.mock('@/lib/actions/unified-qr', () => ({ counterCandidatesAction: mocks.search }));

import { CANDIDATE_DEBOUNCE_MS, PhoneCandidates } from './phone-candidates';

function Harness({ onChoose, disabled = false }: { onChoose: (h: string) => void; disabled?: boolean }) {
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form ref={ref}>
      <input name="countryIso" type="hidden" defaultValue="UG" />
      <input name="token" aria-label="number" />
      <PhoneCandidates formRef={ref} branchId="b1" disabled={disabled} onChoose={onChoose} />
    </form>
  );
}
const type = async (value: string) => {
  fireEvent.input(screen.getByLabelText('number'), { target: { value } });
};
const settle = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(CANDIDATE_DEBOUNCE_MS + 10); }); };

describe('HFR-11-R02 progressive recognition field', () => {
  beforeEach(() => { vi.useFakeTimers(); mocks.search.mockReset(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('sends nothing below seven digits, and nothing for a QR token', async () => {
    render(<Harness onChoose={() => {}} />);
    await type('0700'); await settle(); // +2567 00: six digits in total
    await type('eyJhbGciOiJIUzI1NiJ9.payload.signature'); await settle();
    expect(mocks.search).not.toHaveBeenCalled();
  });

  it('debounces typing into one search at seven or more digits', async () => {
    mocks.search.mockResolvedValue({ status: 'ready', candidates: [] });
    render(<Harness onChoose={() => {}} />);
    await type('0700123'); await type('07001234'); await type('070012345'); await settle();
    expect(mocks.search).toHaveBeenCalledTimes(1);
    expect(mocks.search).toHaveBeenCalledWith('070012345', 'UG', 'b1');
  });

  it('shows masked candidates and hands the chosen handle to the serving action', async () => {
    const onChoose = vi.fn();
    mocks.search.mockResolvedValue({ status: 'ready', candidates: [{ handle: 'h-1', phoneMasked: '+•••••••4567', displayName: 'Amina' }] });
    render(<Harness onChoose={onChoose} />);
    await type('0700123456'); await settle();
    fireEvent.click(screen.getByRole('button', { name: /Amina/ }));
    expect(onChoose).toHaveBeenCalledWith('h-1');
    expect(screen.getByTestId('phone-candidates').textContent).not.toMatch(/0700123456/);
  });

  it('ignores a stale answer that arrives after a newer search', async () => {
    let first: (v: unknown) => void = () => {};
    mocks.search.mockImplementationOnce(() => new Promise((resolve) => { first = resolve; }));
    mocks.search.mockResolvedValueOnce({ status: 'ready', candidates: [{ handle: 'new', phoneMasked: '+•••4567', displayName: 'Newer' }] });
    render(<Harness onChoose={() => {}} />);
    await type('0700123'); await settle();
    await type('07001234'); await settle();
    await act(async () => { first({ status: 'ready', candidates: [{ handle: 'old', phoneMasked: '+•••1111', displayName: 'Older' }] }); });
    expect(screen.queryByText('Older')).not.toBeInTheDocument();
    expect(screen.getByText('Newer')).toBeInTheDocument();
  });

  it('says so when throttled or failing, and disables choosing while an action is in flight', async () => {
    mocks.search.mockResolvedValueOnce({ status: 'throttled' });
    const view = render(<Harness onChoose={() => {}} />);
    await type('0700123'); await settle();
    expect(screen.getByRole('status')).toHaveTextContent(/too many lookups/i);
    mocks.search.mockResolvedValueOnce({ status: 'ready', candidates: [] });
    await type('07001234'); await settle();
    expect(screen.queryByRole('status')).not.toBeInTheDocument(); // no match is silent
    mocks.search.mockResolvedValueOnce({ status: 'ready', candidates: [{ handle: 'h', phoneMasked: '+•••4567', displayName: 'Amina' }] });
    view.rerender(<Harness onChoose={() => {}} disabled />);
    await type('070012345'); await settle();
    expect(screen.getByRole('button', { name: /Amina/ })).toBeDisabled();
  });
});
