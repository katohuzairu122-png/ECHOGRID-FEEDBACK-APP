import { isStagingEnvironment, STAGING_LABEL } from '@/lib/environment-label';

/** ENV-LABEL-01: thin strip shown on the staging environment only, so it cannot be mistaken for production. Renders nothing elsewhere. */
export function EnvironmentBanner({ staging = isStagingEnvironment() }: { staging?: boolean }) {
  if (!staging) return null;
  return (
    <div
      role="note"
      data-testid="environment-banner"
      lang="en"
      dir="ltr"
      className="px-3 py-1 text-center text-xs font-semibold tracking-wide"
      style={{ background: '#f59e0b', color: '#1f1300' }}
    >
      {STAGING_LABEL} · test environment, not production
    </div>
  );
}
