import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeferredRecentActivity } from './deferred-recent-activity';

vi.mock('./recent-activity', () => ({
  RecentActivityPanel: () => <section>Recent activity loaded</section>,
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('QR recent activity performance boundary', () => {
  it('does not mount recent activity before it approaches the viewport', async () => {
    let notify: IntersectionObserverCallback | undefined;
    const disconnect = vi.fn();
    const observe = vi.fn();
    class Observer {
      constructor(callback: IntersectionObserverCallback) {
        notify = callback;
      }
      observe = observe;
      disconnect = disconnect;
      unobserve = vi.fn();
      takeRecords = () => [];
    }
    vi.stubGlobal('IntersectionObserver', Observer);
    render(<DeferredRecentActivity />);
    expect(observe).toHaveBeenCalledOnce();
    expect(screen.queryByText('Recent activity loaded')).toBeNull();
    await act(async () => {
      notify?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });
    expect(await screen.findByText('Recent activity loaded')).toBeInTheDocument();
    expect(disconnect).toHaveBeenCalled();
  });

  it('does not start activity or polling after an offscreen observation', async () => {
    let notify: IntersectionObserverCallback | undefined;
    const disconnect = vi.fn();
    class Observer {
      constructor(callback: IntersectionObserverCallback) {
        notify = callback;
      }
      observe = vi.fn();
      disconnect = disconnect;
      unobserve = vi.fn();
      takeRecords = () => [];
    }
    vi.stubGlobal('IntersectionObserver', Observer);
    const { unmount } = render(<DeferredRecentActivity />);
    await act(async () => {
      notify?.([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver);
    });
    expect(screen.queryByText('Recent activity loaded')).toBeNull();
    unmount();
    expect(disconnect).toHaveBeenCalled();
  });

  it('loads activity when IntersectionObserver is unavailable', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    render(<DeferredRecentActivity />);
    expect(await screen.findByText('Recent activity loaded')).toBeInTheDocument();
  });
});
