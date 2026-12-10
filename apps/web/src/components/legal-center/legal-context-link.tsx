import Link from 'next/link';
import { useTranslations } from 'next-intl';

const TARGETS = {
  communityStandards: { href: '/legal/community-standards', key: 'communityStandards' },
  privacy: { href: '/privacy', key: 'privacy' },
} as const;

/**
 * LEGAL-CENTER-01I: a plain contextual link to the document that governs what the person is doing. It never records, gates or
 * implies acceptance; acceptance flows keep their own records (01D to 01G).
 */
export function LegalContextLink({ target, className }: { target: keyof typeof TARGETS; className?: string | undefined }) {
  const t = useTranslations('legal.context');
  const { href, key } = TARGETS[target];
  return (
    <p className={className ?? 'text-xs text-neutral-600'} data-testid={`legal-context-${target}`}>
      <Link href={href} className="font-medium text-brand-700 underline">{t(key)}</Link>
    </p>
  );
}
