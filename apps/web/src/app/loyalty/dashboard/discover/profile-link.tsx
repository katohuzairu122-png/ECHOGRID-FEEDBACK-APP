'use client';

import Link from 'next/link';
import { recordDiscoveryOpenAction } from '@/lib/actions/discovery';

/** A plain link to the public profile. Opening it is recorded for the customer's own rotation and aggregated business analytics; a failure is silent. */
export function DiscoveryProfileLink({ handle, exposureId, label, ariaLabel }: { handle: string; exposureId: string | null; label: string; ariaLabel: string }) {
  return (
    <Link href={`/b/${handle}`} aria-label={ariaLabel} className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline"
      onClick={() => { if (exposureId) void recordDiscoveryOpenAction(exposureId); }}>
      {label}
    </Link>
  );
}
