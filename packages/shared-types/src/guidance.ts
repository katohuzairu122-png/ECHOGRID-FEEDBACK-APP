import { z } from 'zod';
import { GUIDANCE_TUTORIAL_ID } from './guidance-constants';

/**
 * UGS-02: the guidance progress that follows an account across devices. It is UI state only (tutorial ids, steps and flags), never
 * personal data and never evidence that an operational requirement is met. The tour in progress on one device and the last activation
 * state a page observed stay in that browser; activation is always re-read from the programme records.
 */
export { GUIDANCE_TUTORIAL_ID };
const tutorialId = z.string().regex(GUIDANCE_TUTORIAL_ID);

export const guidanceTutorialRecordSchema = z.object({
  status: z.enum(['in_progress', 'completed', 'dismissed']),
  step: z.number().int().min(0).max(50),
  revision: z.string().regex(/^[0-9]{1,4}\.[0-9]{1,4}$/),
}).strict();

export const guidanceProgressSchema = z.object({
  version: z.number().int().min(1).max(1000),
  activation: z.object({ paused: z.boolean(), lastStep: z.number().int().min(0).max(10) }).strict(),
  tutorials: z.record(tutorialId, guidanceTutorialRecordSchema).refine((value) => Object.keys(value).length <= 100, 'Too many tutorials.'),
  suggestions: z.boolean(),
  offered: z.array(tutorialId).max(100),
}).strict();
export type GuidanceProgress = z.infer<typeof guidanceProgressSchema>;

/** `baseRevision` is the revision the caller last read (null when it has never read one); a stale write is refused with the current copy. */
export const saveGuidanceProgressSchema = z.object({
  state: guidanceProgressSchema,
  baseRevision: z.number().int().min(1).nullable(),
}).strict();
export type SaveGuidanceProgressInput = z.infer<typeof saveGuidanceProgressSchema>;

export interface GuidanceProgressDto { state: GuidanceProgress | null; revision: number | null }
