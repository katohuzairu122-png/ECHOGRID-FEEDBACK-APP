'use client';

import { useTranslations } from 'next-intl';
import { useTheme } from './theme-provider';

/**
 * CX-21: one-tap Day/Night switch. Sun while in Night mode (tap for Day), moon while in Day mode (tap for Night).
 * Applies immediately (no reload) and never interrupts a form, the customer QR or a cashier operation: it only changes
 * presentation. `tone` lets it sit on the dark landing header or inside a themed workspace.
 */
export function ThemeToggle({ className }: { className?: string | undefined }) {
  const t = useTranslations('common.theme');
  const { resolved, setPreference } = useTheme();
  const toDay = resolved === 'dark';
  return (
    <button
      type="button"
      onClick={() => setPreference(toDay ? 'light' : 'dark')}
      aria-label={toDay ? t('switchToDay') : t('switchToNight')}
      title={toDay ? t('switchToDay') : t('switchToNight')}
      data-theme-toggle=""
      className={
        className ??
        'inline-flex h-10 w-10 items-center justify-center rounded-full border border-current/20 text-current hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600'
      }
    >
      {toDay ? (
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" />
        </svg>
      ) : (
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
        </svg>
      )}
    </button>
  );
}
