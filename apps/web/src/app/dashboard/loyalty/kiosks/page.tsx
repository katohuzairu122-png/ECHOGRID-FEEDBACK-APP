import { redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { managementGate } from '@/lib/workspace-guard';
import { apiFetch } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';
import { RestrictedPanel } from '@/components/workspace/restricted-panel';
import { KioskRegisterForm } from '@/components/kiosk/kiosk-register-form';
import { KioskRevoke } from '@/components/kiosk/kiosk-revoke';
import type { KioskTerminalDto } from '@/lib/kiosk-terminals';
import { LoyaltySubnav } from '../loyalty-subnav';

interface BranchDto { id: string; name: string }

/**
 * CONT-16: Loyalty > Kiosks. Owners register and revoke terminals. A terminal can only record a visit (a QR scan never proves a purchase and awards nothing).
 * The credential is shown once at registration; this page never receives or displays one afterwards.
 */
export default async function LoyaltyKiosksPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;
  const t = await getTranslations('loyalty.kioskTerminals');
  const format = await getFormatter();

  const shell = (body: React.ReactNode) => (
    <div className="flex flex-col gap-6">
      <header>
        <p data-business-eyebrow="" className="text-sm text-neutral-500">{business.name}</p>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-600">{t('subtitle')}</p>
      </header>
      <LoyaltySubnav />
      {body}
    </div>
  );

  let terminals: KioskTerminalDto[];
  try {
    terminals = await apiFetch<KioskTerminalDto[]>('/kiosk-terminals', { businessId: business.id });
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return <RestrictedPanel variant="forbidden" />;
    // The API answers 404 while KIOSK_ENABLED is off: fail closed with an explicit "not available" state.
    if (error instanceof ApiError && error.status === 404) return shell(<p role="status" className="rounded-md border p-4 text-sm" data-testid="kiosk-unavailable">{t('unavailable')}</p>);
    throw error;
  }
  const branches = await apiFetch<BranchDto[]>('/branches', { businessId: business.id });
  const nameOf = new Map(branches.map((b) => [b.id, b.name]));
  const active = terminals.filter((x) => x.status === 'active');
  const stamp = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium' });

  return shell(
    <>
      <section aria-labelledby="kiosk-register" className="flex flex-col gap-3">
        <h2 id="kiosk-register" className="text-lg font-semibold">{t('registerTitle')}</h2>
        <KioskRegisterForm branches={branches.map((b) => ({ id: b.id, name: b.name }))} />
      </section>
      <section aria-labelledby="kiosk-list" className="flex flex-col gap-3">
        <h2 id="kiosk-list" className="text-lg font-semibold">{t('listTitle')}</h2>
        {terminals.length === 0 ? <p role="status" className="rounded-md border p-4 text-sm">{t('none')}</p> : (
          <ul className="flex flex-col gap-2">
            {terminals.map((term) => (
              <li key={term.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm" data-testid="kiosk-row">
                <span><strong>{term.label}</strong> · {nameOf.get(term.branchId) ?? t('unknownBranch')} · {t(`status.${term.status}`)} · {term.status === 'revoked' && term.revokedAt ? t('revokedOn', { date: stamp(term.revokedAt) }) : t('registeredOn', { date: stamp(term.createdAt) })}</span>
                {term.status === 'active' ? <KioskRevoke terminalId={term.id} /> : null}
              </li>
            ))}
          </ul>
        )}
        {active.length > 1 ? <KioskRevoke /> : null}
      </section>
    </>,
  );
}
