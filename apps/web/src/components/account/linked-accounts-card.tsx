'use client';

import { useActionState, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import type { LinkedAccountDto } from '@echo-grid-feedback/shared-types';
import {
  linkBusinessAccountAction,
  linkCustomerAccountAction,
  switchAccountAction,
  unlinkFromBusinessAction,
  unlinkFromCustomerAction,
  type LinkActionState,
} from '@/lib/actions/identity-links';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from '@/components/ui';

const initial: LinkActionState = {};

function ErrorLine({ state }: { state: LinkActionState }) {
  const t = useTranslations('common.linkedAccounts');
  return state.error ? (
    <p role="alert" className="text-sm text-danger">
      {t(`errors.${state.error}`)}
    </p>
  ) : null;
}

/**
 * CX-27/30: the person's link to their OTHER account. `side` is the account they are signed in to now. Linking and switching
 * always re-ask the other account's password; unlinking re-asks this account's own. Linking never merges accounts or shares data.
 */
export function LinkedAccountsCard({
  side,
  status,
}: {
  side: 'customer' | 'business';
  status: LinkedAccountDto;
}) {
  const t = useTranslations('common.linkedAccounts');
  const other = side === 'customer' ? 'business' : 'customer';
  const [linkState, linkAction, linking] = useActionState(
    side === 'customer' ? linkBusinessAccountAction : linkCustomerAccountAction,
    initial,
  );
  const [switchState, switchAction, switching] = useActionState(switchAccountAction, initial);
  const [unlinkState, unlinkAction, unlinkingPending] = useActionState(
    side === 'customer' ? unlinkFromCustomerAction : unlinkFromBusinessAction,
    initial,
  );

  // The server chose the destination from the account actually signed in to; load it as a fresh document (new cookies were set).
  useEffect(() => {
    if (switchState.done && switchState.next) window.location.assign(switchState.next);
  }, [switchState]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t(`${side}Description`)}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {status.linked ? (
          <>
            <p className="text-sm text-neutral-700">
              {t('linkedTo', { email: status.otherLoginEmail ?? '' })}
            </p>
            <form action={switchAction} className="flex flex-col gap-3" aria-busy={switching}>
              <input type="hidden" name="target" value={other} />
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`switch-password-${side}`}>{t(`${other}PasswordLabel`)}</Label>
                <Input
                  id={`switch-password-${side}`}
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  disabled={switching}
                  required
                />
              </div>
              <ErrorLine state={switchState} />
              <Button type="submit" disabled={switching}>
                {switching ? t('switching') : t(`switchTo.${other}`)}
              </Button>
            </form>
            <form
              action={unlinkAction}
              className="flex flex-col gap-3 border-t border-neutral-200 pt-4"
              aria-busy={unlinkingPending}
            >
              <p className="text-sm text-neutral-600">{t('unlinkHint')}</p>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`unlink-password-${side}`}>{t('currentPasswordLabel')}</Label>
                <Input
                  id={`unlink-password-${side}`}
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  disabled={unlinkingPending}
                  required
                />
              </div>
              <ErrorLine state={unlinkState} />
              <Button type="submit" variant="outline" disabled={unlinkingPending}>
                {t('unlinkButton')}
              </Button>
            </form>
          </>
        ) : (
          <form action={linkAction} className="flex flex-col gap-3" aria-busy={linking}>
            <p className="text-sm text-neutral-600">{t('privacy')}</p>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`link-email-${side}`}>{t(`${other}EmailLabel`)}</Label>
              <Input
                id={`link-email-${side}`}
                name="email"
                type="email"
                autoComplete="email"
                disabled={linking}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`link-password-${side}`}>{t(`${other}PasswordLabel`)}</Label>
              <Input
                id={`link-password-${side}`}
                name="password"
                type="password"
                autoComplete="current-password"
                disabled={linking}
                required
              />
            </div>
            <ErrorLine state={linkState} />
            {linkState.done ? (
              <p role="status" className="text-sm text-green-700">
                {t('linked')}
              </p>
            ) : null}
            <Button type="submit" disabled={linking}>
              {linking ? t('linking') : t('linkButton')}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
