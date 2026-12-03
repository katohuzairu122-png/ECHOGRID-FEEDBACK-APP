import Link from 'next/link';
import { buttonVariants } from '@/components/ui';
import { cn } from '@/lib/utils';

/** Persistent header entry to the account's console. The href is decided by the server layout from the account's role. */
export function ConsoleButton({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      data-testid="console-button"
      className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'shrink-0')}
    >
      {label}
    </Link>
  );
}
