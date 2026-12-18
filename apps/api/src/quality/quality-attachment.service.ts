import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { QUALITY_OPEN_STATUSES } from '@echo-grid-feedback/shared-types';
import { stripImageMetadata } from '../assets/image-sanitize';
import { sha256Hex } from '../assets/asset-store';
import type { R2BucketLike } from '../assets/r2-asset-store';
import { lock, type Reporter } from './quality-lifecycle.service';

export const ATTACHMENT_MAX_BYTES = 2 * 1024 * 1024;
export const ATTACHMENT_MAX_PER_REPORT = 3;
export type ScanVerdict = 'CLEAN' | 'INFECTED' | 'SCAN_UNAVAILABLE';
export interface AttachmentScanner { scan(bytes: Uint8Array): Promise<ScanVerdict> }

const isPng = (b: Uint8Array) => b.length > 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v);
const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const keyOf = (reportId: string, attachmentId: string) => `quality-reports/${reportId}/${attachmentId}`;
const notFound = () => new AppError('Report not found.', 404, 'NOT_FOUND');

/**
 * Malware scanning through an external scanner service (a ClamAV-class HTTP wrapper, configured with ATTACHMENT_SCANNER_URL and a bearer token). Contract: POST the
 * bytes, answer JSON {"verdict":"CLEAN"|"INFECTED"}. ANY other outcome (no URL, timeout, non-200, unknown verdict) is SCAN_UNAVAILABLE: the file is never served.
 */
export function httpScanner(env: { ATTACHMENT_SCANNER_URL?: string | undefined; ATTACHMENT_SCANNER_TOKEN?: string | undefined }, fetchImpl: typeof fetch = fetch): AttachmentScanner {
  return {
    async scan(bytes) {
      if (!env.ATTACHMENT_SCANNER_URL || !env.ATTACHMENT_SCANNER_URL.startsWith('https://')) return 'SCAN_UNAVAILABLE';
      try {
        const res = await fetchImpl(env.ATTACHMENT_SCANNER_URL, {
          method: 'POST', body: bytes as unknown as BodyInit, signal: AbortSignal.timeout(8000),
          headers: { 'Content-Type': 'application/octet-stream', ...(env.ATTACHMENT_SCANNER_TOKEN ? { Authorization: `Bearer ${env.ATTACHMENT_SCANNER_TOKEN}` } : {}) },
        });
        if (!res.ok) return 'SCAN_UNAVAILABLE';
        const v = ((await res.json()) as { verdict?: unknown }).verdict;
        return v === 'CLEAN' || v === 'INFECTED' ? v : 'SCAN_UNAVAILABLE';
      } catch { return 'SCAN_UNAVAILABLE'; }
    },
  };
}

type Deps = { db: Database; bucket: R2BucketLike; scanner: AttachmentScanner };

/**
 * A reporter attaches a screenshot to their OWN open report. Validation (size, magic bytes against the declared type, PNG/JPEG only), metadata stripping, a
 * per-report cap under the row lock, a random object key (no client file name), the private bucket, then the scan. The reporter's identity is never stored here.
 */
export async function uploadQualityAttachment({ db, bucket, scanner }: Deps, who: Reporter, reportId: string, input: Uint8Array, declaredType: string) {
  if (input.byteLength === 0) throw new AppError('The file is empty.', 400, 'VALIDATION_ERROR');
  if (input.byteLength > ATTACHMENT_MAX_BYTES) throw new AppError('The file is too large (2 MB at most).', 413, 'FILE_TOO_LARGE');
  const type = declaredType.split(';')[0]!.trim().toLowerCase();
  if (!((type === 'image/png' && isPng(input)) || (type === 'image/jpeg' && isJpeg(input)))) throw new AppError('Only PNG or JPEG images are accepted.', 415, 'UNSUPPORTED_TYPE');
  const clean = stripImageMetadata(input, type);
  if (!clean || clean.byteLength === 0 || clean.byteLength > ATTACHMENT_MAX_BYTES) throw new AppError('The image could not be read.', 422, 'CORRUPT_IMAGE');
  const digest = await sha256Hex(clean);
  const id = crypto.randomUUID();
  const key = keyOf(reportId, id);
  const check = async (tx: Parameters<Parameters<Database['transaction']>[0]>[0]) => {
    const cur = await lock(tx, reportId);
    const mine = who.kind === 'customer' ? cur.reporter_customer_id === who.id : cur.reporter_user_id === who.id;
    if (!mine) throw notFound();
    if (!(QUALITY_OPEN_STATUSES as readonly string[]).includes(cur.status)) throw new AppError('Screenshots can only be added to an open report.', 409, 'REPORT_CLOSED');
    const n = Number(((await tx.execute(sql`select count(*)::int as n from quality_report_attachments where report_id = ${reportId}::uuid`)).rows[0] as { n: number }).n);
    if (n >= ATTACHMENT_MAX_PER_REPORT) throw new AppError('A report can carry up to 3 screenshots.', 409, 'ATTACHMENT_LIMIT');
  };
  await db.transaction(check);
  try {
    await bucket.put(key, clean, { httpMetadata: { contentType: type }, customMetadata: { sha256: digest } });
  } catch { throw new AppError('Screenshot storage failed.', 503, 'STORAGE_FAILED'); }
  try {
    await db.transaction(async (tx) => {
      await check(tx);
      await tx.execute(sql`insert into quality_report_attachments (id, report_id, object_key, content_type, size_bytes, sha256)
                           values (${id}::uuid, ${reportId}::uuid, ${key}, ${type}, ${clean.byteLength}, ${digest})`);
    });
  } catch (e) {
    await bucket.delete(key).catch(() => undefined);
    throw e;
  }
  const row = { id };
  const verdict = await scanner.scan(clean);
  await applyVerdict(db, reportId, row.id, verdict, null);
  return { id: row.id, scanStatus: verdict === 'SCAN_UNAVAILABLE' ? 'SCAN_UNAVAILABLE' : verdict };
}

async function applyVerdict(db: Database, reportId: string, id: string, verdict: ScanVerdict, actorUserId: string | null) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`update quality_report_attachments set scan_status = ${verdict}, scanned_at = now() where id = ${id}::uuid`);
    await tx.execute(sql`insert into audit_log (actor_user_id, action, entity_type, entity_id, metadata)
      values (${actorUserId}::uuid, 'quality.attachment_scanned', 'quality_report', ${reportId}::uuid, ${JSON.stringify({ attachmentId: id, verdict })}::jsonb)`);
  });
}

/** Staff list: metadata only (never the reporter, the key or the bytes). */
export async function listQualityAttachments(db: Pick<Database, 'execute'>, reportId: string) {
  const r = await db.execute(sql`select id, content_type, size_bytes, scan_status, created_at from quality_report_attachments where report_id = ${reportId}::uuid order by created_at, id`);
  return (r.rows as Array<Record<string, unknown>>).map((x) => ({ id: x.id as string, contentType: x.content_type as string, sizeBytes: Number(x.size_bytes), scanStatus: x.scan_status as string, createdAt: new Date(x.created_at as string).toISOString() }));
}

/** The bytes, ONLY for a CLEAN attachment whose stored checksum still matches; every view is audited. */
export async function readCleanAttachment({ db, bucket }: Pick<Deps, 'db' | 'bucket'>, actorUserId: string, reportId: string, id: string) {
  const r = await db.execute(sql`select object_key, content_type, sha256, scan_status from quality_report_attachments where id = ${id}::uuid and report_id = ${reportId}::uuid`);
  const a = r.rows[0] as { object_key: string; content_type: string; sha256: string; scan_status: string } | undefined;
  if (!a) throw notFound();
  if (a.scan_status !== 'CLEAN') throw new AppError('This screenshot is not available (it has not passed the malware scan).', 409, 'ATTACHMENT_NOT_CLEAN');
  const obj = await bucket.get(a.object_key);
  if (!obj) throw notFound();
  const bytes = new Uint8Array(await obj.arrayBuffer());
  if ((await sha256Hex(bytes)) !== a.sha256) throw new AppError('The stored screenshot failed its integrity check.', 500, 'INTEGRITY');
  await db.execute(sql`insert into audit_log (actor_user_id, action, entity_type, entity_id, metadata)
    values (${actorUserId}::uuid, 'quality.attachment_viewed', 'quality_report', ${reportId}::uuid, ${JSON.stringify({ attachmentId: id })}::jsonb)`);
  return { bytes, contentType: a.content_type };
}

/** Re-run the scan for an attachment that was PENDING or SCAN_UNAVAILABLE (never for one already CLEAN or INFECTED). */
export async function rescanQualityAttachment({ db, bucket, scanner }: Deps, actorUserId: string, reportId: string, id: string) {
  const r = await db.execute(sql`select object_key, scan_status from quality_report_attachments where id = ${id}::uuid and report_id = ${reportId}::uuid`);
  const a = r.rows[0] as { object_key: string; scan_status: string } | undefined;
  if (!a) throw notFound();
  if (a.scan_status === 'CLEAN' || a.scan_status === 'INFECTED') throw new AppError('This screenshot has already been scanned.', 409, 'ALREADY_SCANNED');
  const obj = await bucket.get(a.object_key);
  if (!obj) throw notFound();
  const verdict = await scanner.scan(new Uint8Array(await obj.arrayBuffer()));
  await applyVerdict(db, reportId, id, verdict, actorUserId);
  return { id, scanStatus: verdict };
}

/** Deletes the stored object of every tombstone (report purge, account erasure), then the tombstone. Idempotent; bounded per call. */
export async function sweepQualityAttachmentTombstones({ db, bucket }: Pick<Deps, 'db' | 'bucket'>, actorUserId: string, limit = 50) {
  const r = await db.execute(sql`select object_key from quality_attachment_tombstones order by created_at, object_key limit ${limit}`);
  let removed = 0;
  for (const t of r.rows as Array<{ object_key: string }>) {
    await bucket.delete(t.object_key);
    await db.execute(sql`delete from quality_attachment_tombstones where object_key = ${t.object_key}`);
    removed += 1;
  }
  if (removed > 0) await db.execute(sql`insert into audit_log (actor_user_id, action, entity_type, metadata) values (${actorUserId}::uuid, 'quality.attachments_swept', 'quality_report', ${JSON.stringify({ removed })}::jsonb)`);
  return { removed };
}
