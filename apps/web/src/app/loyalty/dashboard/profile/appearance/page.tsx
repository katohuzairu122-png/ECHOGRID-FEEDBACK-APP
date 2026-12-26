import { getTranslations } from 'next-intl/server';
import { AppearanceChoice } from './appearance-choice';

export default async function CustomerAppearancePage() {
  const t = await getTranslations('loyalty.customer.accountHub');
  return (
    <section className="flex flex-col gap-3" aria-labelledby="appearance-title">
      <h2 id="appearance-title" className="text-xl font-semibold">{t('appearance')}</h2>
      <AppearanceChoice />
    </section>
  );
}
