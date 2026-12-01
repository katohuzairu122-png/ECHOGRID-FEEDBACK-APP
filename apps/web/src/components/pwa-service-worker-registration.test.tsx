import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { PwaServiceWorkerRegistration } from './pwa-service-worker-registration';

describe('PwaServiceWorkerRegistration (CX-16)', () => {
  const update = vi.fn(async () => undefined);
  const register = vi.fn(async () => ({ update }));
  beforeEach(() => {
    update.mockClear();
    register.mockClear();
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { register } });
  });
  afterEach(() => Reflect.deleteProperty(navigator, 'serviceWorker'));

  it('registers the worker without trusting an HTTP-cached copy of its script', () => {
    render(<PwaServiceWorkerRegistration />);
    expect(register).toHaveBeenCalledWith('/sw.js', { updateViaCache: 'none' });
  });

  it('checks for a new version whenever the app returns to the foreground, so no reinstall is needed', async () => {
    render(<PwaServiceWorkerRegistration />);
    await Promise.resolve();
    await Promise.resolve();
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(update).not.toHaveBeenCalled();
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('does nothing in a browser without service workers', () => {
    Reflect.deleteProperty(navigator, 'serviceWorker');
    expect(() => render(<PwaServiceWorkerRegistration />)).not.toThrow();
  });
});
