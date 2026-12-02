import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { KioskService, KIOSK_DUPLICATE_WINDOW_MS, type KioskPrincipal } from '../../src/kiosk-terminal/kiosk.service';
import { parseCredential } from '../../src/kiosk-terminal/kiosk-credential';
import { signCustomerQrToken } from '../../src/qr/customer-qr-token';
import { appDbOf } from '../helpers/runtime-db';

const PEPPER = 'k'.repeat(48);
const QR = 'q'.repeat(48);
const secrets = { QR_TOKEN_SECRET: QR };
const T0 = new Date('2026-12-02T10:00:00Z');
const later = (ms: number) => new Date(T0.getTime() + ms);

describe.skipIf(!process.env.DATABASE_URL)('kiosk terminals (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client;
  let svc: KioskService;
  let repos: ReturnType<typeof createRepositories>;
  let bizA: string; let bizB: string; let owner: string;
  let branchA: string; let branchA2: string; let branchB: string;
  const cust: Record<string, string> = {};
  let n = 0;
  const nonce = () => `n${run}${String((n += 1)).padStart(10, '0')}x`;

  async function branchFor(business: string, name: string): Promise<string> {
    const r = await admin.query("INSERT INTO branches (business_id, name, slug) VALUES ($1, $2, $3) RETURNING id", [business, name, `${name.toLowerCase()}-${run}`]);
    return r.rows[0].id;
  }
  async function member(label: string, business: string, opts: { membership?: string; account?: string } = {}) {
    const c = await repos.customers.create({ phone: `+1557${Math.floor(Math.random() * 1e9)}${Date.now() % 1000}`, fullName: label } as never);
    await repos.customerMemberships.create({ customerId: c.id, businessId: business, status: (opts.membership ?? 'active') as never, onboardingSource: 'integration_test', onboardingReference: 'auto' });
    await admin.query("INSERT INTO loyalty_accounts (customer_id, business_id, status) VALUES ($1, $2, $3)", [c.id, business, opts.account ?? 'active']);
    cust[label] = c.id;
  }
  const qr = (label: string, epoch = 0) => signCustomerQrToken(cust[label]!, QR, epoch);
  const principalOf = async (): Promise<{ p: KioskPrincipal; credential: string; id: string }> => {
    const { terminal, credential } = await svc.register(bizA, owner, { label: 'Front', branchId: branchA }, PEPPER);
    const parsed = parseCredential(`Kiosk ${credential}`)!;
    const p = (await svc.authenticate(parsed, PEPPER))!;
    return { p, credential, id: terminal.id };
  };

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    const db = buildDb(admin);
    repos = createRepositories(db);
    svc = new KioskService(appDbOf(db));
    owner = (await repos.users.create({ email: `kiosk-owner-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    bizA = (await new BusinessService(appDbOf(db)).createBusiness({ name: `KIOSK A ${run}` } as never, owner)).businessId;
    bizB = (await new BusinessService(appDbOf(db)).createBusiness({ name: `KIOSK B ${run}` } as never, owner)).businessId;
    branchA = await branchFor(bizA, 'A1'); branchA2 = await branchFor(bizA, 'A2'); branchB = await branchFor(bizB, 'B1');
    for (const l of ['c1', 'c2', 'c3', 'c4']) await member(l, bizA);
    await member('suspended', bizA, { account: 'suspended' });
    await member('left', bizA, { membership: 'left' });
    await member('onlyB', bizB);
  });
  afterAll(async () => { await admin.end(); });

  it('registers a terminal, returns the credential once, and stores only a keyed hash', async () => {
    const { terminal, credential } = await svc.register(bizA, owner, { label: 'Entrance', branchId: branchA }, PEPPER);
    expect(credential).toMatch(/^kt_[0-9a-f]{32}\.[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(terminal)).not.toContain('credentialHash');
    const row = (await admin.query('SELECT * FROM kiosk_terminals WHERE id = $1', [terminal.id])).rows[0];
    const secret = credential.split('.')[1]!;
    expect(row.credential_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(secret);
    expect(Object.keys(row)).not.toContain('credential');
    expect(JSON.stringify(await svc.list(bizA))).not.toMatch(/credential_?hash|credentialHash/);
  });

  it('refuses a branch of another business and an invalid label', async () => {
    await expect(svc.register(bizA, owner, { label: 'x', branchId: branchB }, PEPPER)).rejects.toMatchObject({ status: 404 });
    await expect(svc.register(bizA, owner, { label: '  ', branchId: branchA }, PEPPER)).rejects.toMatchObject({ code: 'KIOSK_INVALID' });
    await expect(admin.query("INSERT INTO kiosk_terminals (business_id, branch_id, label, credential_hash) VALUES ($1,$2,'x',$3)", [bizA, branchB, 'a'.repeat(64)])).rejects.toThrow(/branch of its own business/);
  });

  it('authenticates only with the right secret; wrong secret, unknown id and revoked terminal are all null', async () => {
    const { credential, id } = await principalOf();
    const good = parseCredential(`Kiosk ${credential}`)!;
    expect(await svc.authenticate(good, PEPPER)).toMatchObject({ terminalId: id, businessId: bizA, branchId: branchA });
    expect(await svc.authenticate({ ...good, secret: 'A'.repeat(43) }, PEPPER)).toBeNull();
    expect(await svc.authenticate({ ...good, terminalId: crypto.randomUUID() }, PEPPER)).toBeNull();
    expect(await svc.authenticate(good, 'z'.repeat(48))).toBeNull(); // wrong pepper (a leaked table alone authenticates nothing)
    await svc.revoke(bizA, id, owner, T0);
    expect(await svc.authenticate(good, PEPPER)).toBeNull();
  });

  it('records a visit only (no points, no purchase) and returns an opaque reference', async () => {
    const { p } = await principalOf();
    const before = (await admin.query('SELECT points, visit_count, last_visit_at FROM loyalty_accounts WHERE customer_id = $1 AND business_id = $2', [cust.c1, bizA])).rows[0];
    const purchasesBefore = (await admin.query('SELECT count(*)::int AS n FROM loyalty_transactions WHERE loyalty_account_id IN (SELECT id FROM loyalty_accounts WHERE customer_id = $1)', [cust.c1])).rows[0].n;
    const res = await svc.checkin(p, { customerQrToken: await qr('c1'), nonce: nonce() }, T0, secrets);
    expect(res.recorded).toBe(true);
    expect(res.displayRef).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(res)).not.toContain(cust.c1!);
    expect((await admin.query('SELECT points, visit_count, last_visit_at FROM loyalty_accounts WHERE customer_id = $1 AND business_id = $2', [cust.c1, bizA])).rows[0]).toEqual(before);
    expect((await admin.query('SELECT count(*)::int AS n FROM loyalty_transactions WHERE loyalty_account_id IN (SELECT id FROM loyalty_accounts WHERE customer_id = $1)', [cust.c1])).rows[0].n).toBe(purchasesBefore);
    expect((await admin.query('SELECT count(*)::int AS n FROM kiosk_checkins WHERE customer_id = $1', [cust.c1])).rows[0].n).toBe(1);
  });

  it('refuses a replayed nonce and a duplicate visit inside the window; allows it after', async () => {
    const { p } = await principalOf();
    const fixed = nonce();
    await svc.checkin(p, { customerQrToken: await qr('c2'), nonce: fixed }, T0, secrets);
    await expect(svc.checkin(p, { customerQrToken: await qr('c3'), nonce: fixed }, later(1000), secrets)).rejects.toMatchObject({ code: 'KIOSK_REPLAY', status: 409 });
    await expect(svc.checkin(p, { customerQrToken: await qr('c2'), nonce: nonce() }, later(60_000), secrets)).rejects.toMatchObject({ code: 'KIOSK_DUPLICATE' });
    await expect(svc.checkin(p, { customerQrToken: await qr('c2'), nonce: nonce() }, later(KIOSK_DUPLICATE_WINDOW_MS + 1), secrets)).resolves.toMatchObject({ recorded: true });
  });

  it('refuses everything that is not an active member with an active account, with one generic error', async () => {
    const { p } = await principalOf();
    const attempts: [string, string][] = [['suspended', 'suspended account'], ['left', 'left membership'], ['onlyB', 'member of another business only']];
    for (const [label] of attempts) await expect(svc.checkin(p, { customerQrToken: await qr(label), nonce: nonce() }, T0, secrets)).rejects.toMatchObject({ code: 'KIOSK_CHECKIN_REFUSED', status: 404 });
    await expect(svc.checkin(p, { customerQrToken: 'not-a-token-at-all-not-a-token', nonce: nonce() }, T0, secrets)).rejects.toMatchObject({ code: 'KIOSK_CHECKIN_REFUSED' });
    await expect(svc.checkin(p, { customerQrToken: await signCustomerQrToken(cust.c4!, 'w'.repeat(48), 0), nonce: nonce() }, T0, secrets)).rejects.toMatchObject({ code: 'KIOSK_CHECKIN_REFUSED' });
    await admin.query('UPDATE customers SET qr_revocation_epoch = 5 WHERE id = $1', [cust.c4]);
    await expect(svc.checkin(p, { customerQrToken: await qr('c4', 0), nonce: nonce() }, T0, secrets)).rejects.toMatchObject({ code: 'KIOSK_CHECKIN_REFUSED' });
    await expect(svc.checkin(p, { customerQrToken: await qr('c1'), nonce: 'short' }, T0, secrets)).rejects.toMatchObject({ code: 'KIOSK_INVALID' });
  });

  it('a revoked terminal cannot record: revoke is immediate and the database enforces it too', async () => {
    const { p, id } = await principalOf();
    await svc.revoke(bizA, id, owner, T0);
    await expect(svc.checkin(p, { customerQrToken: await qr('c3'), nonce: nonce() }, later(30 * 60_000), secrets)).rejects.toMatchObject({ code: 'KIOSK_CHECKIN_REFUSED' });
    expect((await admin.query('SELECT count(*)::int AS n FROM kiosk_checkins WHERE terminal_id = $1', [id])).rows[0].n).toBe(0);
    await expect(svc.revoke(bizA, id, owner, T0)).rejects.toMatchObject({ code: 'KIOSK_ALREADY_REVOKED' });
  });

  it('isolates tenants: another business cannot list or revoke a terminal, and revoke-all touches only its own', async () => {
    const { id } = await principalOf();
    expect((await svc.list(bizB)).map((t) => t.id)).not.toContain(id);
    await expect(svc.revoke(bizB, id, owner, T0)).rejects.toMatchObject({ status: 404 });
    const { terminal: tb } = await svc.register(bizB, owner, { label: 'B', branchId: branchB }, PEPPER);
    expect(await svc.revokeAll(bizA, owner, T0)).toBeGreaterThanOrEqual(1);
    expect((await svc.list(bizB)).find((t) => t.id === tb.id)?.status).toBe('active');
    expect((await svc.list(bizA)).every((t) => t.status === 'revoked')).toBe(true);
  });

  it('database guards: credential/identity immutable, a revoked terminal is final, nothing is deleted, check-ins are append-only', async () => {
    const { terminal } = await svc.register(bizA, owner, { label: 'G', branchId: branchA }, PEPPER);
    await expect(admin.query("UPDATE kiosk_terminals SET credential_hash = $2 WHERE id = $1", [terminal.id, 'b'.repeat(64)])).rejects.toThrow(/immutable/);
    await expect(admin.query("UPDATE kiosk_terminals SET branch_id = $2 WHERE id = $1", [terminal.id, branchA2])).rejects.toThrow(/immutable/);
    await expect(admin.query('DELETE FROM kiosk_terminals WHERE id = $1', [terminal.id])).rejects.toThrow(/never deleted/);
    await expect(admin.query('TRUNCATE kiosk_checkins')).rejects.toThrow(/append-only/);
    await expect(admin.query("UPDATE kiosk_checkins SET nonce = 'x'")).rejects.toThrow(/append-only/);
    await expect(admin.query('DELETE FROM kiosk_checkins')).rejects.toThrow(/append-only/);
    await svc.revoke(bizA, terminal.id, owner, T0);
    await expect(admin.query("UPDATE kiosk_terminals SET status = 'active', revoked_at = NULL WHERE id = $1", [terminal.id])).rejects.toThrow(/revoked kiosk terminal/);
  });
});
