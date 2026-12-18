import type { Bindings } from '../config/env';
import { EmailProviderHttpError, createAccountSecurityEmailService, type EmailService } from '../notifications/email.service';

/**
 * CL-03 MASTER-COMMUNICATION: delivery of a platform staff invitation by email (PCC-OD04-D issued the token but sent nothing).
 *
 * The link carries the single-use token in the URL FRAGMENT, which a browser never sends to any server, so it cannot appear in access logs, proxies or Referer
 * headers. The accepting page (administrative interface, owned separately) reads `#token=...` and posts it to POST /platform/staff/invitations/accept; acceptance
 * still requires an authenticated, active account whose VERIFIED email equals the invited email, so a forwarded link alone grants nothing.
 *
 * Delivery never affects the invitation: it is attempted after the invitation is committed, retried once, and any failure is reported as `failed` (with the
 * raw token still returned once to the owner, exactly as before, so the owner can deliver it by hand or revoke and re-issue). The token, the recipient and the
 * provider response body are never logged.
 */
export type StaffInvitationDelivery = { status: 'sent' | 'failed' | 'skipped'; attempts: number };

const ROLE_LABEL: Record<string, string> = { support: 'Support', billing: 'Billing' };
const escapeHtml = (v: string): string => v.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string);

export function staffInvitationLink(webBaseUrl: string, token: string): string {
  return `${webBaseUrl.replace(/\/+$/, '')}/platform/staff/accept#token=${token}`;
}

export function buildStaffInvitationEmail(input: { webBaseUrl: string; token: string; role: string; expiresAt: string }): { subject: string; html: string } {
  const link = escapeHtml(staffInvitationLink(input.webBaseUrl, input.token));
  const role = escapeHtml(ROLE_LABEL[input.role] ?? input.role);
  const expires = escapeHtml(new Date(input.expiresAt).toUTCString());
  return {
    subject: 'You have been invited to the Tentaship platform team',
    html: `<p>You have been invited to join the Tentaship platform team (${role} access).</p>`
      + `<p><a href="${link}">Accept the invitation</a></p>`
      + `<p>Sign in with this email address, which must be verified, to accept. This link works once and expires on ${expires}. If you did not expect it, ignore this email.</p>`,
  };
}

export async function deliverStaffInvitationEmail(
  env: Pick<Bindings, 'ENVIRONMENT' | 'WEB_BASE_URL' | 'RESEND_API_KEY' | 'RESEND_FROM_ADDRESS'>,
  invitation: { to: string; role: string; token: string; expiresAt: string },
  mailer?: EmailService,
): Promise<StaffInvitationDelivery> {
  if (!env.WEB_BASE_URL) return { status: 'skipped', attempts: 0 };
  const service = mailer ?? (env.ENVIRONMENT && (env.ENVIRONMENT === 'development' || (env.RESEND_API_KEY && env.RESEND_FROM_ADDRESS))
    ? createAccountSecurityEmailService(env.ENVIRONMENT, { apiKey: env.RESEND_API_KEY, fromAddress: env.RESEND_FROM_ADDRESS })
    : null);
  if (!service) return { status: 'skipped', attempts: 0 };
  const message = { to: invitation.to, ...buildStaffInvitationEmail({ webBaseUrl: env.WEB_BASE_URL, token: invitation.token, role: invitation.role, expiresAt: invitation.expiresAt }) };
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      await service.send(message);
      return { status: 'sent', attempts: attempt };
    } catch (error) {
      console.warn(JSON.stringify({ event: 'staff_invitation.email_failed', attempt, providerStatus: error instanceof EmailProviderHttpError ? error.status : null }));
    }
  }
  return { status: 'failed', attempts: 2 };
}
