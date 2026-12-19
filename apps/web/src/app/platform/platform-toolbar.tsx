import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import type { CurrentUserDto } from '@echo-grid-feedback/shared-types';
import { logoutAction } from '@/lib/actions/auth';
import { Badge, Button } from '@/components/ui';
import { Logo } from '@/components/brand';
import { PreviewLanguageSelector } from '@/components/preview-language-selector';
import { ConsoleButton } from '@/components/workspace/console-button';
import { OperationalInboxBadge } from '@/components/workspace/operational-inbox-badge';
import { VerificationAttention } from './verification-attention';

type PlatformRole = NonNullable<CurrentUserDto['platformRole']>;

/**
 * ADMIN-UX-01B compact persistent administration toolbar (one 52 px row): logo, identifier, notification and
 * pending-verification indicators, then the secondary controls. From `sm` up the language selector (initials) and the
 * Business console switch sit inline; below it they move, with the account controls, into one menu. The sticky
 * context bar of the shell adds the theme selector. Presentation only: roles are checked by each workspace.
 */
export async function PlatformToolbar({ role, impersonating }: { role: PlatformRole; impersonating: boolean }) {
  const shell = await getTranslations('common.workspace');
  const cc = await getTranslations('platform.console.cc');
  const nav = await getTranslations('platform.nav');
  const home = await getTranslations('common');
  return (
    <>
      <Link href="/platform" aria-label={home('homeLink')} className="inline-flex shrink-0 items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 lg:hidden">
        <Logo variant="icon" iconSize={28} />
      </Link>
      <p className="min-w-0 truncate text-sm font-semibold">{shell('platform')}</p>
      <div className="ml-auto flex shrink-0 flex-1 items-center justify-end gap-1.5">
        {role === 'admin' && !impersonating && (
          <>
            <OperationalInboxBadge scope="platform" compact />
            <VerificationAttention label={cc('verifications')} unavailableLabel={cc('unavailable')} compact />
          </>
        )}
        <span className="hidden sm:contents">
          <PreviewLanguageSelector toolbar />
          <ConsoleButton href="/dashboard" label={shell('businessConsole')} />
        </span>
        <details className="relative lg:hidden" data-testid="admin-account-menu">
          <summary className="inline-flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-full border border-current/20 text-lg font-medium hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true">⋯</span>
            <span className="sr-only">{nav('menu')}</span>
          </summary>
          <div className="absolute right-0 z-30 mt-2 flex w-60 flex-col gap-2 rounded-lg border border-current/15 bg-white p-3 text-neutral-900 shadow-lg dark:bg-neutral-900 dark:text-neutral-100">
            <span className="sm:hidden">
              <PreviewLanguageSelector toolbar />
            </span>
            <span className="sm:hidden">
              <ConsoleButton href="/dashboard" label={shell('businessConsole')} />
            </span>
            <Badge variant="accent">{nav(`roleLabels.${role}`)}</Badge>
            <form action={logoutAction}>
              <Button type="submit" variant="ghost">
                {nav('logout')}
              </Button>
            </form>
          </div>
        </details>
      </div>
    </>
  );
}
