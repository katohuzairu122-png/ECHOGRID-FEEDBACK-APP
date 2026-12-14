import Link from 'next/link';
import {getLocale} from 'next-intl/server';
import {governanceCopy} from '@/i18n/governance-copy';
export default async function AccountAccessHelp(){
 const t=governanceCopy(await getLocale());
 return <main className="mx-auto max-w-2xl space-y-4 p-6"><h1 className="text-2xl font-semibold">{t('accountHelp')}</h1><p>This help page is accessible without signing in. If you cannot access your account, use the existing recovery or support channel. A restriction is not lifted by contacting support.</p><p>Do not include passwords, verification codes, payment details or confidential documents in ordinary email. Identity verification and an authorized review are required before any account change.</p><nav className="flex flex-wrap gap-4"><Link href="/support">Contact Tentaship support</Link><Link href="/loyalty/login">Customer sign-in</Link><Link href="/account/recovery">Account recovery</Link></nav><p>Direct confidential submission while suspended, banned or pending deletion is not enabled; it requires an approved separate identity-verification flow.</p></main>;
}
