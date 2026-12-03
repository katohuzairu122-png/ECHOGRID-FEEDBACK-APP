import type { Repositories } from '../repositories';
import type { Bindings } from '../config/env';
import { AppError } from '../lib/errors';
import { PASSWORD_ITERATIONS } from './password';
import type { Pbkdf2Worker } from './pbkdf2-worker';
import { hashToken } from './token-hash';
import { constantTimeEqualHex } from './crypto-utils';
import type { EmailService } from '../notifications/email.service';
import { renderPasswordResetEmail, renderPasswordChangedEmail, renderEmailVerificationEmail } from './auth-emails';
import {
  generateResetToken,
  resetTokenExpiresAt,
  buildResetLink,
  PASSWORD_RESET_REQUEST_SUPPRESSION_SECONDS,
} from './password-reset';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  REFRESH_TOKEN_TTL_SECONDS,
} from './jwt';

const AUTH_ERROR_STATUS = {
  EMAIL_TAKEN: 409,
  INVALID_CREDENTIALS: 401,
  INVALID_REFRESH_TOKEN: 401,
  REFRESH_TOKEN_ROTATED: 409,
  ACCOUNT_INACTIVE: 401,
  /** Cashier sign-in: the credentials were right but the user may not serve at any business (or the chosen one). */
  CASHIER_ACCESS_DENIED: 403,
  /** A live cashier session whose business, branch, role or account no longer allows counter access. */
  CASHIER_ACCESS_REVOKED: 403,
  CASHIER_SELECTION_INVALID: 400,
  /** CASHIER-AUTH-02C: the session is not on the branch the client expected (another tab or a concurrent switch won). */
  CASHIER_SWITCH_CONFLICT: 409,
  /** CASHIER-AUTH-02C: only a managed cashier identity may switch branches in-session. */
  CASHIER_SWITCH_NOT_AVAILABLE: 403,
  /** 400, not 401: the caller is not failing to authenticate, they are
   * presenting a token that is expired, already used, or unknown. A 401
   * would invite clients to retry with credentials, which is not the fix. */
  INVALID_RESET_TOKEN: 400,
  USER_NOT_FOUND: 404,
} as const;

// A second web request can reach another Worker isolate with the same cookie
// while the first request is rotating it. Distinguish only that brief race
// from a later replay, so the losing response does not erase the winner's
// newly written cookies. Replays outside this window remain ordinary 401s.
const CONCURRENT_REFRESH_GRACE_MS = 10_000;

// A syntactically valid 600k-iteration hash used only when login cannot find
// an account. Verifying against it costs the same PBKDF2 work as checking a
// real stored password, closing the unknown-email timing oracle. The all-zero
// derived value is not a real account credential.
export const DUMMY_PASSWORD_HASH =
  'pbkdf2$600000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

type AuthErrorCode = keyof typeof AUTH_ERROR_STATUS;

/** Extends the shared AppError (Block 7) so auth failures flow through the
 * same global error handler as every other feature module, instead of
 * auth.routes.ts hand-mapping codes to statuses itself. Call sites are
 * unchanged from Block 5: `new AuthError(message, code)`. */
export class AuthError extends AppError {
  constructor(message: string, code: AuthErrorCode) {
    super(message, AUTH_ERROR_STATUS[code], code);
  }
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface SignupInput {
  email: string;
  password: string;
  fullName: string;
  next?: string | undefined;
}

export interface EmailVerificationDeps {
  email: EmailService;
  webBaseUrl: string;
}

export interface LoginInput {
  email: string;
  password: string;
  userAgent?: string | undefined;
  ipAddress?: string | undefined;
}

export interface RequestPasswordResetInput {
  email: string;
  ipAddress?: string | undefined;
}

export interface ResetPasswordInput {
  token: string;
  newPassword: string;
}

export interface ChangePasswordInput {
  userId: string;
  currentPassword: string;
  newPassword: string;
}

/**
 * Collaborators the password-reset flow needs that the original four auth
 * methods did not. Grouped into one optional constructor argument rather
 * than appended as three positional parameters, so existing AuthService
 * construction sites (auth.service.test.ts's fakes, notably) keep compiling
 * unchanged, and so a service built without them fails loudly at the one
 * call that needs them instead of silently no-opping.
 */
export interface PasswordResetDeps {
  email: EmailService;
  /** Public origin of apps/web, e.g. "https://echo-grid.uk" -- used to build
   * the link in the reset email. See password-reset.ts's buildResetLink. */
  webBaseUrl: string;
}

/**
 * Auth business logic: signup, login, refresh, logout. Constructor-injected
 * with the repository set + the two JWT secrets, so it stays framework-
 * agnostic and unit-testable without spinning up a Hono request (Block 9).
 * Route handlers (auth.routes.ts) translate HTTP <-> these methods; they do
 * not contain business rules themselves.
 *
 */
export class AuthService {
  constructor(
    private readonly repos: Pick<Repositories, 'users' | 'refreshTokens' | 'passwordResetTokens' | 'emailVerificationTokens'>,
    private readonly secrets: Pick<Bindings, 'JWT_ACCESS_SECRET' | 'JWT_REFRESH_SECRET'>,
    private readonly hasher: Pbkdf2Worker,
    private readonly passwordReset?: PasswordResetDeps,
    private readonly emailVerification?: EmailVerificationDeps,
  ) {}

  async signup(input: SignupInput): Promise<void> {
    const existing = await this.repos.users.findByEmail(input.email);
    if (existing) {
      throw new AuthError('An account with this email already exists.', 'EMAIL_TAKEN');
    }

    const passwordHash = await this.hasher.hash(input.password, PASSWORD_ITERATIONS);
    const user = await this.repos.users.create({
      email: input.email,
      passwordHash,
      fullName: input.fullName,
      status: 'invited',
    });
    await this.sendVerificationEmail(user.id, user.fullName, input.email, input.next);
  }

  async requestEmailVerification(email: string, next?: string): Promise<void> {
    const user = await this.repos.users.findByEmail(email);
    if (!user || user.status !== 'invited' || user.emailVerifiedAt || user.managedBusinessId !== null || !user.email) return;
    await this.sendVerificationEmail(user.id, user.fullName, user.email, next);
  }

  async verifyEmail(rawToken: string): Promise<void> {
    const stored = await this.repos.emailVerificationTokens.findByTokenHash(await hashToken(rawToken));
    if (!stored || stored.consumedAt || stored.invalidatedAt || stored.expiresAt < new Date()) {
      throw new AuthError('This verification link is invalid or has expired.', 'INVALID_RESET_TOKEN');
    }
    const user = await this.repos.users.findById(stored.userId);
    if (!user || user.status !== 'invited' || !user.email || user.managedBusinessId !== null) {
      throw new AuthError('This verification link is invalid or has expired.', 'INVALID_RESET_TOKEN');
    }
    if (!(await this.repos.emailVerificationTokens.consume(stored.id))) {
      throw new AuthError('This verification link is invalid or has expired.', 'INVALID_RESET_TOKEN');
    }
    await this.repos.users.update(user.id, { emailVerifiedAt: new Date(), status: 'active' }, user.id);
  }

  private async sendVerificationEmail(userId: string, fullName: string, email: string, next?: string): Promise<void> {
    const deps = this.emailVerification;
    if (!deps) throw new Error('AuthService was constructed without email-verification dependencies.');
    const rawToken = generateResetToken();
    const issued = await this.repos.emailVerificationTokens.issueUnlessRecent({
      userId,
      tokenHash: await hashToken(rawToken),
      expiresAt: new Date(Date.now() + 60 * 60_000),
    }, 120);
    if (!issued) return;
    const query = new URLSearchParams({ token: rawToken });
    if (next) query.set('next', next);
    const link = `${deps.webBaseUrl.replace(/\/+$/, '')}/verify-email?${query.toString()}`;
    const { subject, html } = renderEmailVerificationEmail(fullName, link);
    try {
      await deps.email.send({ to: email, subject, html });
    } catch (error) {
      await this.repos.emailVerificationTokens.invalidateById(issued.id).catch(() => undefined);
      throw error;
    }
  }

  async login(input: LoginInput): Promise<AuthTokens> {
    const user = await this.repos.users.findByEmail(input.email);
    // Same error for "no such user" and "wrong password" -- distinguishing
    // them would let an attacker enumerate valid emails. Always pay the full
    // verification cost too; an early return would reveal the same fact by
    // response latency.
    const passwordValid = await this.hasher.verify(
      input.password,
      user?.passwordHash ?? DUMMY_PASSWORD_HASH,
    );
    if (!user || !passwordValid) {
      throw new AuthError('Invalid email or password.', 'INVALID_CREDENTIALS');
    }
    // Unlike the above, an inactive account gets its own message: for a
    // dashboard product the support-cost of a confusing generic error
    // outweighs the small information-disclosure risk of confirming the
    // credentials were correct.
    if (user.status !== 'active') {
      throw new AuthError('This account is not active.', 'ACCOUNT_INACTIVE');
    }

    await this.repos.users.touchLastLogin(user.id);
    return this.issueTokens(user.id, input.userAgent, input.ipAddress);
  }

  /**
   * CX-27: verifies an email and password WITHOUT issuing any token or touching last-login. Used only to prove control of this
   * account when linking it to a customer identity. Same generic answer and the same hashing cost for an unknown email and a
   * wrong password. Only an ordinary, active, email-identified business user qualifies: managed cashier identities (no email)
   * and platform administrators are never linkable, so a link can never widen cashier or platform access.
   */
  async verifyCredentials(email: string, password: string): Promise<{ userId: string } | null> {
    const user = await this.repos.users.findByEmail(email);
    const valid = await this.hasher.verify(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
    if (!user || !valid) return null;
    if (user.status !== 'active' || user.managedBusinessId !== null || user.platformRole !== null) return null;
    return { userId: user.id };
  }

  /** CX-27: re-checks the SIGNED-IN user's own current password (reauthentication for a sensitive action). No token is issued. */
  async verifyOwnPassword(userId: string, password: string): Promise<boolean> {
    const user = await this.repos.users.findById(userId);
    const valid = await this.hasher.verify(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
    return Boolean(user) && valid && user!.status === 'active';
  }

  /**
   * Verifies + rotates a refresh token: the old DB row is marked revoked
   * (chained via replacedByTokenId) and a new pair is issued. Rejects if the
   * token is unknown, expired, or already revoked -- the last case is what
   * catches a stolen-and-replayed refresh token.
   */
  async refresh(rawRefreshToken: string): Promise<AuthTokens> {
    const payload = await this.verifyRefreshTokenOrThrow(rawRefreshToken);
    const stored = await this.repos.refreshTokens.findById(payload.jti);

    if (!stored || stored.expiresAt < new Date()) {
      throw new AuthError('Refresh token is invalid or expired.', 'INVALID_REFRESH_TOKEN');
    }
    const incomingHash = await hashToken(rawRefreshToken);
    if (!constantTimeEqualHex(incomingHash, stored.tokenHash)) {
      throw new AuthError('Refresh token is invalid or expired.', 'INVALID_REFRESH_TOKEN');
    }
    // CASHIER-PWA-01 C3: this endpoint serves ordinary web sessions only. A cashier refresh token is refused here
    // BEFORE the reuse rule below, so presenting one can neither mint an ordinary token nor revoke anyone's sessions.
    if (stored.client !== 'web') {
      throw new AuthError('Refresh token is invalid or expired.', 'INVALID_REFRESH_TOKEN');
    }
    if (stored.revokedAt) {
      const wasJustRotated =
        stored.replacedByTokenId != null &&
        Date.now() - stored.revokedAt.getTime() <= CONCURRENT_REFRESH_GRACE_MS;
      if (wasJustRotated) {
        throw new AuthError(
          'Refresh token was already rotated by a concurrent request.',
          'REFRESH_TOKEN_ROTATED',
        );
      }
      // A replay outside the brief browser-race window is evidence that a
      // refresh credential escaped the legitimate client. Kill every live
      // session for the account so the attacker's replacement token cannot
      // remain usable. This intentionally favors containment over keeping
      // other devices signed in; the user can authenticate again with the
      // password while a stolen token cannot silently preserve access.
      await this.repos.refreshTokens.revokeAllForUser(stored.userId);
      throw new AuthError('Refresh token is invalid or expired.', 'INVALID_REFRESH_TOKEN');
    }

    // Re-check account status on every rotation (mirrors requirePlatformRole's
    // fresh per-request status check) -- without this, deactivating a user
    // only blocks new logins; a session already in hand keeps renewing itself
    // for the full 30-day refresh-token lifetime instead of stopping at the
    // next access-token expiry (<=15 min).
    const user = await this.repos.users.findById(stored.userId);
    if (!user || user.status !== 'active') {
      throw new AuthError('This account is not active.', 'ACCOUNT_INACTIVE');
    }

    // DEV-11-R1: a rotation stays inside the SAME session (its id is copied from the row being rotated, never from the request); a legacy row that predates the binding is given one here, now that
    // possession of its valid refresh token has been proven.
    const next = await this.issueTokens(
      stored.userId,
      stored.userAgent ?? undefined,
      stored.ipAddress ?? undefined,
      stored.sessionId ?? crypto.randomUUID(),
    );
    const rotated = await this.repos.refreshTokens.rotate(stored.id, next.refreshTokenId);
    if (rotated === false) {
      // Another request consumed this refresh token first. The replacement
      // created above must not remain as a second live session.
      await this.repos.refreshTokens.revoke(next.refreshTokenId);
      throw new AuthError(
        'Refresh token was already rotated by a concurrent request.',
        'REFRESH_TOKEN_ROTATED',
      );
    }
    return next;
  }

  /**
   * Step 1 of recovery: issue a reset token and email it.
   *
   * Returns void and NEVER signals whether the email matched an account.
   * `/auth/password-reset/request` is unauthenticated and public, so a
   * distinguishable response (or even a reliably different latency) turns it
   * into an account-enumeration oracle -- the exact leak `login()` above
   * already guards against by returning one error for both "no such user"
   * and "wrong password". The route layer therefore always answers 202.
   *
   * Deactivated accounts are treated the same as missing ones: silently no
   * email. Letting a suspended user restore access via the recovery flow
   * would route around the deactivation entirely.
   *
   * A request made after the 120-second suppression window invalidates every
   * older outstanding token as it issues the new one, so two live account-
   * takeover credentials never sit in an inbox. A request INSIDE the window is
   * suppressed instead (H3-5): same 202, no email, the earlier link stays valid.
   */
  async requestPasswordReset(input: RequestPasswordResetInput): Promise<void> {
    const deps = this.requirePasswordResetDeps();
    const user = await this.repos.users.findByEmail(input.email);

    // Silent no-op, deliberately -- see the enumeration note above. This is
    // the one place in this service where "not found" is not an error.
    // CASHIER-AUTH-02A (D-5): a managed cashier identity has no email and no recovery path; the lookup is by email so it
    // cannot match one, and this guard keeps that true even if the lookup ever changes.
    if (!user || user.status !== 'active' || user.email === null || user.managedBusinessId !== null) return;

    const rawToken = generateResetToken();
    // H3-5: atomic "issue unless one was issued in the last 120 s". Suppressed = same silent return as an unknown account:
    // the caller's 202 is identical, the earlier link stays valid, no second email is sent.
    const issued = await this.repos.passwordResetTokens.issueUnlessRecent(
      {
        userId: user.id,
        // SHA-256, not PBKDF2 -- the token is 256 bits of entropy, so there is
        // no offline dictionary attack to slow down. Same reasoning as
        // refresh-token storage; see token-hash.ts.
        tokenHash: await hashToken(rawToken),
        expiresAt: resetTokenExpiresAt(),
        requestedIp: input.ipAddress ?? null,
      },
      PASSWORD_RESET_REQUEST_SUPPRESSION_SECONDS,
    );
    if (!issued) return;

    const { subject, html } = renderPasswordResetEmail(
      user.fullName,
      buildResetLink(deps.webBaseUrl, rawToken),
    );
    // Awaited, not fire-and-forget: a delivery failure must surface as a 5xx
    // so the user retries, rather than a cheerful 202 followed by an email
    // that never arrives and a support ticket nobody can diagnose. On failure the
    // new token is cancelled (H3-5): otherwise the 120-second suppression would swallow the retry for a link nobody received.
    try {
      await deps.email.send({ to: user.email, subject, html });
    } catch (err) {
      await this.repos.passwordResetTokens.invalidateById(issued.id).catch(() => undefined);
      throw err;
    }
  }

  /**
   * Step 2 of recovery: redeem a token and set a new password.
   *
   * Every failure mode returns the same INVALID_RESET_TOKEN error on
   * purpose. Distinguishing "expired" from "already used" from "never
   * existed" would tell an attacker holding a stolen link whether it is
   * worth pursuing, and the user's next action is identical in all three
   * cases: request a new link.
   */
  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const deps = this.requirePasswordResetDeps();
    const tokenHash = await hashToken(input.token);
    const stored = await this.repos.passwordResetTokens.findByTokenHash(tokenHash);

    if (!stored || stored.consumedAt || stored.invalidatedAt || stored.expiresAt < new Date()) {
      throw new AuthError('This reset link is invalid or has expired.', 'INVALID_RESET_TOKEN');
    }

    // Re-check the account at redemption time, not just at request time: an
    // account deactivated during the token's 60-minute life must not be
    // recoverable with a link issued while it was still active.
    const user = await this.repos.users.findById(stored.userId);
    if (!user || user.status !== 'active') {
      throw new AuthError('This account is not active.', 'ACCOUNT_INACTIVE');
    }
    // CASHIER-AUTH-02A: managed cashier identities have no recovery; same answer as any invalid link.
    if (user.managedBusinessId !== null) {
      throw new AuthError('This reset link is invalid or has expired.', 'INVALID_RESET_TOKEN');
    }

    // Consume BEFORE writing the new password, and honour the guarded
    // update's result. Two concurrent redemptions of one link both pass the
    // reads above; only the one that wins this atomic
    // `WHERE consumed_at IS NULL` proceeds. Doing this after the password
    // write would let both set a password, and the loser's value would win
    // by arriving second.
    if (!(await this.repos.passwordResetTokens.consume(stored.id))) {
      throw new AuthError('This reset link is invalid or has expired.', 'INVALID_RESET_TOKEN');
    }

    await this.applyNewPassword(user.id, input.newPassword);
    await this.afterPasswordChanged(user.id, user.fullName, user.email, deps.email);
  }

  /**
   * Authenticated password change. Requires the current password even though
   * the caller already holds a valid access token: a token in an unlocked,
   * unattended browser should not be enough to lock the real owner out of
   * their own account.
   */
  async changePassword(input: ChangePasswordInput): Promise<void> {
    const deps = this.requirePasswordResetDeps();
    const user = await this.repos.users.findById(input.userId);
    if (!user) {
      throw new AuthError('User not found.', 'USER_NOT_FOUND');
    }
    // CASHIER-AUTH-02A (D-5): a managed cashier cannot change its own credential; only an administrator can.
    if (user.managedBusinessId !== null) {
      throw new AuthError('This account cannot change its own password.', 'INVALID_CREDENTIALS');
    }
    const verifiedPasswordHash = user.passwordHash;
    if (!(await this.hasher.verify(input.currentPassword, verifiedPasswordHash))) {
      // Same code as a failed login -- from the caller's perspective this is
      // exactly that: a password check that did not pass.
      throw new AuthError('Current password is incorrect.', 'INVALID_CREDENTIALS');
    }
    if (user.status !== 'active') {
      throw new AuthError('This account is not active.', 'ACCOUNT_INACTIVE');
    }

    const passwordHash = await this.hasher.hash(input.newPassword, PASSWORD_ITERATIONS);
    const changed = await this.repos.users.updatePasswordIfCurrentHash(
      user.id,
      verifiedPasswordHash,
      passwordHash,
      user.id,
    );
    if (!changed) {
      // Another request replaced the verified credential first. The supplied
      // current password is no longer current, so it must not authorize a
      // second replacement.
      throw new AuthError('Current password is incorrect.', 'INVALID_CREDENTIALS');
    }
    await this.afterPasswordChanged(user.id, user.fullName, user.email, deps.email);
  }

  private async applyNewPassword(userId: string, newPassword: string): Promise<void> {
    const passwordHash = await this.hasher.hash(newPassword, PASSWORD_ITERATIONS);
    // updatedBy is the user themselves in both flows -- a reset is
    // self-service, not an administrative action on someone else's account.
    await this.repos.users.update(userId, { passwordHash }, userId);
  }

  /**
   * Shared aftermath of any successful password change, via either route.
   *
   * Revoking every session is the point: without it, an attacker who already
   * has a refresh token keeps renewing access for up to 30 days after the
   * victim "fixed" their account, and the reset accomplishes nothing. That
   * makes revokeAllForUser() the one security-critical step here -- it runs
   * FIRST, deliberately, not because it's more "important" in a general
   * sense but because the invariant this function exists to uphold
   * ("once the password itself has changed, no existing session survives")
   * must hold even if something else below it fails. Cancelling outstanding
   * password-reset links is real cleanup, worth doing and worth failing
   * loudly if it can't be done, but a failure there must never be able to
   * take revocation down with it -- which is exactly what happened when
   * this ran in the other order (see the Block 1 production investigation).
   * This is a reorder, not a try/catch: a genuine failure in either step
   * still propagates to the caller same as before, it just can no longer
   * prevent the other one from having already happened.
   *
   * The confirmation email is best-effort -- a Resend outage must not undo a
   * password the user has already successfully changed, which is why this
   * swallows a send failure while the reset email in
   * requestPasswordReset() deliberately does not. Different failure
   * semantics for different stakes: there, no email means no recovery; here,
   * the recovery already succeeded.
   */
  private async afterPasswordChanged(
    userId: string,
    fullName: string,
    email: string | null,
    emailService: EmailService,
  ): Promise<void> {
    await this.repos.refreshTokens.revokeAllForUser(userId);
    await this.repos.passwordResetTokens.invalidateAllForUser(userId);
    if (email === null) return; // managed identity: nothing to notify

    const { subject, html } = renderPasswordChangedEmail(fullName);
    try {
      await emailService.send({ to: email, subject, html });
    } catch {
      // Intentionally swallowed -- see above. Not logged with the address,
      // matching ResendEmailService's own caution about echoing recipients.
      console.error('Password-changed confirmation email failed to send.');
    }
  }

  /** Fails loudly when the reset collaborators were not supplied, rather
   * than letting a misconfigured service silently skip sending mail. */
  private requirePasswordResetDeps(): PasswordResetDeps {
    if (!this.passwordReset) {
      throw new Error('AuthService was constructed without password-reset dependencies.');
    }
    return this.passwordReset;
  }

  /** Idempotent: an already-invalid token is treated as "already logged out"
   * rather than an error. */
  async logout(rawRefreshToken: string): Promise<void> {
    const payload = await this.verifyRefreshTokenOrThrow(rawRefreshToken).catch(() => null);
    if (!payload) return;
    const stored = await this.repos.refreshTokens.findById(payload.jti);
    // A cashier token sent to the web logout ends nothing: cashier sessions are closed by the cashier logout.
    if (stored && stored.client !== 'web') return;
    await this.repos.refreshTokens.revoke(payload.jti);
    // logout ends the whole session, so its access tokens stop authorizing privileged functions immediately
    if (stored?.sessionId) await this.repos.refreshTokens.revokeSession(stored.userId, stored.sessionId);
  }

  private async verifyRefreshTokenOrThrow(rawRefreshToken: string) {
    try {
      return await verifyRefreshToken(rawRefreshToken, this.secrets.JWT_REFRESH_SECRET);
    } catch {
      throw new AuthError('Refresh token is invalid or expired.', 'INVALID_REFRESH_TOKEN');
    }
  }

  private async issueTokens(
    userId: string,
    userAgent?: string,
    ipAddress?: string,
    sessionId: string = crypto.randomUUID(), // a new login or signup is a NEW session; the id is created here, at the trusted authentication boundary
  ): Promise<AuthTokens & { refreshTokenId: string }> {
    const accessToken = await signAccessToken(userId, this.secrets.JWT_ACCESS_SECRET, sessionId);

    // Pre-generate the row id so it can be embedded as the refresh token's
    // jti claim before the row exists, avoiding a create-then-update dance.
    const tokenId = crypto.randomUUID();
    const { token: refreshToken, expiresAt } = await signRefreshToken(
      userId,
      tokenId,
      this.secrets.JWT_REFRESH_SECRET,
    );

    await this.repos.refreshTokens.create({
      id: tokenId,
      userId,
      tokenHash: await hashToken(refreshToken),
      sessionId,
      expiresAt,
      userAgent,
      ipAddress,
    });

    return { accessToken, refreshToken, refreshTokenId: tokenId };
  }
}

// Re-exported so callers don't need a second import just for the TTL.
export { REFRESH_TOKEN_TTL_SECONDS };

