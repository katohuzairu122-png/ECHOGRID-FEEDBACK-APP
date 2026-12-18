import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { getAccountReportForReview, listOpenAccountReports, reviewAccountReport, reviewAccountReportSchema } from '../loyalty/account-report.service';
import {
  applyCustomerSanctionSchema,
  MAX_CUSTOMER_SUSPENSION_DAYS,
  type CustomerHistoryIntegrityDto,
  type CustomerSanctionEntryDto,
  type PlatformCustomerDetailDto,
  type PlatformCustomerDto,
} from '@echo-grid-feedback/shared-types';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { createRepositories, type Customer, type CustomerSanction } from '../repositories';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { maskPhone } from '../lib/mask';
import { isCustomerLimited } from '../lib/customer-limits';
import { loadCustomerIntelligence } from './customer-intelligence';
import { appealMessageSchema, listAppealMessagesForStaff, postStaffAppealMessage } from './customer-appeal-access.service';
import { decideSanctionAppeal, decideSanctionAppealSchema, getAppealForReview, listAppealQueue } from './customer-appeals.service';
import { localeSchema } from '@echo-grid-feedback/shared-types';

type Env = {
  Bindings: Bindings;
  Variables: AuthVariables & PlatformVariables & AuditVariables;
};

/**
 * Platform customer moderation (PLATFORM-CUSTOMERS-01, D3 amendment).
 *
 * "Present, not exposed": an admin can see that a customer exists and act on
 * them to control fraud and misuse, but a platform login never returns full
 * names, emails, full phone numbers or activity. Lookup is by customer id or a
 * full phone number the admin already has; there is no free-text browse and no
 * export. Every view and every action is written to the audit log.
 */
export const platformCustomerRoutes = new Hono<Env>();

platformCustomerRoutes.use('*', authenticate);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const E164_RE = /^\+[1-9]\d{7,14}$/;
const STATUSES = ['active', 'limited', 'suspended', 'banned'] as const;
type CustomerStatus = (typeof STATUSES)[number];
const MAX_PAGE = 50;

function toDto(customer: Customer, businessCount: number): PlatformCustomerDto {
  const limited = customer.status === 'active' && isCustomerLimited(customer);
  return {
    id: customer.id,
    maskedPhone: customer.phone ? maskPhone(customer.phone) : 'Not provided',
    status: limited ? 'limited' : (customer.status as CustomerStatus),
    suspendedUntil: customer.suspendedUntil ? customer.suspendedUntil.toISOString() : null,
    limitedUntil: limited && customer.limitedUntil ? customer.limitedUntil.toISOString() : null,
    businessCount,
    joinedAt: customer.createdAt.toISOString(),
  };
}

function toEntry(row: CustomerSanction): CustomerSanctionEntryDto {
  return {
    id: row.id,
    action: row.action as CustomerSanctionEntryDto['action'],
    reason: row.reason,
    suspendedUntil: row.suspendedUntil ? row.suspendedUntil.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

platformCustomerRoutes.get('/', requirePlatformRole(['support', 'admin']), async (c) => {
  const url = new URL(c.req.url);
  const search = url.searchParams.get('search')?.trim() || undefined;
  const statusParam = url.searchParams.get('status');
  if (statusParam && !STATUSES.includes(statusParam as CustomerStatus)) {
    throw new AppError(
      `Invalid status filter. Must be one of ${STATUSES.join(', ')}.`,
      400,
      'INVALID_STATUS_FILTER',
    );
  }
  let id: string | undefined;
  let phone: string | undefined;
  if (search) {
    if (UUID_RE.test(search)) id = search;
    else if (E164_RE.test(search)) phone = search;
    else {
      throw new AppError(
        'Search by customer id or a full phone number (+countrycode...).',
        400,
        'INVALID_CUSTOMER_SEARCH',
      );
    }
  }
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 25, 1), MAX_PAGE);
  const offset = Math.max(Number(url.searchParams.get('offset')) || 0, 0);
  const withoutBusiness = url.searchParams.get('withoutBusiness') === 'true';

  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const repos = createRepositories(db);
    const rows = await repos.customers.listForPlatform({
      id,
      phone,
      status: (statusParam as CustomerStatus) || undefined,
      withoutBusiness,
      limit,
      offset,
    });
    // The searched value is never stored in the audit log, only its kind.
    await repos.auditLog.record({
      actorUserId: c.get('userId'),
      action: 'platform.customer_list_viewed',
      entityType: 'customer',
      metadata: {
        searchKind: id ? 'id' : phone ? 'phone' : null,
        status: statusParam ?? null,
        withoutBusiness,
        resultCount: rows.length,
      },
    });
    return ok(
      c,
      rows.map((r) => toDto(r, r.businessCount)),
    );
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

// LOY-CAM-01DE: report review is independent of platform customer sanctions.
platformCustomerRoutes.get('/reports/queue', requirePlatformRole(['admin']), async (c) => {
  if (c.env.LOYALTY_ACCOUNT_REPORTS_ENABLED !== 'true') throw new AppError('Not found.', 404, 'NOT_FOUND');
  c.header('Cache-Control', 'private, no-store');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return ok(c, await listOpenAccountReports(db, c.get('userId'))); }
  finally { c.executionCtx.waitUntil(close()); }
});
platformCustomerRoutes.get('/reports/:reportId', requirePlatformRole(['admin']), async (c) => {
  if (c.env.LOYALTY_ACCOUNT_REPORTS_ENABLED !== 'true') throw new AppError('Not found.', 404, 'NOT_FOUND');
  const id = z.uuid().parse(c.req.param('reportId'));
  c.header('Cache-Control', 'private, no-store');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return ok(c, await getAccountReportForReview(db, id, c.get('userId'))); }
  finally { c.executionCtx.waitUntil(close()); }
});
platformCustomerRoutes.post('/reports/:reportId/review', requirePlatformRole(['admin']), async (c) => {
  if (c.env.LOYALTY_ACCOUNT_REPORTS_ENABLED !== 'true') throw new AppError('Not found.', 404, 'NOT_FOUND');
  const id = z.uuid().parse(c.req.param('reportId'));
  const body = await parseJsonBody(c.req.raw, reviewAccountReportSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await reviewAccountReport(db, id, c.get('userId'), body);
    c.set('auditAlreadyRecorded', true);
    return ok(c, result);
  } finally { c.executionCtx.waitUntil(close()); }
});

// MASTER-02c: sanction appeals. Administrators only; the customer side lives at /customer-sanction-appeals. Fail-closed 404 while CUSTOMER_APPEALS_ENABLED is off.
const appealsGate = (env: Bindings) => { if (env.CUSTOMER_APPEALS_ENABLED !== 'true') throw new AppError('Not found.', 404, 'NOT_FOUND'); };
platformCustomerRoutes.get('/appeals/queue', requirePlatformRole(['admin']), async (c) => {
  appealsGate(c.env);
  c.header('Cache-Control', 'private, no-store');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return ok(c, await listAppealQueue(db, c.get('userId'))); } finally { c.executionCtx.waitUntil(close()); }
});
platformCustomerRoutes.get('/appeals/:appealId', requirePlatformRole(['admin']), async (c) => {
  appealsGate(c.env);
  const id = z.uuid().parse(c.req.param('appealId'));
  c.header('Cache-Control', 'private, no-store');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const appeal = await getAppealForReview(db, id, c.get('userId'));
    return ok(c, { ...appeal, messages: await listAppealMessagesForStaff(db, id) });
  } finally { c.executionCtx.waitUntil(close()); }
});
platformCustomerRoutes.post('/appeals/:appealId/messages', requirePlatformRole(['admin']), async (c) => {
  appealsGate(c.env);
  const id = z.uuid().parse(c.req.param('appealId'));
  const body = await parseJsonBody(c.req.raw, appealMessageSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await postStaffAppealMessage(db, id, c.get('userId'), body);
    c.set('auditAlreadyRecorded', true);
    return ok(c, result, 201);
  } finally { c.executionCtx.waitUntil(close()); }
});
platformCustomerRoutes.post('/appeals/:appealId/decision', requirePlatformRole(['admin']), async (c) => {
  appealsGate(c.env);
  const id = z.uuid().parse(c.req.param('appealId'));
  const body = await parseJsonBody(c.req.raw, decideSanctionAppealSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await decideSanctionAppeal(db, id, c.get('userId'), body);
    c.set('auditAlreadyRecorded', true);
    return ok(c, result);
  } finally { c.executionCtx.waitUntil(close()); }
});

/** MASTER-02c: an audited administrative correction of a customer's saved interface language. Admin only, reason required; the customer can still change it themselves. */
const correctLanguageSchema = z.strictObject({ locale: localeSchema, reason: z.string().trim().min(5).max(300) });
platformCustomerRoutes.put('/:id/language', requirePlatformRole(['admin']), async (c) => {
  const id = c.req.param('id');
  if (!UUID_RE.test(id)) throw new AppError('Customer not found.', 404, 'CUSTOMER_NOT_FOUND');
  const body = await parseJsonBody(c.req.raw, correctLanguageSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const repos = createRepositories(db);
    const before = await repos.customers.findById(id);
    if (!before) throw new AppError('Customer not found.', 404, 'CUSTOMER_NOT_FOUND');
    const row = await repos.customers.setPreferredLocale(id, body.locale);
    c.set('auditMetadata', { action: 'customer.language_corrected_by_platform', entityType: 'customer', entityId: id, details: { from: before.preferredLocale ?? null, to: body.locale, reason: body.reason } });
    return ok(c, { locale: row?.preferredLocale ?? body.locale });
  } finally { c.executionCtx.waitUntil(close()); }
});

platformCustomerRoutes.get('/:id', requirePlatformRole(['support', 'admin']), async (c) => {
  const id = c.req.param('id');
  if (!UUID_RE.test(id)) throw new AppError('Customer not found.', 404, 'CUSTOMER_NOT_FOUND');

  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const repos = createRepositories(db);
    const customer = await repos.customers.findById(id);
    if (!customer) throw new AppError('Customer not found.', 404, 'CUSTOMER_NOT_FOUND');
    const [businessCount, history, warningCount] = await Promise.all([
      repos.customers.countBusinesses(id),
      repos.customerSanctions.listForCustomer(id),
      repos.customerSanctions.countWarnings(id),
    ]);
    await repos.auditLog.record({
      actorUserId: c.get('userId'),
      action: 'platform.customer_viewed',
      entityType: 'customer',
      entityId: id,
      metadata: {},
    });
    const reports = (await db.execute(sql`select count(*)::int as total, count(*) filter (where r.status = 'open')::int as open
      from loyalty_account_reports r join loyalty_accounts a on a.id = r.account_id where a.customer_id = ${id}::uuid`)).rows[0] as { total: number; open: number } | undefined;
    const intelligence = await loadCustomerIntelligence(db, id, { includeActivity: c.get('platformRole') === 'admin' });
    const detail: PlatformCustomerDetailDto = {
      ...toDto(customer, businessCount),
      intelligence,
      warningCount,
      history: history.map(toEntry),
      management: { phoneVerified: customer.phoneVerifiedAt != null, preferredLocale: customer.preferredLocale ?? null, reportsOpen: Number(reports?.open ?? 0), reportsTotal: Number(reports?.total ?? 0) },
    };
    return ok(c, detail);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

/**
 * PCC-18: verifies the tamper-evident moderation history of one customer. Read-only, counts and a flag only (no entry content). The chain
 * proves edits and gaps; a removed newest entry is caught by comparing with the immutable audit trail of applied sanctions.
 */
platformCustomerRoutes.get('/:id/history-integrity', requirePlatformRole(['support', 'admin']), async (c) => {
  const id = c.req.param('id');
  if (!UUID_RE.test(id)) throw new AppError('Customer not found.', 404, 'CUSTOMER_NOT_FOUND');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const repos = createRepositories(db);
    const customer = await repos.customers.findById(id);
    if (!customer) throw new AppError('Customer not found.', 404, 'CUSTOMER_NOT_FOUND');
    const chain = await repos.customerSanctions.chainStatus(id);
    const audited = (await db.execute(sql`select count(*)::int as n from audit_log where action = 'customer.sanction_applied_by_platform' and entity_type = 'customer' and entity_id = ${id}::uuid`)).rows[0] as { n: number } | undefined;
    const auditedEntries = Number(audited?.n ?? 0);
    await repos.auditLog.record({
      actorUserId: c.get('userId'),
      action: 'platform.customer_history_verified',
      entityType: 'customer',
      entityId: id,
      metadata: { valid: chain.valid },
    });
    const body: CustomerHistoryIntegrityDto = { ...chain, auditedEntries, tailTruncationSuspected: auditedEntries > chain.entries };
    c.header('Cache-Control', 'no-store');
    return ok(c, body);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

/**
 * Warn, suspend (timed), ban or lift. Admin only. A suspension or ban must
 * follow at least one recorded warning unless the admin sets skipWarning (for
 * severe fraud); the reason is mandatory and the choice is audited. A
 * suspended or banned customer is refused by every customer-facing check
 * (they all require status 'active'), so access to every business stops.
 */
platformCustomerRoutes.post('/:id/sanctions', requirePlatformRole(['admin']), async (c) => {
  const id = c.req.param('id');
  if (!UUID_RE.test(id)) throw new AppError('Customer not found.', 404, 'CUSTOMER_NOT_FOUND');
  const body = await parseJsonBody(c.req.raw, applyCustomerSanctionSchema);

  let until: Date | null = null;
  if (body.action === 'suspend' || body.action === 'limit') {
    until = new Date(body.suspendedUntil as string);
    const now = Date.now();
    if (until.getTime() <= now) {
      throw new AppError(
        'The end date must be in the future.',
        400,
        'INVALID_SUSPENSION_END',
      );
    }
    if (until.getTime() > now + MAX_CUSTOMER_SUSPENSION_DAYS * 86_400_000) {
      throw new AppError(
        `A limit or suspension can last at most ${MAX_CUSTOMER_SUSPENSION_DAYS} days. Use a ban for longer.`,
        400,
        'INVALID_SUSPENSION_END',
      );
    }
  }

  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await db.transaction(async (tx) => {
      const repos = createRepositories(tx);
      const customer = await repos.customers.findById(id);
      if (!customer) throw new AppError('Customer not found.', 404, 'CUSTOMER_NOT_FOUND');

      if (body.action === 'lift' && customer.status === 'active' && !isCustomerLimited(customer)) {
        throw new AppError('This customer is not restricted.', 409, 'CUSTOMER_NOT_RESTRICTED');
      }
      if (
        (body.action === 'limit' || body.action === 'suspend' || body.action === 'ban') &&
        !body.skipWarning
      ) {
        if ((await repos.customerSanctions.countWarnings(id)) === 0) {
          throw new AppError(
            'Record a warning first, or set skipWarning with a reason for severe fraud.',
            409,
            'WARNING_REQUIRED',
          );
        }
      }

      let updated: Customer = customer;
      const patchFor = {
        limit: { status: 'active', suspendedUntil: null, limitedUntil: until },
        suspend: { status: 'suspended', suspendedUntil: until, limitedUntil: null },
        ban: { status: 'banned', suspendedUntil: null, limitedUntil: null },
        lift: { status: 'active', suspendedUntil: null, limitedUntil: null },
      } as const;
      if (body.action !== 'warning') {
        updated = (await repos.customers.setModeration(id, patchFor[body.action])) ?? customer;
      }

      const entry = await repos.customerSanctions.record({
        customerId: id,
        action: body.action,
        reason: body.reason,
        suspendedUntil: until,
        actorUserId: c.get('userId'),
      });
      const [businessCount, history, warningCount] = await Promise.all([
        repos.customers.countBusinesses(id),
        repos.customerSanctions.listForCustomer(id),
        repos.customerSanctions.countWarnings(id),
      ]);
      return { entry, customer: updated, businessCount, history, warningCount };
    });

    c.set('auditMetadata', {
      action: 'customer.sanction_applied_by_platform',
      entityType: 'customer',
      entityId: id,
      details: {
        action: body.action,
        reason: body.reason,
        suspendedUntil: until ? until.toISOString() : null,
        skipWarning: body.skipWarning ?? false,
        sanctionId: result.entry.id,
        entryHash: result.entry.entryHash,
      },
    });

    const detail: PlatformCustomerDetailDto = {
      ...toDto(result.customer, result.businessCount),
      warningCount: result.warningCount,
      history: result.history.map(toEntry),
    };
    return ok(c, detail);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});
