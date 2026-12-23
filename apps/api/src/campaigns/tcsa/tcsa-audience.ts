import { sql } from 'drizzle-orm';
import { evaluateScreening, screeningResultCanonical, type ScreeningInput } from '@echo-grid-feedback/shared-types';
import type { Database } from '../../db/client';
import { AppError } from '../../lib/errors';
import { CommunityScreeningService } from '../../network/community-screening.service';
import type { ProductSpec } from './policy';

/**
 * TCSA-09C/D/F: distribution governance for merchant-funded campaigns. This is a MERCHANT COMMERCIAL path: it never grants official Tentaship publishing
 * authority and never touches network_posts or the official publication tables; it reuses only the MEDIA-01 screening policy and the platform-admin
 * `network:moderate` permission. Rules (also enforced by database triggers, see migration 0201):
 *  - business / segment: live at publication (own members; no platform approval).
 *  - community: automated screening; a pass releases it, "needs review" routes it to platform review (two approvers), a correction failure rejects it.
 *  - network: screening pass AND two distinct platform approvers (never the publisher).
 *  - public: refused.
 * The state model is the existing `tcsa_publications.status`, extended: draft, pending_screening, pending_review, approved, active, suspended, expired,
 * rejected, closed. Terms are immutable; a closed, rejected or expired publication never reopens and a suspended one can only be closed.
 */
export const REQUIRED_APPROVALS = 2;
const rowsOf = <T>(r: { rows?: T[] }): T[] => r.rows ?? [];
const sha256 = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');

type Pub = { id: string; business_id: string; audience: string; status: string; created_by: string; template: string | null; terms: { product?: ProductSpec } | null };

async function lock(tx: Database, id: string): Promise<Pub> {
  const r = await tx.execute<Pub>(sql`select id, business_id, audience, status, created_by, template, terms from tcsa_publications where id = ${id} for update`);
  const row = rowsOf(r)[0];
  if (!row) throw new AppError('Not found.', 404, 'NOT_FOUND');
  return row;
}

/** The only free text a campaign carries is the product block; everything else is structured. An image is always sent to review (policy imagesRequireReview). */
export function screeningInputOf(p: Pub): ScreeningInput {
  const prod = p.terms?.product;
  if (!prod) return { body: 'Merchant campaign', contentLocale: 'en' };
  return { title: prod.name, body: prod.description?.trim() ? prod.description : prod.name, contentLocale: 'en', hasImage: Boolean(prod.imageUrl) };
}

export type ScreenOutcome = { status: string; verdict: string; reasons?: string[] };

export async function screenPublication(db: Database, publicationId: string): Promise<ScreenOutcome> {
  const svc = new CommunityScreeningService(db);
  const policy = await svc.activePolicy();
  return db.transaction(async (tx) => {
    const p = await lock(tx as unknown as Database, publicationId);
    if (p.status !== 'pending_screening') return { status: p.status, verdict: 'already_decided' };
    const biz = rowsOf(await tx.execute<{ active: boolean; published: boolean }>(sql`
      select (b.status = 'active') as active, coalesce(pp.publication_state = 'published', false) as published
      from businesses b left join business_public_profiles pp on pp.business_id = b.id where b.id = ${p.business_id}`))[0];
    const result = evaluateScreening(screeningInputOf(p), {
      businessActive: Boolean(biz?.active), profilePublished: Boolean(biz?.published), allowedLinkHost: null, recentBodies: [], postsInLast24h: 0, dailyCap: 1,
    }, policy);
    if (result.verdict === 'checking') throw new AppError('Screening could not be completed. Try again.', 503, 'SCREENING_UNAVAILABLE');
    const digest = await sha256(screeningResultCanonical(result));
    await tx.execute(sql`
      insert into tcsa_publication_reviews (publication_id, business_id, kind, outcome, evidence)
      values (${p.id}, ${p.business_id}, 'screening', ${result.verdict}, ${JSON.stringify({ policyVersion: result.policyVersion, resultDigest: digest, reasons: result.checks.filter((c) => c.reasonCode).map((c) => c.reasonCode) })}::jsonb)`);
    // community + eligible => live; everything that is not a clean pass for a community campaign, and every network campaign, waits for people.
    const next = result.verdict === 'correction_required' ? 'rejected'
      : result.verdict === 'eligible' && p.audience === 'community' ? 'active' : 'pending_review';
    await tx.execute(sql`update tcsa_publications set status = ${next} where id = ${p.id}`);
    return { status: next, verdict: result.verdict, reasons: result.checks.filter((c) => c.reasonCode).map((c) => c.reasonCode!) };
  });
}

export type Decision = 'approve' | 'reject' | 'suspend';
const REASON = /^[a-z0-9_]{1,64}$/;

/** A platform-admin decision. The caller (route) has already enforced the platform admin role and `network:moderate`. */
export async function decidePublication(db: Database, publicationId: string, reviewerId: string, decision: Decision, reasonCode: string): Promise<{ status: string; approvals: number }> {
  if (!REASON.test(reasonCode)) throw new AppError('A reason code is required.', 422, 'REASON_REQUIRED');
  try {
    return await db.transaction(async (tx) => {
      const d = tx as unknown as Database;
      const p = await lock(d, publicationId);
      if (p.audience !== 'community' && p.audience !== 'network') throw new AppError('This audience has no platform review.', 409, 'NOT_REVIEWABLE');
      if (p.created_by === reviewerId) throw new AppError('The publisher cannot review its own publication.', 403, 'REVIEW_SEPARATION');
      const needed = decision === 'suspend' ? 'active' : 'pending_review';
      if (p.status !== needed) throw new AppError('This publication is not in a reviewable state.', 409, 'STATE_CONFLICT');
      const kind = decision === 'approve' ? 'approval' : decision === 'reject' ? 'rejection' : 'suspension';
      await tx.execute(sql`insert into tcsa_publication_reviews (publication_id, business_id, kind, reviewer_id, outcome, reason_code)
        values (${p.id}, ${p.business_id}, ${kind}, ${reviewerId}, ${decision}, ${reasonCode})`);
      const approvals = Number(rowsOf(await tx.execute<{ n: string }>(sql`select count(distinct reviewer_id)::text as n from tcsa_publication_reviews where publication_id = ${p.id} and kind = 'approval'`))[0]?.n ?? 0);
      let status = p.status;
      if (decision === 'reject') status = 'rejected';
      else if (decision === 'suspend') status = 'suspended';
      else if (approvals >= REQUIRED_APPROVALS) status = 'active';
      if (status !== p.status) await tx.execute(sql`update tcsa_publications set status = ${status} where id = ${p.id}`);
      return { status, approvals };
    });
  } catch (e) {
    const m = String((e as { cause?: { message?: string } })?.cause?.message ?? (e as Error).message ?? '');
    if (/tcsa_publication_reviews_reviewer_uq|duplicate key/i.test(m)) throw new AppError('You have already reviewed this publication.', 409, 'ALREADY_REVIEWED');
    if (/TCSA_REVIEW_REQUIRED/.test(m)) throw new AppError('The publication has not met the release requirements.', 409, 'REVIEW_REQUIRED');
    throw e;
  }
}

export async function reviewQueue(db: Database): Promise<{ id: string; businessId: string; audience: string; template: string | null; createdAt: string; approvals: number; screening: string | null }[]> {
  const r = await db.execute<{ id: string; business_id: string; audience: string; template: string | null; created_at: Date; approvals: number; screening: string | null }>(sql`
    select p.id, p.business_id, p.audience, p.template, p.created_at,
      (select count(distinct reviewer_id)::int from tcsa_publication_reviews v where v.publication_id = p.id and v.kind = 'approval') as approvals,
      (select outcome from tcsa_publication_reviews v where v.publication_id = p.id and v.kind = 'screening' order by v.created_at desc limit 1) as screening
    from tcsa_publications p where p.status = 'pending_review' and p.audience in ('community','network') order by p.created_at limit 200`);
  return rowsOf(r).map((x) => ({ id: x.id, businessId: x.business_id, audience: x.audience, template: x.template, createdAt: new Date(x.created_at).toISOString(), approvals: x.approvals, screening: x.screening }));
}

/** Active publications whose window has ended become `expired` (never reopened). Idempotent; safe to run on any schedule. */
export async function expireDue(db: Database, now: Date): Promise<number> {
  const r = await db.execute(sql`update tcsa_publications set status = 'expired' where status = 'active' and terms is not null and (terms->>'ends')::bigint <= ${now.getTime()} returning id`);
  return rowsOf(r).length;
}
