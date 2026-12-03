/** CONT-11: the business-facing model for RFM segmentation. The API owns validation (`validateRfmConfig`); this module only turns form text into the config object and back. */
export const RFM_SEGMENTS = ['champions', 'loyal', 'growing', 'new', 'needs_attention', 'at_risk', 'inactive', 'lost', 'unclassified'] as const;
export type RfmSegment = (typeof RFM_SEGMENTS)[number];
export const RULE_ROWS = 6;

export interface RfmRangeDto { min?: number; max?: number }
export interface RfmRuleDto { segment: Exclude<RfmSegment, 'unclassified'>; recency?: RfmRangeDto; frequency?: RfmRangeDto; monetary?: RfmRangeDto; firstPurchaseWithinDays?: number }
export interface RfmConfigDto { version: number; lookbackDays?: number; recencyDayBounds: number[]; frequencyBounds: number[]; monetaryBounds: string[]; rules: RfmRuleDto[] }
export interface RfmConfigRowDto { id: string; version: number; status: 'draft' | 'active' | 'archived'; config: RfmConfigDto; createdAt: string; activatedAt: string | null; archivedAt: string | null }
export interface RfmMemberDto { membershipId: string; customerId: string; result: { recencyDays: number | null; frequency: number; monetary: string; scores: { recency: number; frequency: number; monetary: number } | null; segment: RfmSegment; ruleIndex: number | null } }
export interface RfmSegmentsDto { distribution: { asOf: string; configId: string | null; counts: Record<RfmSegment, number>; customers: number }; members: RfmMemberDto[] }

const list = (raw: string): string[] => raw.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
const num = (raw: FormDataEntryValue | null): number | undefined => {
  const s = String(raw ?? '').trim();
  if (s === '') return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : Number.NaN; // NaN is carried through so the API rejects it instead of it being silently dropped
};
function range(form: FormData, prefix: string): RfmRangeDto | undefined {
  const min = num(form.get(`${prefix}Min`));
  const max = num(form.get(`${prefix}Max`));
  if (min === undefined && max === undefined) return undefined;
  return { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) };
}

/** Builds the config from the form. Blank rule rows are skipped. Nothing is defaulted: an empty bound list stays empty so the API refuses it. */
export function buildRfmConfigFromForm(form: FormData): RfmConfigDto {
  const rules: RfmRuleDto[] = [];
  for (let i = 0; i < RULE_ROWS; i += 1) {
    const segment = String(form.get(`rule${i}Segment`) ?? '');
    if (!segment) continue;
    const recency = range(form, `rule${i}Recency`);
    const frequency = range(form, `rule${i}Frequency`);
    const monetary = range(form, `rule${i}Monetary`);
    const first = num(form.get(`rule${i}First`));
    rules.push({ segment: segment as RfmRuleDto['segment'], ...(recency ? { recency } : {}), ...(frequency ? { frequency } : {}), ...(monetary ? { monetary } : {}), ...(first !== undefined ? { firstPurchaseWithinDays: first } : {}) });
  }
  const lookback = num(form.get('lookbackDays'));
  return {
    version: 1,
    ...(lookback !== undefined ? { lookbackDays: lookback } : {}),
    recencyDayBounds: list(String(form.get('recencyDayBounds') ?? '')).map(Number),
    frequencyBounds: list(String(form.get('frequencyBounds') ?? '')).map(Number),
    monetaryBounds: list(String(form.get('monetaryBounds') ?? '')),
    rules,
  };
}

export const sortedSegments = (counts: Record<RfmSegment, number>): { segment: RfmSegment; count: number }[] =>
  RFM_SEGMENTS.map((segment) => ({ segment, count: counts[segment] ?? 0 }));

export const isSegment = (v: string | undefined): v is RfmSegment => !!v && (RFM_SEGMENTS as readonly string[]).includes(v);
