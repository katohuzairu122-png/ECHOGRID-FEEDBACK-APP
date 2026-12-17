import type { PartnerEnrollment, PartnerStatusData } from './partner-terms-view';

const date = (value: unknown): value is string =>
  typeof value === 'string' && Number.isFinite(Date.parse(value));

/** Do not render an absent enrollment from an incomplete or foreign response. */
export function parsePartnerEnrollment(value: unknown, businessId: string): PartnerStatusData | null {
  if (!value || typeof value !== 'object') return null;
  const response = value as Record<string, unknown>;
  if (response.businessId !== businessId) return null;
  if (response.enrollment === null) return { status: 'ready', enrollment: null };
  if (!response.enrollment || typeof response.enrollment !== 'object') return null;
  const row = response.enrollment as Record<string, unknown>;
  if (row.status !== 'active' && row.status !== 'suspended' && row.status !== 'left') return null;
  if (typeof row.policyVersion !== 'string' || !row.policyVersion.trim() ||
      !date(row.acceptedAt) || !date(row.effectiveAt) ||
      !(row.suspendedAt === null || date(row.suspendedAt))) return null;
  const enrollment: PartnerEnrollment = {
    status: row.status,
    policyVersion: row.policyVersion,
    acceptedAt: row.acceptedAt,
    effectiveAt: row.effectiveAt,
    suspendedAt: row.suspendedAt,
  };
  return { status: 'ready', enrollment };
}
