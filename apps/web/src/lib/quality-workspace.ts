import 'server-only';
import { notFound } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';

export const isQualityReportsWebEnabled = (): boolean => process.env.QUALITY_REPORTS_ENABLED === 'true';
/** MASTER-05: screenshot review in the workspace. Exactly "true" for both controls; the API gates it again with its own control. */
export const isQualityAttachmentsWebEnabled = (): boolean => isQualityReportsWebEnabled() && process.env.QUALITY_ATTACHMENTS_ENABLED === 'true';
/** Pages of the Quality workspace and the reporter history answer a plain 404 while the control is off. */
export function requireQualityReportsEnabled(): void { if (!isQualityReportsWebEnabled()) notFound(); }

export interface QualityQueueItem { id: string; category: string; status: string; reporterRole: string; locale: string; route: string; translationKey: string | null; excerpt: string; deviceCategory: string; createdAt: string; updatedAt: string; duplicateOfId: string | null; priority: string; assigneeUserId: string | null; escalated: boolean; legalHold: boolean }
export interface QualityQueue { items: QualityQueueItem[]; hasMore: boolean }
export interface QualitySummary { byStatus: Record<string, number>; openByCategory: Record<string, number>; oldestUntriagedAt: string | null }
export interface QualityEvent { id: string; fromStatus: string | null; toStatus: string; actorKind: string; actorUserId: string | null; note: string | null; publicMessage: string | null; createdAt: string }
export interface QualityHandling { priority: string; assigneeUserId: string | null; escalatedAt: string | null; retentionClass: string; legalHold: boolean; history: Array<{ actorUserId: string | null; changes: unknown; at: string }> }
export interface QualityDetail { id: string; category: string; status: string; reporterRole: string; description: string; route: string; locale: string; appVersion: string | null; catalogueRevision: string | null; translationKey: string | null; deviceCategory: string; createdAt: string; updatedAt: string; expiresAt: string; duplicateOfId: string | null; publicMessage: string | null; events: QualityEvent[]; handling: QualityHandling }
export interface QualityAttachmentItem { id: string; contentType: string; sizeBytes: number; scanStatus: string; createdAt: string }
export interface OwnQualityReport { id: string; category: string; status: string; createdAt: string; updatedAt: string; publicMessage: string | null; canReopen: boolean }

/** Returns null when the API is unavailable (so the page can say so); an authorization or control refusal is a 404 page. */
export async function loadQuality<T>(path: string): Promise<T | null> {
  try { return await apiFetch<T>(path, { cache: 'no-store' }); } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) notFound();
    if (!(error instanceof ApiError)) throw error;
    return null;
  }
}
