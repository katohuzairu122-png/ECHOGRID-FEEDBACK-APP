import 'server-only';
import type { JoinDisclosureDto } from '@echo-grid-feedback/shared-types';
import { customerApiFetch } from '@/lib/customer-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { legalLocale } from './legal-acceptance-api';

/**
 * LEGAL-CENTER-01E: the programme disclosure for the business a QR code or invitation belongs to. The API decides whether the feature is on
 * (`LOYALTY_JOIN_DISCLOSURE_ENABLED`); this only reads the answer. Any failure returns null, which leaves the join screen exactly as it is today
 * (the server still enforces whatever it requires and says so if the disclosure was needed).
 */
export async function loadJoinDisclosure(token: { qrToken: string } | { inviteToken: string }, next: string): Promise<Extract<JoinDisclosureDto, { active: true }> | null> {
  try {
    const result = await customerApiFetch<JoinDisclosureDto>(
      '/customer-memberships/disclosure',
      { method: 'POST', body: JSON.stringify({ ...token, locale: await legalLocale() }), cache: 'no-store' },
      next,
    );
    return result.active ? result : null;
  } catch (err) {
    rethrowControlFlow(err);
    return null;
  }
}
