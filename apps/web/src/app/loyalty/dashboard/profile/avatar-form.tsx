'use client';

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import type { CustomerAvatarKey } from '@echo-grid-feedback/shared-types';
import { AvatarPicker } from '@/components/profile/avatar-picker';
import { ProfileAvatar } from '@/components/profile/profile-avatar';
import { Button } from '@/components/ui';
import { updateGlobalAvatarAction } from '@/lib/actions/global-profile';

export function GlobalAvatarForm({
  avatarKey,
  name,
  maskedLogin,
}: {
  avatarKey: CustomerAvatarKey | null;
  name: string | null;
  maskedLogin: string | null;
}) {
  const t = useTranslations('loyalty.customer.profile');
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState<{ previous: typeof avatarKey; key: typeof avatarKey }>();
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<'invalid' | 'unavailable'>();
  const [pending, startTransition] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const interacted = useRef(false);
  const pickerId = useId();
  // The saved API response updates the summary immediately; a newer server-rendered profile takes precedence.
  const current = confirmed && confirmed.previous === avatarKey ? confirmed.key : avatarKey;

  useEffect(() => {
    if (open) form.current?.querySelector<HTMLInputElement>('input[name="avatarKey"]:checked')?.focus();
    else if (interacted.current) toggle.current?.focus();
  }, [open]);

  const close = () => {
    setOpen(false);
    setError(undefined);
  };

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    setError(undefined);
    startTransition(async () => {
      const result = await updateGlobalAvatarAction(data);
      if ('error' in result) {
        setError(result.error);
        return;
      }
      setConfirmed({ previous: avatarKey, key: result.avatarKey });
      setSaved(true);
      close();
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-4">
        <ProfileAvatar avatarKey={current} name={name} size={64} label={t('currentAvatar', { avatar: current ? t(`avatars.${current}`) : t('avatarNone') })} />
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold text-neutral-900">{name ?? t('noName')}</p>
          {maskedLogin ? <p className="truncate text-sm text-neutral-600">{t('signedInWith', { login: maskedLogin })}</p> : null}
          <Button
            ref={toggle}
            type="button"
            variant="outline"
            size="sm"
            className="mt-2"
            aria-expanded={open}
            aria-disabled={pending}
            aria-controls={pickerId}
            onClick={() => {
              if (pending) return;
              if (open) close();
              else {
                interacted.current = true;
                setSaved(false);
                setOpen(true);
              }
            }}
          >
            {t('changeAvatar')}
          </Button>
        </div>
      </div>
      <div id={pickerId}>
        {open ? (
          <form ref={form} onSubmit={submit} aria-busy={pending} className="flex flex-col gap-3 rounded-lg border border-neutral-200 p-3">
            <AvatarPicker initial={current} name={name} disabled={pending} />
            {error ? <p role="alert" className="text-sm text-danger">{t(error === 'unavailable' ? 'avatarSaveError' : 'errors.invalid')}</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={pending}>{t(pending ? 'saving' : 'saveAvatar')}</Button>
              <Button type="button" variant="outline" disabled={pending} onClick={close}>{t('cancelAvatar')}</Button>
            </div>
          </form>
        ) : null}
      </div>
      {saved ? <p role="status" className="text-sm text-green-700">{t('avatarSaved')}</p> : null}
    </div>
  );
}
