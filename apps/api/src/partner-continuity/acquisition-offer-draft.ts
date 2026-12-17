import { z } from 'zod';

/**
 * PCA-04 candidate draft contract only. These are proposed offer categories,
 * not an approved issuance catalogue. The inputs describe a business-funded
 * benefit, never a transferable value, credit award or claim settlement.
 * No persistence, publication, reservation or fulfillment path exists here.
 */
const text = (max: number) => z.string().trim().min(1).max(max);
const instant = z.iso.datetime({ offset: true });
const base = z.object({
  title: text(100),
  benefitDescription: text(600),
  conditions: text(600),
  fulfillmentInstructions: text(600),
  funding: z.literal('destination_business'),
  startsAt: instant,
  endsAt: instant,
  capacity: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  branchIds: z.array(z.uuid()).max(100).refine(v => new Set(v).size === v.length, 'Duplicate branch'),
});
const benefit = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('complimentary_item'), item: text(160), purchaseRequired: z.literal(false) }),
  z.strictObject({ kind: z.literal('first_purchase_discount'), discountDescription: text(160), purchaseRequired: z.literal(true) }),
  z.strictObject({ kind: z.literal('destination_bonus_points'), points: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), purchaseRequired: z.boolean() }),
]);
export const acquisitionOfferDraftSchema = base.extend({ benefit }).strict().superRefine((draft, ctx) => {
  if (Date.parse(draft.endsAt) <= Date.parse(draft.startsAt)) {
    ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'End must follow start' });
  }
});
export type AcquisitionOfferDraft = z.infer<typeof acquisitionOfferDraftSchema>;

export function reviewAcquisitionDraft(input: unknown) {
  const parsed = acquisitionOfferDraftSchema.safeParse(input);
  if (!parsed.success) return { valid: false as const, issues: parsed.error.issues.map(i => ({ path: i.path.map(String).join('.'), code: i.code })) };
  return {
    valid: true as const,
    draft: parsed.data,
    // Structural validation is intentionally not eligibility, compliance
    // review, permission to issue, or a financially binding reservation.
    publication: 'blocked' as const,
    blockers: ['OFFER_POLICY_NOT_AUTHORIZED','CAPABILITY_APPROVAL_NOT_IMPLEMENTED','OFFER_REVIEW_NOT_IMPLEMENTED'],
  };
}
