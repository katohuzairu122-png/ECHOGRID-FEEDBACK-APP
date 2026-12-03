'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Logo } from '@/components/brand';
import { LandingIcon } from '@/components/landing/landing-icon';
import { LanguageSelector } from '@/components/language-selector';
import styles from '@/app/login/login.module.css';

/**
 * CX-11/19: the ONE public authentication layout (the accepted branded split design): brand panel on the left, form card on
 * the right, support and legal links below. Business sign-in, the unified sign-in and the customer sign-in screens all render
 * inside it so no public authentication page keeps its own competing design. It only arranges presentation; each screen owns
 * its own form and its own server action.
 */
export function AuthSplitLayout({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description?: string | undefined;
  children: ReactNode;
}) {
  const t = useTranslations('auth.login');
  return (
    <main className={styles.page}>
      <aside className={styles.brandPanel} aria-labelledby="login-brand-title">
        <Link href="/" aria-label={t('backHome')} className={styles.brandLink}>
          <Logo variant="dark" iconSize={40} />
        </Link>
        <div className={styles.brandCopy}>
          <p className={styles.eyebrow}>{t('brandEyebrow')}</p>
          <h2 id="login-brand-title">{t('brandTitle')}</h2>
          <p className={styles.brandDescription}>{t('brandDescription')}</p>
          <div className={styles.connectionArt} aria-hidden="true">
            <div className={styles.orbit} />
            <span className={styles.centralTile}>
              <LandingIcon name="qr" width={64} height={64} />
            </span>
            <span className={styles.feedbackTile}>
              <LandingIcon name="chat" width={28} height={28} />
            </span>
            <span className={styles.loyaltyTile}>
              <LandingIcon name="star" width={28} height={28} />
            </span>
            <span className={styles.insightsTile}>
              <LandingIcon name="chart" width={28} height={28} />
            </span>
          </div>
          <ul className={styles.features}>
            {(['chat', 'star', 'chart'] as const).map((icon, index) => (
              <li key={icon}>
                <LandingIcon name={icon} width={20} height={20} />
                {t((['featureFeedback', 'featureLoyalty', 'featureInsights'] as const)[index]!)}
              </li>
            ))}
          </ul>
        </div>
      </aside>
      {/* Not a labelled region: the h1 inside already names the page, and a region named by "Sign in with email" would also answer label queries for the Email field. */}
      <section className={styles.formPanel}>
        <div className="flex items-center justify-between gap-4">
          <LanguageSelector className="w-40" />
          <Link href="/" className={styles.backLink}>
            <span aria-hidden="true" className="inline-block rtl:rotate-180">
              ←
            </span>{' '}
            {t('backHome')}
          </Link>
        </div>
        <div className={styles.formCard}>
          <header className={styles.formHeader}>
            <p className={styles.formEyebrow}>{eyebrow}</p>
            <h1 id="login-title">{title}</h1>
            {description ? <p>{description}</p> : null}
          </header>
          {children}
        </div>
        <footer className={styles.footer}>
          <Link href="/support">{t('supportLink')}</Link>
          <nav aria-label={t('legalLabel')}>
            <Link href="/privacy">{t('privacyLink')}</Link>
            <Link href="/terms">{t('termsLink')}</Link>
          </nav>
        </footer>
      </section>
    </main>
  );
}
