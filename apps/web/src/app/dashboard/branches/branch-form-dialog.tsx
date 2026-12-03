'use client';

import { useActionState, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { BranchDto } from '@echo-grid-feedback/shared-types';
import { createBranchAction, updateBranchAction, type BranchFormState } from '@/lib/actions/branches';
import {
  Button,
  buttonVariants,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Input,
  Label,
  TimezoneSelect,
} from '@/components/ui';

const initialState: BranchFormState = {};

interface BranchFormDialogProps {
  /** Present = edit mode (pre-fills the form, PATCHes on submit); absent = create mode. */
  branch?: BranchDto;
  /** CASH-D01: offer "create a cashier" after a new branch is created (needs cashier:manage). */
  canManageCashiers?: boolean;
  /**
   * A single element, not arbitrary ReactNode -- Base UI's Dialog.Trigger
   * uses a `render` prop (not Radix's asChild) that clones this element and
   * merges in the trigger's own onClick/aria-* props. Passing a plain
   * ReactNode here would make Trigger render its own wrapping <button>,
   * nesting a <button> inside our <Button> below.
   */
  trigger: React.ReactElement<Record<string, unknown>>;
}

export function BranchFormDialog({ branch, trigger, canManageCashiers = false }: BranchFormDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const action = branch ? updateBranchAction.bind(null, branch.id) : createBranchAction;
  const [state, formAction, pending] = useActionState(action, initialState);
  // i18n & Multi-Currency Block 5.
  const t = useTranslations('branches.form');

  // Controlled inputs (seeded from the branch in edit mode). React 19 resets
  // an uncontrolled `<form action>` once the action resolves -- on a failed
  // submit that would wipe everything the user typed while the dialog stays
  // open. Driving the values from state keeps them across that re-render.
  const [values, setValues] = useState({
    name: branch?.name ?? '',
    addressLine1: branch?.addressLine1 ?? '',
    addressLine2: branch?.addressLine2 ?? '',
    city: branch?.city ?? '',
    stateProvince: branch?.stateProvince ?? '',
    postalCode: branch?.postalCode ?? '',
    countryCode: branch?.countryCode ?? '',
    timezone: branch?.timezone ?? '',
  });
  const setField =
    (key: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement>) =>
      setValues((v) => ({ ...v, [key]: e.target.value }));

  // `state` starts as `{}` (no `success` key) both before any submission
  // and would stay indistinguishable from "just succeeded" without this
  // explicit flag -- see BranchFormState in lib/actions/branches.ts.
  // CASH-D01: a newly created branch keeps the dialog open on a "next step" panel when the user can manage cashiers.
  const [dismissed, setDismissed] = useState<BranchFormState | null>(null);
  const nextStep = !branch && canManageCashiers && state.success && state.createdBranchId && dismissed !== state;
  useEffect(() => {
    if (state.success) {
      if (!nextStep) setOpen(false);
      router.refresh();
    }
  }, [router, state.success, nextStep]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setDismissed(state);
        setOpen(next);
      }}
    >
      <DialogTrigger render={trigger} />
      <DialogContent>
        {nextStep ? (
          <div className="flex flex-col gap-4" data-testid="branch-next-step">
            <DialogTitle>{t('nextStep.title')}</DialogTitle>
            <DialogDescription>{t('nextStep.description', { name: state.createdBranchName ?? '' })}</DialogDescription>
            <div className="flex flex-wrap gap-2">
              <Link
                href={`/dashboard/loyalty/cashiers?branch=${encodeURIComponent(state.createdBranchId as string)}`}
                className={buttonVariants({ variant: 'primary' })}
              >
                {t('nextStep.createCashier')}
              </Link>
              <Button type="button" variant="outline" onClick={() => {
                  setDismissed(state);
                  setOpen(false);
                }}>
                {t('nextStep.notNow')}
              </Button>
            </div>
          </div>
        ) : (
        <>
        <DialogTitle>{branch ? t('titleEdit') : t('titleNew')}</DialogTitle>
        <DialogDescription>
          {branch ? t('descriptionEdit', { name: branch.name }) : t('descriptionNew')}
        </DialogDescription>
        <form action={formAction} className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="name">{t('nameLabel')}</Label>
            <Input id="name" name="name" value={values.name} onChange={setField('name')} required />
          </div>
          {branch && (
            <p className="text-sm text-neutral-600">
              {t('slugLabel')}: <span className="font-mono">/{branch.slug}</span>
              <span className="block text-xs text-neutral-500">{t('slugFixedHint')}</span>
            </p>
          )}
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="addressLine1">{t('addressLine1Label')}</Label>
              <Input id="addressLine1" name="addressLine1" value={values.addressLine1} onChange={setField('addressLine1')} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="addressLine2">{t('addressLine2Label')}</Label>
              <Input id="addressLine2" name="addressLine2" value={values.addressLine2} onChange={setField('addressLine2')} />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="city">{t('cityLabel')}</Label>
              <Input id="city" name="city" value={values.city} onChange={setField('city')} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="stateProvince">{t('stateProvinceLabel')}</Label>
              <Input id="stateProvince" name="stateProvince" value={values.stateProvince} onChange={setField('stateProvince')} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="postalCode">{t('postalCodeLabel')}</Label>
              <Input id="postalCode" name="postalCode" value={values.postalCode} onChange={setField('postalCode')} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="countryCode">{t('countryCodeLabel')}</Label>
              <Input
                id="countryCode"
                name="countryCode"
                value={values.countryCode}
                onChange={setField('countryCode')}
                placeholder="US"
                maxLength={2}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="timezone">{t('timezoneLabel')}</Label>
              <TimezoneSelect
                id="timezone"
                name="timezone"
                value={values.timezone}
                onValueChange={(zone) => setValues((v) => ({ ...v, timezone: zone }))}
                searchLabel={t('timezoneSearchLabel')}
                searchPlaceholder={t('timezoneSearchPlaceholder')}
              />
            </div>
          </div>
          {state.error && (
            <p role="alert" className="text-sm text-danger">
              {state.error}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <DialogClose render={<Button type="button" variant="ghost" />}>{t('cancel')}</DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? t('saving') : branch ? t('saveChanges') : t('create')}
            </Button>
          </div>
        </form>
        </>
        )}
      </DialogContent>
    </Dialog>
  );
}
