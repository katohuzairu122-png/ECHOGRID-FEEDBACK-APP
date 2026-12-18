import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildStaffInvitationEmail, deliverStaffInvitationEmail, staffInvitationLink } from './staff-invitation-email';
import type { EmailMessage, EmailService } from '../notifications/email.service';

const TOKEN = `psi_${'A'.repeat(43)}`;
const base = { ENVIRONMENT: 'staging' as const, WEB_BASE_URL: 'https://app.example.test/', RESEND_API_KEY: '', RESEND_FROM_ADDRESS: '' };
const invitation = { to: 'new.person@example.test', role: 'support', token: TOKEN, expiresAt: '2026-12-21T01:00:00.000Z' };
const recording = (failures: number): { service: EmailService; sent: EmailMessage[]; calls: () => number } => {
  const sent: EmailMessage[] = []; let n = 0;
  return { sent, calls: () => n, service: { send: async (m) => { n += 1; if (n <= failures) throw new Error('provider down'); sent.push(m); } } };
};

afterEach(() => { vi.restoreAllMocks(); });

describe('CL-03 staff invitation email', () => {
  it('puts the token in the URL fragment so it never reaches a server log, and normalises the base URL', () => {
    const link = staffInvitationLink('https://app.example.test//', TOKEN);
    expect(link).toBe(`https://app.example.test/platform/staff/accept#token=${TOKEN}`);
    expect(new URL(link).search).toBe('');
  });
  it('states the role and expiry, escapes HTML, and never uses the invitee address in the subject', () => {
    const m = buildStaffInvitationEmail({ webBaseUrl: 'https://app.example.test', token: TOKEN, role: '<b>x</b>', expiresAt: invitation.expiresAt });
    expect(m.html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(m.html).toContain('Mon, 21 Dec 2026');
    expect(m.subject).not.toContain('@');
  });
  it('sends once on success', async () => {
    const r = recording(0);
    expect(await deliverStaffInvitationEmail(base, invitation, r.service)).toEqual({ status: 'sent', attempts: 1 });
    expect(r.sent).toHaveLength(1);
    expect(r.sent[0]!.to).toBe(invitation.to);
    expect(r.sent[0]!.html).toContain(`#token=${TOKEN}`);
  });
  it('retries once after a failure and reports the attempt count', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const r = recording(1);
    expect(await deliverStaffInvitationEmail(base, invitation, r.service)).toEqual({ status: 'sent', attempts: 2 });
    expect(r.calls()).toBe(2);
  });
  it('reports failed after two failures, never throws, and never logs the token or the recipient', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const r = recording(5);
    expect(await deliverStaffInvitationEmail(base, invitation, r.service)).toEqual({ status: 'failed', attempts: 2 });
    expect(r.calls()).toBe(2);
    const logged = warn.mock.calls.map((a) => String(a[0])).join('\n');
    expect(logged).not.toContain(TOKEN);
    expect(logged).not.toContain(invitation.to);
  });
  it('skips (no attempt) when the web base URL or the provider configuration is missing', async () => {
    const r = recording(0);
    expect(await deliverStaffInvitationEmail({ ...base, WEB_BASE_URL: '' }, invitation, r.service)).toEqual({ status: 'skipped', attempts: 0 });
    expect(await deliverStaffInvitationEmail({ ...base, ENVIRONMENT: undefined as never }, invitation)).toEqual({ status: 'skipped', attempts: 0 });
    expect(await deliverStaffInvitationEmail(base, invitation)).toEqual({ status: 'skipped', attempts: 0 });
    expect(r.calls()).toBe(0);
  });
});
