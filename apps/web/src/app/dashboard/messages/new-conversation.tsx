import { getTranslations } from 'next-intl/server';
import { apiFetch } from '@/lib/api-client';
import { startConversationAction } from '@/lib/actions/messaging';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from '@/components/ui';

export interface ContactableCustomer {
  customerId: string;
  fullName: string | null;
  phone: string | null;
  hasConversation: boolean;
}

/**
 * MSG-D01: start a conversation with a loyal customer. The list comes from the API's contactable-customers route,
 * which already applies membership, consent and status rules, so a customer who cannot be contacted never appears.
 * Starting is idempotent (an existing thread is simply opened). Needs messages:send; hidden otherwise.
 */
export async function NewConversation({
  businessId,
  query,
  startError,
}: {
  businessId: string;
  query: string;
  startError?: string | undefined;
}) {
  const t = await getTranslations('messaging.staff');
  let customers: ContactableCustomer[] = [];
  let unavailable = false;
  try {
    customers = await apiFetch<ContactableCustomer[]>(
      `/messaging/contactable-customers?limit=20${query ? `&q=${encodeURIComponent(query)}` : ''}`,
      { businessId },
    );
  } catch {
    unavailable = true;
  }

  return (
    <Card id="new-conversation">
      <CardHeader>
        <CardTitle>{t('newTitle')}</CardTitle>
        <CardDescription>{t('newDescription')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {startError && (
          <p role="alert" className="text-sm text-danger">
            {t(`startError.${startError === 'rateLimited' || startError === 'notContactable' ? startError : 'failed'}`)}
          </p>
        )}
        <form method="get" action="/dashboard/messages" className="flex gap-2">
          <Input name="q" defaultValue={query} aria-label={t('searchLabel')} placeholder={t('searchPlaceholder')} maxLength={100} />
          <Button type="submit" variant="outline">{t('searchSubmit')}</Button>
        </form>
        {unavailable ? (
          <p className="text-sm text-neutral-500">{t('newUnavailable')}</p>
        ) : customers.length === 0 ? (
          <p className="text-sm text-neutral-500">{t('noContactable')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-neutral-200">
            {customers.map((customer) => (
              <li key={customer.customerId} className="flex items-center justify-between gap-3 py-2">
                <span className="text-sm font-medium text-neutral-900" dir="auto">
                  {customer.fullName ?? customer.phone ?? t('unnamedCustomer')}
                </span>
                <form action={startConversationAction.bind(null, customer.customerId)}>
                  <Button type="submit" size="sm">
                    {customer.hasConversation ? t('openCta') : t('startCta')}
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
