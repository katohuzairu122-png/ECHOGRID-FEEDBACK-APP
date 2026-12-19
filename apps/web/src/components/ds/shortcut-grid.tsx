import Link from 'next/link';
import { LandingIcon, type LandingIconName } from '@/components/landing/landing-icon';

export interface Shortcut {
  href: string;
  label: string;
  icon: LandingIconName;
  hardNavigation?: boolean | undefined;
}

/**
 * GLOBAL-UX-02 (OD-02 C): compact operational shortcuts. The caller passes ONLY destinations the current account is already authorized to use (the
 * same list that drives its navigation), so a shortcut never advertises a feature the account cannot open; each destination re-checks on the server.
 * Three columns on a phone, more on wider screens, every tile at least 44 px high. Long translated labels wrap inside the tile and never overflow it.
 */
export function ShortcutGrid({ title, shortcuts }: { title: string; shortcuts: Shortcut[] }) {
  if (shortcuts.length === 0) return null;
  return (
    <section aria-labelledby="shortcut-grid-title" data-testid="shortcut-grid" className="mt-3">
      <h2 id="shortcut-grid-title" className="mb-2 text-[length:var(--ds-h2)] font-semibold">
        {title}
      </h2>
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        {shortcuts.map((s) => (
          <li key={s.href} className="min-w-0">
            {s.hardNavigation ? (
              <a href={s.href} className={tile}>
                <Inner s={s} />
              </a>
            ) : (
              <Link href={s.href} className={tile}>
                <Inner s={s} />
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
const tile =
  'flex min-h-16 flex-col items-center justify-center gap-1 rounded-[var(--ds-radius)] border border-current/15 px-1.5 py-2 text-center text-[length:var(--ds-text-secondary)] font-medium leading-tight hover:bg-current/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600';
function Inner({ s }: { s: Shortcut }) {
  return (
    <>
      <span className="text-brand-600" aria-hidden="true">
        <LandingIcon name={s.icon} width={20} height={20} />
      </span>
      <span className="w-full break-words">{s.label}</span>
    </>
  );
}
