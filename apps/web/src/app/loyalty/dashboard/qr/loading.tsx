import { getTranslations } from 'next-intl/server';

export default async function CustomerQrLoading() {
  const t = await getTranslations('loyalty.customer.qrPage');
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-5" aria-busy="true">
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      <p role="status" aria-live="polite">
        {t('loading')}
      </p>
    </section>
  );
}
