// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LiveDemo } from './live-demo';

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('react-qr-code', () => ({ default: () => null }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: (e: { isIntersecting: boolean }[]) => void) {
        cb([{ isIntersecting: true }]);
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('LiveDemo (LP-VISUAL-02)', () => {
  it('advances through the five steps while playing and loops', () => {
    render(<LiveDemo />);
    const demo = screen.getByTestId('live-demo');
    expect(demo.getAttribute('data-step')).toBe('0');
    act(() => {
      vi.advanceTimersByTime(2600 * 5);
    });
    expect(demo.getAttribute('data-step')).toBe('0');
    act(() => {
      vi.advanceTimersByTime(2600 * 2);
    });
    expect(demo.getAttribute('data-step')).toBe('2');
  });
  it('pauses on request and a manual step selection stops autoplay', () => {
    render(<LiveDemo />);
    const demo = screen.getByTestId('live-demo');
    fireEvent.click(screen.getByRole('button', { name: 'pause' }));
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(demo.getAttribute('data-step')).toBe('0');
    fireEvent.click(screen.getAllByRole('button').find((b) => b.textContent?.startsWith('4'))!);
    expect(demo.getAttribute('data-step')).toBe('3');
    expect(screen.getByRole('button', { name: 'play' })).toBeTruthy();
  });
  it('starts paused on the final state for reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }));
    render(<LiveDemo />);
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(screen.getByTestId('live-demo').getAttribute('data-step')).toBe('4');
  });
});
