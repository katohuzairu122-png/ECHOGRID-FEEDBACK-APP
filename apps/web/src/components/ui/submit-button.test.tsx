import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SubmitButton } from './submit-button';

afterEach(() => vi.restoreAllMocks());

describe('SubmitButton (UWS-05 EXECUTE and REVIEW)', () => {
  it('submits the form when there is nothing to confirm', () => {
    const submit = vi.fn((event: { preventDefault(): void }) => event.preventDefault());
    render(<form onSubmit={submit}><SubmitButton>Send</SubmitButton></form>);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('asks first for a destructive action and sends nothing when the person cancels', () => {
    const submit = vi.fn((event: { preventDefault(): void }) => event.preventDefault());
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<form onSubmit={submit}><SubmitButton confirmMessage="Sure?">End</SubmitButton></form>);
    fireEvent.click(screen.getByRole('button', { name: 'End' }));
    expect(confirm).toHaveBeenCalledWith('Sure?');
    expect(submit).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'End' }));
    expect(submit).toHaveBeenCalledTimes(1);
  });
});
