import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { hasSession } from '@/lib/session';
import { buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { Logo } from '@/components/brand';
import { AcceptInvitationForm } from './accept-invitation-form';

export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const [{ token }, signedIn, t] = await Promise.all([params, hasSession(), getTranslations('auth.teamInvitation')]);
  const next = encodeURIComponent(`/invite/${token}`);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-8 bg-neutral-50 p-8">
      <Logo variant="full" iconSize={40} />
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>{t('title')}</CardTitle>
          <CardDescription>{t('description')}</CardDescription>
        </CardHeader>
        <CardContent>
          {signedIn ? <AcceptInvitationForm token={token} /> : (
            <div className="flex flex-col gap-3">
              <Link className={buttonVariants()} href={`/login?next=${next}`}>{t('login')}</Link>
              <Link className={buttonVariants({ variant: 'outline' })} href={`/signup?next=${next}`}>{t('signup')}</Link>
            </div>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
