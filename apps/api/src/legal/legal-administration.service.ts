import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { INTENDED_UI_LOCALES } from '@echo-grid-feedback/shared-types';
import type { Database } from '../db/client';
import { createRepositories } from '../repositories';
import { AppError } from '../lib/errors';
import { LEGAL_DOCUMENT_SLUGS } from '../db/schema/legal-documents';
import { localizedLegalLocalesAvailable, localizationProvenance } from './prelaunch-localized';

/**
 * MASTER-03D: administrative views over the existing Legal Center. Nothing here writes a legal document, an acceptance or a consent record; the single write is
 * a translation-error report, which is a work item and never edits text.
 */
export const translationReportCreateSchema = z.strictObject({
  slug: z.enum(LEGAL_DOCUMENT_SLUGS),
  locale: z.enum(INTENDED_UI_LOCALES),
  sectionNo: z.number().int().min(1).max(99).optional(),
  issue: z.string().trim().min(5).max(1000),
  suggestedText: z.string().trim().min(1).max(1000).optional(),
});
export const translationReportDecisionSchema = z.strictObject({
  to: z.enum(['accepted', 'rejected', 'resolved']),
  note: z.string().trim().min(1).max(500),
});
export const compareQuerySchema = z.strictObject({ from: z.uuid(), to: z.uuid() });

/** Section headings whose change the Community terms already define as material (eligibility, obligations, points, privacy purposes, restrictions). */
const MATERIAL_HINTS = /eligib|obligation|points|privacy|purpose|restriction|retention|liabilit|fees|billing|governing law|age/i;

export async function legalOverview(db: Database) {
  const docs = await db.execute(sql`select d.slug,
      coalesce(json_agg(json_build_object('id', v.id, 'locale', v.locale, 'jurisdiction', v.jurisdiction, 'versionNo', v.version_no, 'status', v.status,
        'translationStatus', v.translation_status, 'publishedAt', v.published_at) order by v.locale, v.version_no desc) filter (where v.id is not null), '[]'::json) as versions
    from legal_documents d left join legal_document_versions v on v.document_id = d.id group by d.slug order by d.slug`);
  const reports = await db.execute(sql`select slug, locale, status, count(*)::int as n from legal_translation_reports group by slug, locale, status`);
  const business = await db.execute(sql`select version_no as "versionNo", locale, count(*)::int as n from business_agreement_acceptances group by version_no, locale order by version_no desc, locale`);
  const community = await db.execute(sql`select consent_version as "consentVersion", status, count(*)::int as n from consent_grants where purpose = 'community_membership' group by consent_version, status order by consent_version, status`);
  const current = await db.execute(sql`select p.version, p.created_at as "createdAt" from community_terms_current c join community_terms_publications p on p.id = c.publication_id where c.purpose = 'community_membership'`);
  const openByDoc = new Map<string, number>();
  for (const r of reports.rows as { slug: string; status: string; n: number }[]) if (r.status === 'open') openByDoc.set(r.slug, (openByDoc.get(r.slug) ?? 0) + r.n);
  const available = localizedLegalLocalesAvailable();
  return {
    previewLocales: INTENDED_UI_LOCALES.map((l) => ({ locale: l, available: available.includes(l), provenance: localizationProvenance(l) })),
    documents: (docs.rows as { slug: string; versions: unknown[] }[]).map((d) => ({ ...d, openTranslationReports: openByDoc.get(d.slug) ?? 0 })),
    acceptance: { businessAgreement: business.rows, communityMembership: community.rows, currentCommunityTerms: current.rows[0] ?? null },
  };
}

type Line = { type: 'same' | 'added' | 'removed'; text: string };

/** Paragraph-level longest-common-subsequence diff. Bounded: documents are capped at a few hundred lines. */
export function diffLines(a: string[], b: string[]): Line[] {
  const n = a.length, m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const out: Line[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ type: 'same', text: a[i]! }); i++; j++; }
    else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) { out.push({ type: 'removed', text: a[i]! }); i++; }
    else { out.push({ type: 'added', text: b[j]! }); j++; }
  }
  while (i < n) out.push({ type: 'removed', text: a[i++]! });
  while (j < m) out.push({ type: 'added', text: b[j++]! });
  return out;
}

export async function compareVersions(db: Database, actorUserId: string, input: z.infer<typeof compareQuerySchema>) {
  const q = compareQuerySchema.parse(input);
  const rows = await db.execute(sql`select v.id, v.document_id as "documentId", v.locale, v.jurisdiction, v.version_no as "versionNo", v.status, v.title, v.body, v.content_digest as "contentDigest"
    from legal_document_versions v where v.id in (${q.from}::uuid, ${q.to}::uuid)`);
  const by = new Map((rows.rows as { id: string; documentId: string; body: string; title: string; locale: string; versionNo: number; status: string; contentDigest: string }[]).map((r) => [r.id, r]));
  const from = by.get(q.from), to = by.get(q.to);
  if (!from || !to) throw new AppError('Version not found.', 404, 'LEGAL_NOT_FOUND');
  if (from.documentId !== to.documentId || from.locale !== to.locale) throw new AppError('Only versions of the same document and language can be compared.', 422, 'LEGAL_COMPARE_MISMATCH');
  const lines = diffLines(from.body.split('\n'), to.body.split('\n'));
  const changed = lines.filter((l) => l.type !== 'same');
  const suggestion = changed.length === 0 && from.title === to.title ? 'no_change' : changed.some((l) => MATERIAL_HINTS.test(l.text)) ? 'review_as_material' : 'likely_non_material';
  await createRepositories(db).auditLog.record({ actorUserId, action: 'legal.versions_compared', entityType: 'legal_document_version', entityId: q.to, metadata: { from: q.from, to: q.to } });
  return {
    from: { id: from.id, versionNo: from.versionNo, status: from.status, contentDigest: from.contentDigest },
    to: { id: to.id, versionNo: to.versionNo, status: to.status, contentDigest: to.contentDigest },
    titleChanged: from.title !== to.title,
    counts: { added: lines.filter((l) => l.type === 'added').length, removed: lines.filter((l) => l.type === 'removed').length, unchanged: lines.filter((l) => l.type === 'same').length },
    /** Advisory only. The material-change decision stays with the approver and, for Community terms, with the governed publication input. */
    materialChange: { advisory: true, suggestion },
    lines: lines.slice(0, 800),
  };
}

export async function createTranslationReport(db: Database, reporterId: string, input: z.infer<typeof translationReportCreateSchema>) {
  const body = translationReportCreateSchema.parse(input);
  return db.transaction(async (tx) => {
    const row = await tx.execute(sql`insert into legal_translation_reports (slug, locale, section_no, issue, suggested_text, reporter_user_id)
      values (${body.slug}, ${body.locale}, ${body.sectionNo ?? null}, ${body.issue}, ${body.suggestedText ?? null}, ${reporterId}::uuid) returning id, status`);
    const id = (row.rows[0] as { id: string }).id;
    await createRepositories(tx).auditLog.record({ actorUserId: reporterId, action: 'legal.translation_report_created', entityType: 'legal_translation_report', entityId: id, metadata: { slug: body.slug, locale: body.locale } });
    return row.rows[0];
  });
}

export async function listTranslationReports(db: Database, status?: string) {
  const s = z.enum(['open', 'accepted', 'rejected', 'resolved']).optional().parse(status);
  const rows = await db.execute(sql`select id, slug, locale, section_no as "sectionNo", issue, suggested_text as "suggestedText", status, created_at as "createdAt", handled_at as "handledAt", handler_note as "handlerNote"
    from legal_translation_reports ${s ? sql`where status = ${s}` : sql``} order by created_at desc, id limit 100`);
  return rows.rows;
}

export async function decideTranslationReport(db: Database, id: string, handlerId: string, input: z.infer<typeof translationReportDecisionSchema>) {
  const body = translationReportDecisionSchema.parse(input);
  return db.transaction(async (tx) => {
    const found = await tx.execute(sql`select status from legal_translation_reports where id = ${id}::uuid for update`);
    if (!found.rows.length) throw new AppError('Report not found.', 404, 'NOT_FOUND');
    const current = (found.rows[0] as { status: string }).status;
    const allowed = current === 'open' ? ['accepted', 'rejected'] : current === 'accepted' ? ['resolved'] : [];
    if (!allowed.includes(body.to)) throw new AppError('This report cannot move to that state.', 409, 'REPORT_STATE_CONFLICT');
    await tx.execute(sql`update legal_translation_reports set status = ${body.to}, handled_by = ${handlerId}::uuid, handled_at = now(), handler_note = ${body.note} where id = ${id}::uuid`);
    await createRepositories(tx).auditLog.record({ actorUserId: handlerId, action: 'legal.translation_report_decided', entityType: 'legal_translation_report', entityId: id, metadata: { to: body.to } });
    return { id, status: body.to };
  });
}

/** Administrative audit history for the Legal Center: the append-only audit log rows whose action starts with legal. or whose entity is a legal version. */
export async function legalAuditHistory(db: Database) {
  const rows = await db.execute(sql`select id, action, entity_type as "entityType", entity_id as "entityId", actor_user_id as "actorUserId", created_at as "createdAt"
    from audit_log where action like 'legal.%' or action like 'legal_document.%' or entity_type in ('legal_document_version','legal_translation_report') order by created_at desc, id limit 100`);
  return rows.rows;
}
