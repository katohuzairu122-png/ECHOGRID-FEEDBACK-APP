import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Card, CardContent, CardHeader, CardTitle, Progress } from '@/components/ui';

export interface CompletenessInput {
  hasDisplayName: boolean;
  hasAvatar: boolean;
  emailVerified: boolean;
  phoneVerified: boolean;
}

const BASE = '/loyalty/dashboard/profile';

/**
 * PROF-03: how complete the customer's account is, from facts the account already holds (display name, avatar, verified email and
 * phone). Purely informational: it grants nothing and each open step links to the tab where it is completed.
 */
export async function ProfileCompleteness({ input }: { input: CompletenessInput }) {
  const t = await getTranslations('loyalty.customer.profile');
  const steps = [
    { key: 'displayName', done: input.hasDisplayName, label: t('stepDisplayName'), href: BASE },
    { key: 'avatar', done: input.hasAvatar, label: t('stepAvatar'), href: BASE },
    { key: 'email', done: input.emailVerified, label: t('stepEmail'), href: `${BASE}/security` },
    { key: 'phone', done: input.phoneVerified, label: t('stepPhone'), href: `${BASE}/account` },
  ];
  const done = steps.filter((s) => s.done).length;
  return (
    <Card data-testid="profile-completeness">
      <CardHeader>
        <CardTitle>{t('completenessTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Progress value={(done / steps.length) * 100} label={t('completenessProgress', { done, total: steps.length })} />
        {done === steps.length ? <p className="text-sm text-neutral-700">{t('completenessAllDone')}</p> : null}
        <ul className="flex flex-col divide-y divide-neutral-100">
          {steps.map((step) => (
            <li key={step.key} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="text-neutral-800">{step.label}</span>
              {step.done ? (
                <span className="font-medium text-brand-700">{t('stepDone')}</span>
              ) : (
                <Link href={step.href} className="font-medium text-brand-700 underline">
                  {t('stepTodo')}
                  <span className="sr-only"> {step.label}</span>
                </Link>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
