import { getFormatter, getTranslations } from 'next-intl/server';
import type { CustomerDeviceSessionDto } from '@echo-grid-feedback/shared-types';
import { customerApiFetch } from '@/lib/customer-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';

export const dynamic = 'force-dynamic';

/** GCLAP-01 (account list, Devices and sessions): the customer's own active sign-ins, read-only. An unreadable list is said to be unavailable, never shown as empty. */
export default async function CustomerDevicesPage() {
  const [t, format, result] = await Promise.all([
    getTranslations('loyalty.customer.accountHub'),
    getFormatter(),
    customerApiFetch<{ items: CustomerDeviceSessionDto[] }>('/loyalty/me/sessions', { cache: 'no-store' }).catch((error: unknown) => {
      rethrowControlFlow(error);
      return null;
    }),
  ]);
  return (
    <section className="flex flex-col gap-3" aria-labelledby="devices-title">
      <h2 id="devices-title" className="text-xl font-semibold">{t('devices')}</h2>
      {result === null ? (
        <p role="status" data-testid="devices-unavailable">{t('devicesUnavailable')}</p>
      ) : result.items.length === 0 ? (
        <p data-testid="devices-empty">{t('devicesEmpty')}</p>
      ) : (
        <ul className="divide-y divide-current/10" data-testid="devices-list">
          {result.items.map((item) => (
            <li key={item.id} className="flex min-h-11 flex-col justify-center py-2">
              <span className="break-words font-medium">{item.deviceLabel ?? t('devices')}</span>
              <span className="text-sm opacity-80">{t('lastUsed', { date: format.dateTime(new Date(item.lastUsedAt), { dateStyle: 'medium', timeStyle: 'short' }) })}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
