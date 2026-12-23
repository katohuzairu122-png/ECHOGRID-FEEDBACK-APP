import { z } from 'zod';

/**
 * NGMP-02: platform segments. A segment is a saved, versioned, bounded rule set over ONE population (businesses or customers). Rules are an
 * allowlist of typed filters, never SQL. The platform sees COUNTS only ("present, not exposed"); no member list or export exists. Business-owned
 * segments (RFM) are a separate scope and are not touched by this contract.
 */
export const PLATFORM_SEGMENT_AUDIENCES = ['business', 'customer'] as const;
export type PlatformSegmentAudience = (typeof PLATFORM_SEGMENT_AUDIENCES)[number];

export const MAX_SEGMENT_RULES = 12;
/** Counts below this are reported as suppressed, so a narrow rule cannot single out a person or a small business. */
export const SEGMENT_MIN_REPORTABLE_COUNT = 5;

type FieldSpec = { kind: 'enum'; values: readonly string[] } | { kind: 'text'; max: number } | { kind: 'int'; min: number; max: number } | { kind: 'country' };

/** Allowed filters per population. Operators: `eq` for enum/text/country, `gte`/`lte` for integers. */
export const PLATFORM_SEGMENT_FIELDS: Record<PlatformSegmentAudience, Record<string, FieldSpec>> = {
  business: {
    status: { kind: 'enum', values: ['active', 'suspended', 'archived'] },
    industry: { kind: 'text', max: 100 },
    country: { kind: 'country' },
    planKey: { kind: 'text', max: 100 },
    createdWithinDays: { kind: 'int', min: 1, max: 3650 },
    activeMembers: { kind: 'int', min: 0, max: 100_000_000 },
  },
  customer: {
    status: { kind: 'enum', values: ['active', 'limited', 'suspended', 'banned'] },
    locale: { kind: 'text', max: 20 },
    createdWithinDays: { kind: 'int', min: 1, max: 3650 },
    membershipCount: { kind: 'int', min: 0, max: 10_000 },
  },
};

const ruleSchema = z.object({
  field: z.string().min(1).max(40),
  op: z.enum(['eq', 'gte', 'lte']),
  value: z.union([z.string().max(100), z.number().finite()]),
}).strict();
export type PlatformSegmentRule = z.infer<typeof ruleSchema>;

export const platformSegmentInputSchema = z.object({
  audience: z.enum(PLATFORM_SEGMENT_AUDIENCES),
  name: z.string().trim().min(1).max(80),
  rules: z.array(ruleSchema).min(1).max(MAX_SEGMENT_RULES),
}).strict().superRefine((input, ctx) => {
  const spec = PLATFORM_SEGMENT_FIELDS[input.audience];
  const seen = new Set<string>();
  input.rules.forEach((rule, index) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', path: ['rules', index], message });
    const field = spec[rule.field];
    if (!field) return fail('field_not_allowed');
    if (seen.has(rule.field)) return fail('field_repeated');
    seen.add(rule.field);
    if (field.kind === 'int') {
      if (typeof rule.value !== 'number' || !Number.isInteger(rule.value) || rule.value < field.min || rule.value > field.max) return fail('value_invalid');
      if (rule.field === 'createdWithinDays' && rule.op !== 'lte') return fail('operator_invalid');
      return;
    }
    if (rule.op !== 'eq') return fail('operator_invalid');
    if (typeof rule.value !== 'string') return fail('value_invalid');
    if (field.kind === 'enum' && !field.values.includes(rule.value)) return fail('value_invalid');
    if (field.kind === 'text' && (rule.value.length === 0 || rule.value.length > field.max)) return fail('value_invalid');
    if (field.kind === 'country' && !/^[A-Z]{2}$/.test(rule.value)) return fail('value_invalid');
  });
});
export type PlatformSegmentInput = z.infer<typeof platformSegmentInputSchema>;

export const platformSegmentPreviewSchema = z.object({ audience: z.enum(PLATFORM_SEGMENT_AUDIENCES), rules: z.array(ruleSchema).min(1).max(MAX_SEGMENT_RULES) }).strict();

export interface PlatformSegmentCountDto {
  /** Null when the real count is below the reporting threshold. */
  count: number | null;
  suppressed: boolean;
  evaluatedAt: string;
}
export interface PlatformSegmentDto {
  id: string;
  audience: PlatformSegmentAudience;
  name: string;
  status: 'active' | 'archived';
  version: number;
  rules: PlatformSegmentRule[];
  createdAt: string;
  updatedAt: string;
}

/** The count a caller may see: exact at or above the threshold, otherwise suppressed. */
export function reportableCount(count: number, evaluatedAt: Date): PlatformSegmentCountDto {
  return count >= SEGMENT_MIN_REPORTABLE_COUNT
    ? { count, suppressed: false, evaluatedAt: evaluatedAt.toISOString() }
    : { count: null, suppressed: true, evaluatedAt: evaluatedAt.toISOString() };
}
