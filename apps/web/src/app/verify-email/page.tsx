import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { Logo } from '@/components/brand';
import { safeInternalPath } from '@/lib/safe-redirect';
import { VerifyEmailForm } from './verify-email-form';

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string; next?: string }> }) {
  const [{ token, next: requestedNext }, t] = await Promise.all([searchParams, getTranslations('auth.businessVerification')]);
  const next = safeInternalPath(requestedNext, '/dashboard');
  return (
    <main data-ws-root="" className="flex min-h-screen flex-col items-center justify-center gap-8 bg-neutral-50 p-8">
      <Logo variant="full" iconSize={40} />
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>{t('title')}</CardTitle>
          <CardDescription>{token ? t('description') : t('missingToken')}</CardDescription>
        </CardHeader>
        <CardContent>
          {token ? <VerifyEmailForm token={token} next={next} /> : <p role="status" className="text-sm text-neutral-600">{t('requestAgain')}</p>}
          <p className="mt-4 text-center text-sm text-neutral-500"><Link href="/signup" className="font-medium text-brand-700 hover:underline">{t('back')}</Link></p>
        </CardContent>
      </Card>
    </main>
  );
}
