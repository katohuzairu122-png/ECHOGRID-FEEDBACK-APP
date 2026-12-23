import { z } from 'zod';
import { cleanReportText } from './quality-report';

/**
 * NGMP-03: platform announcements to businesses. An announcement is an operational notice (plain text, no markup, no media). Distribution is
 * official publication and needs the same authority as MEDIA-01 direct publishing; drafting and audience preview need only a platform administrator.
 */
export const PLATFORM_ANNOUNCEMENT_STATUSES = ['draft', 'published', 'withdrawn'] as const;
export type PlatformAnnouncementStatus = (typeof PLATFORM_ANNOUNCEMENT_STATUSES)[number];
export const ANNOUNCEMENT_TITLE_MAX = 120;
export const ANNOUNCEMENT_BODY_MAX = 1000;

export const platformAnnouncementInputSchema = z.object({
  title: z.string().max(ANNOUNCEMENT_TITLE_MAX * 2).transform(cleanReportText).pipe(z.string().min(3).max(ANNOUNCEMENT_TITLE_MAX)),
  body: z.string().max(ANNOUNCEMENT_BODY_MAX * 2).transform(cleanReportText).pipe(z.string().min(5).max(ANNOUNCEMENT_BODY_MAX)),
  /** null = every active business; otherwise an active BUSINESS-audience platform segment whose rules are pinned at publication. */
  segmentId: z.uuid().nullable(),
}).strict();
export type PlatformAnnouncementInput = z.infer<typeof platformAnnouncementInputSchema>;

export interface PlatformAnnouncementDto {
  id: string; title: string; body: string; status: PlatformAnnouncementStatus; version: number; segmentId: string | null;
  segmentVersion: number | null; recipientCount: number | null; readCount: number | null;
  publishedAt: string | null; withdrawnAt: string | null; createdAt: string; updatedAt: string;
}

/** What a business sees: its own copy only. */
export interface BusinessAnnouncementDto { id: string; title: string; body: string; publishedAt: string; read: boolean }
