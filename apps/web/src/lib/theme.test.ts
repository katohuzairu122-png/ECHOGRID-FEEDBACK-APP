import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THEME_PREFERENCE,
  THEME_COOKIE,
  THEME_INIT_SCRIPT,
  initialResolvedTheme,
  parseThemePreference,
  resolveTheme,
  themeCookieString,
} from './theme';

describe('theme model', () => {
  it('accepts only the three known preferences and falls back to the dark default', () => {
    for (const v of ['light', 'dark', 'system'] as const) expect(parseThemePreference(v)).toBe(v);
    for (const bad of [undefined, null, '', 'blue', 'LIGHT', '<script>', 'light; Path=/']) expect(parseThemePreference(bad)).toBe(DEFAULT_THEME_PREFERENCE);
    expect(DEFAULT_THEME_PREFERENCE).toBe('dark');
  });
  it('resolves system from the device preference and passes explicit choices through', () => {
    expect(resolveTheme('system', true)).toBe('light');
    expect(resolveTheme('system', false)).toBe('dark');
    expect(resolveTheme('light', false)).toBe('light');
    expect(resolveTheme('dark', true)).toBe('dark');
  });
  it('guesses dark on the server for system (the pre-paint script corrects it)', () => {
    expect(initialResolvedTheme('system')).toBe('dark');
    expect(initialResolvedTheme('light')).toBe('light');
  });
  it('stores only a non-sensitive preference: year-long, site-wide, SameSite=Lax, Secure on https', () => {
    const c = themeCookieString('light', true);
    expect(c).toContain(`${THEME_COOKIE}=light`);
    expect(c).toContain('Path=/');
    expect(c).toContain('SameSite=Lax');
    expect(c).toContain('Secure');
    expect(themeCookieString('dark', false)).not.toContain('Secure');
    expect(c).not.toMatch(/token|session|auth/i);
  });
  it('the pre-paint script only reads the theme cookie and the device preference', () => {
    expect(THEME_INIT_SCRIPT).toContain(THEME_COOKIE);
    expect(THEME_INIT_SCRIPT).toContain('prefers-color-scheme');
    expect(THEME_INIT_SCRIPT).not.toMatch(/localStorage|fetch|XMLHttpRequest|eval\(/);
  });
  it('the pre-paint script sets data-theme from the cookie, and follows the device for system', () => {
    const run = (cookie: string, prefersLight: boolean) => {
      const root = { attrs: {} as Record<string, string>, style: {} as Record<string, string>, setAttribute(k: string, v: string) { this.attrs[k] = v; } };
      const fn = new Function('document', 'window', THEME_INIT_SCRIPT);
      fn({ cookie, documentElement: root }, { matchMedia: () => ({ matches: prefersLight }) });
      return { theme: root.attrs['data-theme'], scheme: root.style.colorScheme };
    };
    expect(run('', true)).toEqual({ theme: 'dark', scheme: 'dark' });
    expect(run(`${THEME_COOKIE}=light`, false)).toEqual({ theme: 'light', scheme: 'light' });
    expect(run(`a=b; ${THEME_COOKIE}=system`, true)).toEqual({ theme: 'light', scheme: 'light' });
    expect(run(`${THEME_COOKIE}=system`, false)).toEqual({ theme: 'dark', scheme: 'dark' });
    expect(run(`${THEME_COOKIE}=evil`, true)).toEqual({ theme: 'dark', scheme: 'dark' });
  });
});
