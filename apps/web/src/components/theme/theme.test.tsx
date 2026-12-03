import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import { THEME_COOKIE } from '@/lib/theme';
import { ThemeProvider, useTheme } from './theme-provider';
import { ThemeToggle } from './theme-toggle';

function mockMatchMedia(prefersLight: boolean) {
  const listeners = new Set<() => void>();
  let light = prefersLight;
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes('light') ? light : false;
    },
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  })) as unknown as typeof window.matchMedia;
  return { setLight(v: boolean) { light = v; listeners.forEach((fn) => fn()); } };
}

function Probe() {
  const { preference, resolved } = useTheme();
  return <p data-testid="probe">{preference}:{resolved}</p>;
}

describe('ThemeProvider and ThemeToggle', () => {
  beforeEach(() => {
    document.cookie = `${THEME_COOKIE}=; Max-Age=0; Path=/`;
    document.documentElement.removeAttribute('data-theme');
    document.head.innerHTML = '<meta name="theme-color" content="#031824">';
    mockMatchMedia(false);
  });
  afterEach(() => vi.restoreAllMocks());

  it('switches Day/Night immediately, labels the action for assistive tech, and persists it in the cookie', () => {
    renderWithIntl(<ThemeProvider initialPreference="dark"><ThemeToggle /><Probe /></ThemeProvider>);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    fireEvent.click(screen.getByRole('button', { name: /switch to day mode/i }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(document.documentElement.style.colorScheme).toBe('light');
    expect(screen.getByTestId('probe').textContent).toBe('light:light');
    expect(document.cookie).toContain(`${THEME_COOKIE}=light`);
    expect(screen.getByRole('button', { name: /switch to night mode/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /switch to night mode/i }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.cookie).toContain(`${THEME_COOKIE}=dark`);
  });

  it('updates the browser/PWA chrome colour to match the theme', () => {
    renderWithIntl(<ThemeProvider initialPreference="dark"><ThemeToggle /></ThemeProvider>);
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#031824');
    fireEvent.click(screen.getByRole('button', { name: /day mode/i }));
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#f4f7fb');
  });

  it('follows the device preference while on system, and stops following once a theme is chosen', () => {
    const media = mockMatchMedia(true);
    renderWithIntl(<ThemeProvider initialPreference="system"><ThemeToggle /><Probe /></ThemeProvider>);
    expect(screen.getByTestId('probe').textContent).toBe('system:light');
    act(() => media.setLight(false));
    expect(screen.getByTestId('probe').textContent).toBe('system:dark');
    fireEvent.click(screen.getByRole('button', { name: /day mode/i }));
    act(() => media.setLight(false));
    expect(screen.getByTestId('probe').textContent).toBe('light:light');
  });

  it('never stores anything but the preference, and does not touch authentication storage', () => {
    renderWithIntl(<ThemeProvider initialPreference="dark"><ThemeToggle /></ThemeProvider>);
    fireEvent.click(screen.getByRole('button', { name: /day mode/i }));
    expect(document.cookie.split('; ').filter((c) => c.startsWith(`${THEME_COOKIE}=`))).toHaveLength(1);
    expect(document.cookie).not.toMatch(/token|session|refresh/i);
  });

  it('degrades to a harmless dark toggle outside a provider', () => {
    renderWithIntl(<ThemeToggle />);
    expect(() => fireEvent.click(screen.getByRole('button'))).not.toThrow();
  });
});
