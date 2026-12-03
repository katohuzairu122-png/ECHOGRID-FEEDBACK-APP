import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Logo } from '@/components/brand';
import { buttonVariants } from '@/components/ui';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { cn } from '@/lib/utils';
import { safeInternalPath } from '@/lib/safe-redirect';
import { LoginForm } from './login-form';

/**
 * LOGIN-CHOOSER-01: signing in asks FIRST which kind of account the person has. A business account continues to the existing sign-in form
 * (unchanged, at /login?role=business); a customer goes to the customer sign-in at /loyalty/login. Redirect and deep-link entries that
 * carry ?next= (an expired session, a team invitation) go straight to the form so they are never interrupted, as does ?role=business.
 * The landing-page entry chooser (/signup) is a different surface and is untouched.
 */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ role?: string; next?: string }> }) {
  const { role, next } = await searchParams;
  if (role === 'business' || (typeof next === 'string' && safeInternalPath(next, '') !== '')) return <LoginForm />;

  const t = await getTranslations('auth.loginChooser');
  return (
    <main data-ws-root="" className="flex min-h-screen flex-col items-center justify-center gap-8 bg-neutral-50 px-4 py-8 sm:px-8">
      <Logo variant="full" iconSize={40} />
      <div className="w-full max-w-3xl">
        <h1 className="text-center text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="mt-2 text-center text-sm text-neutral-600">{t('description')}</p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <Card className="flex flex-col">
            <CardHeader>
              <CardTitle>{t('businessTitle')}</CardTitle>
              <CardDescription>{t('businessBody')}</CardDescription>
            </CardHeader>
            <CardContent className="mt-auto flex flex-col gap-2">
              <Link href="/login?role=business" className={cn(buttonVariants(), 'w-full')}>
                {t('businessCta')}
              </Link>
            </CardContent>
          </Card>
          <Card className="flex flex-col">
            <CardHeader>
              <CardTitle>{t('customerTitle')}</CardTitle>
              <CardDescription>{t('customerBody')}</CardDescription>
            </CardHeader>
            <CardContent className="mt-auto flex flex-col gap-2">
              <Link href="/loyalty/login" className={cn(buttonVariants(), 'w-full')}>
                {t('customerCta')}
              </Link>
            </CardContent>
          </Card>
        </div>
        <p className="mt-6 text-center text-sm text-neutral-500">
          {t('noAccount')}{' '}
          <Link href="/signup" className="font-medium text-brand-700 hover:underline">
            {t('createAccount')}
          </Link>
        </p>
      </div>
    </main>
  );
}
