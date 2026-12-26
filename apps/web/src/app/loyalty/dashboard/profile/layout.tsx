import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';

/** PROF-03 / GCLAP-01: every section is its own page with its own URL and loads only its own data. */
export default async function CustomerProfileLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations('loyalty.customer.profile');
  // GCLAP-01 page 07: the Account list is the one navigation for these pages (list navigation, not a dropdown covering content), so the section
  // dropdown and the introduction paragraph are gone. The route title and back arrow come from the header; the h1 stays for assistive technology.
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <h1 className="sr-only">{t('title')}</h1>
      {children}
    </section>
  );
}
