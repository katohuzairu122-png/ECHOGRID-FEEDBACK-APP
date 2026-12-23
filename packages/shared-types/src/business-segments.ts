import { z } from 'zod';

/**
 * NGMP-04: business-owned saved segments. A segment is a named, versioned, bounded set of typed filters over ONE business's OWN active members
 * (loyalty facts the business already holds). Rules are an allowlist, never SQL. The tenant is always the caller's business, never a request field.
 * RFM segmentation is separate and untouched; a campaign may target either.
 */
export const BUSINESS_SEGMENT_MAX_RULES = 8;
export const BUSINESS_SEGMENT_FIELDS = {
  pointsBalance: { min: 0, max: 1_000_000_000, ops: ['gte', 'lte'] },
  visitCount: { min: 0, max: 1_000_000, ops: ['gte', 'lte'] },
  daysSinceLastVisit: { min: 0, max: 3650, ops: ['gte', 'lte'] },
  memberForDays: { min: 0, max: 36_500, ops: ['gte', 'lte'] },
} as const;
export type BusinessSegmentField = keyof typeof BUSINESS_SEGMENT_FIELDS;

const rule = z.object({ field: z.string().min(1).max(40), op: z.enum(['gte', 'lte']), value: z.number().int() }).strict();
export type BusinessSegmentRule = z.infer<typeof rule>;

export const businessSegmentInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  rules: z.array(rule).min(1).max(BUSINESS_SEGMENT_MAX_RULES),
}).strict().superRefine((input, ctx) => {
  const seen = new Set<string>();
  input.rules.forEach((r, index) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', path: ['rules', index], message });
    const spec = (BUSINESS_SEGMENT_FIELDS as Record<string, { min: number; max: number }>)[r.field];
    if (!spec) return fail('field_not_allowed');
    const key = `${r.field}:${r.op}`;
    if (seen.has(key)) return fail('rule_repeated');
    seen.add(key);
    if (r.value < spec.min || r.value > spec.max) fail('value_invalid');
  });
});
export type BusinessSegmentInput = z.infer<typeof businessSegmentInputSchema>;

export interface BusinessSegmentDto { id: string; name: string; status: 'active' | 'archived'; version: number; rules: BusinessSegmentRule[]; createdAt: string; updatedAt: string }
