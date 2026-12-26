import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useState } from 'react';
import { GuidedFlowDialog, stripSecrets, useGuidedFlow, useLeaveGuard, type GuidedFlowLabels } from './index';

const STEPS = ['identity', 'audience', 'preview'] as const;

describe('useGuidedFlow', () => {
  it('blocks Next on a step with problems, reveals them, and moves on once fixed', () => {
    let issues = 1;
    const { result } = renderHook(() => useGuidedFlow({ steps: STEPS, issueCount: (id) => (id === 'identity' ? issues : 0), lenientSteps: ['preview'] }));
    expect(result.current.stepId).toBe('identity');
    act(() => { expect(result.current.next()).toBe(false); });
    expect(result.current.showErrors).toBe(true);
    expect(result.current.stepId).toBe('identity');
    issues = 0;
    const { result: fixed } = renderHook(() => useGuidedFlow({ steps: STEPS, issueCount: () => 0, lenientSteps: ['preview'] }));
    act(() => { expect(fixed.current.next()).toBe(true); });
    expect(fixed.current.stepId).toBe('audience');
    expect(fixed.current.completed.has('identity')).toBe(true);
    expect(fixed.current.showErrors).toBe(false);
  });

  it('never blocks lenient steps and stops at the last step', () => {
    const { result } = renderHook(() => useGuidedFlow({ steps: ['a', 'preview'], issueCount: () => 3, lenientSteps: ['a', 'preview'] }));
    act(() => { result.current.next(); });
    expect(result.current.isLast).toBe(true);
    act(() => { result.current.next(); });
    expect(result.current.stepId).toBe('preview');
  });

  it('goes back, jumps only to earlier steps, and resets', () => {
    const { result } = renderHook(() => useGuidedFlow({ steps: STEPS, issueCount: () => 0 }));
    act(() => { result.current.next(); result.current.next(); });
    expect(result.current.stepId).toBe('preview');
    act(() => { expect(result.current.goTo('identity')).toBe(true); });
    expect(result.current.stepId).toBe('identity');
    act(() => { expect(result.current.goTo('preview')).toBe(false); });
    expect(result.current.stepId).toBe('identity');
    act(() => { result.current.next(); result.current.back(); });
    expect(result.current.stepId).toBe('identity');
    act(() => { result.current.next(); result.current.reset(); });
    expect(result.current.index).toBe(0);
    expect(result.current.completed.size).toBe(0);
  });

  it('keeps a valid index when the step list shrinks (a skipped step)', () => {
    const { result, rerender } = renderHook(({ steps }) => useGuidedFlow({ steps, issueCount: () => 0 }), { initialProps: { steps: ['a', 'b', 'c'] as readonly string[] } });
    act(() => { result.current.next(); result.current.next(); });
    rerender({ steps: ['a', 'b'] });
    expect(result.current.stepId).toBe('b');
  });
});

describe('stripSecrets', () => {
  it('removes declared and always-secret fields at any depth and keeps the rest', () => {
    const out = stripSecrets({ name: 'Cafe', password: 'x', nested: { otp: '1', keep: 'y', customSecret: 'z' }, list: [{ token: 't', label: 'l' }] }, ['customSecret']);
    expect(out).toEqual({ name: 'Cafe', nested: { keep: 'y' }, list: [{ label: 'l' }] });
    expect(JSON.stringify(out)).not.toMatch(/password|otp|token|customSecret/);
  });
});

describe('useLeaveGuard', () => {
  it('registers beforeunload only while active and cleans up', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const { rerender, unmount } = renderHook(({ on }) => useLeaveGuard(on), { initialProps: { on: false } });
    expect(add).not.toHaveBeenCalledWith('beforeunload', expect.anything());
    rerender({ on: true });
    expect(add).toHaveBeenCalledWith('beforeunload', expect.anything());
    unmount();
    expect(remove).toHaveBeenCalledWith('beforeunload', expect.anything());
  });
});

const labels: GuidedFlowLabels = { steps: 'Steps', statusText: 'Step', back: 'Back', next: 'Next', close: 'Close', confirm: 'Publish survey', unsavedPrompt: 'Leave without saving?', keepEditing: 'Keep editing', discard: 'Discard' };
const stepDefs = STEPS.map((id) => ({ id, label: id }));

function Harness({ dirty = false, onConfirm = () => {}, onClose = () => {} }: { dirty?: boolean; onConfirm?: () => void; onClose?: () => void }) {
  const [open, setOpen] = useState(true);
  const flow = useGuidedFlow({ steps: STEPS, issueCount: () => 0 });
  return (
    <GuidedFlowDialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) onClose(); }} flow={flow} steps={stepDefs} title="New survey" labels={labels} dirty={dirty} onConfirm={onConfirm}>
      <p data-testid="body">{flow.stepId}</p>
    </GuidedFlowDialog>
  );
}

describe('GuidedFlowDialog', () => {
  it('shows one step at a time, marks it current, and only the last step offers the confirm control', () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    expect(screen.getByTestId('body').textContent).toBe('identity');
    expect(screen.getAllByRole('listitem').filter((li) => li.getAttribute('aria-current') === 'step')).toHaveLength(1);
    expect(screen.queryByTestId('guided-confirm')).toBeNull();
    fireEvent.click(screen.getByTestId('guided-next'));
    expect(screen.getByTestId('body').textContent).toBe('audience');
    fireEvent.click(screen.getByTestId('guided-next'));
    expect(screen.getByTestId('body').textContent).toBe('preview');
    expect(screen.queryByTestId('guided-next')).toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('guided-confirm'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('Back is disabled on the first step', () => {
    render(<Harness />);
    expect((screen.getByRole('button', { name: 'Back' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('closing with unsaved edits asks first; Keep editing stays, Discard closes', () => {
    const onClose = vi.fn();
    render(<Harness dirty onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.getByTestId('guided-unsaved')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByTestId('guided-unsaved')).toBeNull();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closing without edits closes at once', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
