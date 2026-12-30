import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { programmeGate } from '@/lib/workspace-guard';
import { apiFetch } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';
import { currentDesign, valuesFromDesign, DEFAULT_DESIGN, type CardDesignDto, type CardDesignValues } from '@/lib/card-designs';
import type { ProgrammesOverviewDto } from '@/lib/loyalty-programmes';
import { LoyaltySubnav } from '../loyalty-subnav';
import type { CardAssetDto } from '@/lib/actions/card-assets';
import { CardDesigner, type StarterOption } from '@/components/card-designer/card-designer';

/** CONT-01: Loyalty > Card design. The API flag CARD_DESIGNS_ENABLED gates the whole feature; a 404 from it renders the "not available" state (fail closed). */
export default async function LoyaltyCardPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await programmeGate();
  if (blocked) return blocked;

  // The programme-dependent card reads and the independent image-picker read can overlap.
  // The original design-first 404 behavior still applies and never starts a starter read for a disabled designer.
  const programmeRead = apiFetch<ProgrammesOverviewDto>('/loyalty/programmes', { businessId: business.id })
    .then(async (overview) => {
      const programme = overview.programmes.find((p) => p.status !== 'retired' && p.status !== 'inactive');
      let designs: CardDesignDto[] | null = null;
      let starters: StarterOption[] = [];
      if (programme) {
        try {
          designs = await apiFetch<CardDesignDto[]>(`/loyalty-card-designs/programmes/${programme.id}`, { businessId: business.id });
          const found = await apiFetch<{ starters: { id: string; style: string; design: Partial<CardDesignValues> }[] }>(`/loyalty-card-designs/starters?type=${programme.type}`, { businessId: business.id });
          starters = found.starters;
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 404)) throw error;
        }
      }
      return { programme, designs, starters };
    });
  const [t, { programme, designs, starters }, assets] = await Promise.all([
    getTranslations('loyalty.cardDesigner'),
    programmeRead,
    apiFetch<CardAssetDto[]>('/business-assets', { businessId: business.id })
      .then((rows) => rows.filter((asset) => asset.status === 'ready'))
      .catch((error: unknown) => {
        if (error instanceof ApiError && [403, 404, 503].includes(error.status)) return null;
        throw error;
      }),
  ]);

  const { draft, published } = currentDesign(designs ?? []);
  const base = valuesFromDesign((draft ?? published)?.design);
  const initial = { ...DEFAULT_DESIGN, ...base, programmeName: base.programmeName || business.name.slice(0, 40) };

  return (
    <div className="flex flex-col gap-6">
      <header>
        <p data-business-eyebrow="" className="text-sm text-neutral-500">{business.name}</p>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-600">{t('subtitle')}</p>
      </header>
      <LoyaltySubnav />
      {!programme ? (
        <p className="rounded-md border p-4 text-sm">{t('noProgramme')}</p>
      ) : designs === null ? (
        <p role="status" className="rounded-md border p-4 text-sm">{t('unavailable')}</p>
      ) : (
        <CardDesigner key={draft?.id ?? 'new'} programmeId={programme.id} designId={draft?.id} publishedId={published?.id} initial={initial} starters={starters} assets={assets} />
      )}
    </div>
  );
}
