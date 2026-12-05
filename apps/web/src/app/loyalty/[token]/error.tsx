'use client';

import { ErrorState } from '@/components/error-state';

/**
 * QR landing boundary (QR-SCAN-REPAIR-02). A business-resolution failure or a timed-out API call ends here with a Retry
 * instead of leaving the customer on a blank or endlessly loading page. The scanned token is never shown or logged.
 */
export default function LoyaltyQrError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorState error={error} reset={reset} />;
}
