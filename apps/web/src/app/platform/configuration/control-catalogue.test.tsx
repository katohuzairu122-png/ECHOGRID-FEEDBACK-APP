import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import platform from '../../../../messages/en/platform.json';

vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ fail: false }));
vi.mock('@/lib/rethrow-control-flow', () => ({ rethrowControlFlow: () => undefined }));
vi.mock('@/lib/api-client', () => {
  class ApiError extends Error { status = 403; }
  return {
    ApiError,
    apiFetch: async () => {
      if (m.fail) throw new ApiError('denied');
      return { runtimeWriteAllowList: [], controls: [{ key: 'TENTASHIP_BADGES_ENABLED', class: 'OWNER_APPROVAL_REQUIRED', enabled: false, runtimeWritable: false }, { key: 'KIOSK_ENABLED', class: 'READ_ONLY', enabled: true, runtimeWritable: false }] };
    },
  };
});
vi.mock('next-intl/server', () => ({
  getTranslations: async (ns: string) => (key: string) => {
    const v = [...ns.split('.'), ...key.split('.')].reduce<unknown>((n, p) => (n as Record<string, unknown> | undefined)?.[p], { platform });
    if (typeof v !== 'string') throw new Error(`missing ${ns}.${key}`);
    return v;
  },
}));
import { ControlCatalogue as ConfigurationPage } from './control-catalogue';

describe('PCC-18D configuration page (read-only)', () => {
  afterEach(() => { cleanup(); m.fail = false; });
  it('shows each control with its authority class and state, states that nothing is writable, and has no editing control', async () => {
    render(await ConfigurationPage());
    expect(screen.getAllByTestId('control-row')).toHaveLength(2);
    expect(screen.getByTestId('allow-list-empty').textContent).toContain('No control has been approved');
    expect(screen.getByText('Owner approval, through deployment')).toBeTruthy();
    expect(screen.getAllByText('Not permitted')).toHaveLength(2);
    expect(document.querySelectorAll('button, form, input, select')).toHaveLength(0);
  });
  it('makes the horizontally scrolling table keyboard reachable and named (PCC-18E)', async () => {
    render(await ConfigurationPage());
    const region = screen.getByRole('region');
    expect(region.getAttribute('tabindex')).toBe('0');
    expect(region.getAttribute('aria-label')).toBeTruthy();
  });
  it('reports unavailable rather than an empty catalogue when the API refuses', async () => {
    m.fail = true;
    render(await ConfigurationPage());
    expect(screen.getByTestId('configuration-unavailable')).toBeTruthy();
    expect(screen.queryByTestId('control-row')).toBeNull();
  });
});
