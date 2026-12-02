import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AuthService, AuthError } from './auth.service';
import { createDirectPbkdf2Worker } from './pbkdf2-worker';
import type { User, NewUser } from '../repositories/user.repository';
import type { RefreshToken, NewRefreshToken } from '../repositories/refresh-token.repository';
import type {
  PasswordResetToken,
  NewPasswordResetToken,
} from '../repositories/password-reset-token.repository';
import type { EmailMessage } from '../notifications/email.service';

/**
 * Minimal in-memory fakes -- just enough of the repository interface for
 * AuthService to run against, nothing more. This is what constructor
 * injection (Block 4) buys: these tests never touch a real database or a
 * running Worker.
 */
function createFakeRepos() {
  const users = new Map<string, User>();
  const refreshTokens = new Map<string, RefreshToken>();
  const passwordResetTokens = new Map<string, PasswordResetToken>();
  const emailVerificationTokens = new Map<string, { id: string; userId: string; tokenHash: string; expiresAt: Date; consumedAt: Date | null; invalidatedAt: Date | null; createdAt: Date }>();

  return {
    users: {
      async findByEmail(email: string) {
        return [...users.values()].find((u) => u.email === email);
      },
      async findById(id: string) {
        return users.get(id);
      },
      async create(input: NewUser): Promise<User> {
        const user: User = {
          id: (input.id as string) ?? crypto.randomUUID(),
          email: input.email ?? null,
          emailVerifiedAt: null,
          passwordHash: input.passwordHash,
          fullName: input.fullName,
          phone: input.phone ?? null,
          platformRole: input.platformRole ?? null,
          status: input.status ?? 'invited',
          lastLoginAt: null,
          createdAt: new Date(),
          createdBy: input.createdBy ?? null,
          updatedAt: new Date(),
          updatedBy: input.updatedBy ?? null,
          isDeleted: false,
          deletedAt: null,
          deletedBy: null,
          managedBusinessId: null,
          loginUsername: null,
          managedByUserId: null,
          credentialChangedAt: null,
          failedLoginCount: 0,
          failedLoginWindowStartedAt: null,
          lockedUntil: null,
        };
        users.set(user.id, user);
        return user;
      },
      async touchLastLogin(id: string) {
        const user = users.get(id);
        if (user) user.lastLoginAt = new Date();
      },
      async update(id: string, patch: Partial<User>, _updatedBy: string) {
        const user = users.get(id);
        if (!user) return undefined;
        Object.assign(user, patch);
        return user;
      },
      async updatePasswordIfCurrentHash(
        id: string,
        currentPasswordHash: string,
        newPasswordHash: string,
        _updatedBy: string,
      ) {
        const user = users.get(id);
        if (!user || user.isDeleted || user.passwordHash !== currentPasswordHash) return false;
        user.passwordHash = newPasswordHash;
        user.updatedAt = new Date();
        return true;
      },
    },
    refreshTokens: {
      async create(input: NewRefreshToken): Promise<RefreshToken> {
        const row: RefreshToken = {
          id: (input.id as string) ?? crypto.randomUUID(),
          userId: input.userId,
          tokenHash: input.tokenHash,
          sessionId: input.sessionId ?? null,
          issuedAt: new Date(),
          expiresAt: input.expiresAt,
          revokedAt: null,
          replacedByTokenId: null,
          userAgent: input.userAgent ?? null,
          ipAddress: input.ipAddress ?? null,
          client: input.client ?? 'web',
          businessId: input.businessId ?? null,
          branchId: input.branchId ?? null,
          deviceLabel: input.deviceLabel ?? null,
        };
        refreshTokens.set(row.id, row);
        return row;
      },
      async findById(id: string) {
        return refreshTokens.get(id);
      },
      async rotate(id: string, replacedByTokenId: string) {
        const row = refreshTokens.get(id);
        if (row == null || row.revokedAt != null) return false;
        row.revokedAt = new Date();
        row.replacedByTokenId = replacedByTokenId;
        return true;
      },
      async revoke(id: string) {
        const row = refreshTokens.get(id);
        if (row) row.revokedAt = new Date();
      },
      async isSessionLive(userId: string, sessionId: string, nowMs: number) {
        return [...refreshTokens.values()].some((r) => r.userId === userId && r.sessionId === sessionId && !r.revokedAt && r.expiresAt.getTime() > nowMs);
      },
      async revokeSession(userId: string, sessionId: string) {
        const rows = [...refreshTokens.values()].filter((r) => r.userId === userId && r.sessionId === sessionId && !r.revokedAt);
        for (const row of rows) row.revokedAt = new Date();
        return rows.length;
      },
      async listActiveForUser(userId: string) {
        return [...refreshTokens.values()].filter((r) => r.userId === userId && !r.revokedAt);
      },
      async revokeAllForUser(userId: string) {
        const active = [...refreshTokens.values()].filter(
          (r) => r.userId === userId && !r.revokedAt,
        );
        for (const row of active) row.revokedAt = new Date();
        return active.length;
      },
    },
    passwordResetTokens: {
      async create(input: NewPasswordResetToken): Promise<PasswordResetToken> {
        const row: PasswordResetToken = {
          id: (input.id as string) ?? crypto.randomUUID(),
          userId: input.userId,
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
          consumedAt: input.consumedAt ?? null,
          invalidatedAt: input.invalidatedAt ?? null,
          requestedIp: input.requestedIp ?? null,
          createdAt: new Date(),
        };
        passwordResetTokens.set(row.id, row);
        return row;
      },
      async findByTokenHash(tokenHash: string) {
        return [...passwordResetTokens.values()].find((t) => t.tokenHash === tokenHash);
      },
      // Mirrors every lifecycle guard in the repository's atomic update.
      async consume(id: string) {
        const row = passwordResetTokens.get(id);
        if (!row || row.consumedAt || row.invalidatedAt || row.expiresAt <= new Date()) {
          return false;
        }
        row.consumedAt = new Date();
        return true;
      },
      // Mirrors the repository's issueUnlessRecent: suppress when an outstanding token was created inside the window,
      // otherwise cancel older outstanding tokens and insert (the real one is atomic under a per-user advisory lock).
      async issueUnlessRecent(input: NewPasswordResetToken, windowSeconds: number) {
        const now = Date.now();
        for (const r of passwordResetTokens.values()) {
          if (r.userId === input.userId && !r.consumedAt && !r.invalidatedAt && r.expiresAt.getTime() > now && now - r.createdAt.getTime() < windowSeconds * 1000) return null;
        }
        for (const r of passwordResetTokens.values()) {
          if (r.userId === input.userId && !r.consumedAt && !r.invalidatedAt) r.invalidatedAt = new Date();
        }
        const row: PasswordResetToken = {
          id: (input.id as string) ?? crypto.randomUUID(),
          userId: input.userId,
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
          consumedAt: null,
          invalidatedAt: null,
          requestedIp: input.requestedIp ?? null,
          createdAt: new Date(),
        };
        passwordResetTokens.set(row.id, row);
        return row;
      },
      async invalidateById(id: string) {
        const r = passwordResetTokens.get(id);
        if (r && !r.consumedAt && !r.invalidatedAt) r.invalidatedAt = new Date();
      },
      async invalidateAllForUser(userId: string) {
        for (const row of passwordResetTokens.values()) {
          if (row.userId === userId && !row.consumedAt && !row.invalidatedAt) {
            row.invalidatedAt = new Date();
          }
        }
      },
    },
    emailVerificationTokens: {
      async findByTokenHash(tokenHash: string) { return [...emailVerificationTokens.values()].find((token) => token.tokenHash === tokenHash); },
      async issueUnlessRecent(input: { userId: string; tokenHash: string; expiresAt: Date }, windowSeconds: number) {
        const now = Date.now();
        const outstanding = [...emailVerificationTokens.values()].filter((row) => row.userId === input.userId && !row.consumedAt && !row.invalidatedAt);
        if (outstanding.some((row) => row.expiresAt.getTime() > now && now - row.createdAt.getTime() < windowSeconds * 1000)) return null;
        outstanding.forEach((row) => { row.invalidatedAt = new Date(); });
        const row = { ...input, id: crypto.randomUUID(), consumedAt: null, invalidatedAt: null, createdAt: new Date() };
        emailVerificationTokens.set(row.id, row);
        return row;
      },
      async consume(id: string) {
        const row = emailVerificationTokens.get(id);
        if (!row || row.consumedAt || row.invalidatedAt || row.expiresAt <= new Date()) return false;
        row.consumedAt = new Date();
        return true;
      },
      async invalidateById(id: string) { const row = emailVerificationTokens.get(id); if (row && !row.consumedAt && !row.invalidatedAt) row.invalidatedAt = new Date(); },
    },
    // Exposed so tests can assert on issued tokens without reaching through
    // the repository fakes' public surface.
    _rawRefreshTokens: refreshTokens,
    _rawResetTokens: passwordResetTokens,
  };
}

/** Captures sends instead of delivering, so tests can read the reset link
 * out of the email exactly the way a real user would. */
function createFakeEmailService() {
  const sent: EmailMessage[] = [];
  return {
    sent,
    service: {
      async send(message: EmailMessage) {
        sent.push(message);
      },
    },
  };
}

const WEB_BASE_URL = 'https://app.test';

const SECRETS = { JWT_ACCESS_SECRET: 'access-secret', JWT_REFRESH_SECRET: 'refresh-secret' };

describe('AuthService', () => {
  let repos: ReturnType<typeof createFakeRepos>;
  let service: AuthService;
  let email: ReturnType<typeof createFakeEmailService>;

  beforeEach(() => {
    repos = createFakeRepos();
    email = createFakeEmailService();
    // The fakes implement only the subset AuthService uses; the concrete
    // repositories also carry a `protected db` no object literal can match,
    // so inject through the constructor's declared param type.
    service = new AuthService(
      repos as unknown as ConstructorParameters<typeof AuthService>[0],
      SECRETS,
      createDirectPbkdf2Worker(),
      { email: email.service, webBaseUrl: WEB_BASE_URL },
      { email: email.service, webBaseUrl: WEB_BASE_URL },
    );
  });

  async function signupActive(input: { email: string; password: string; fullName: string }) {
    await service.signup(input);
    const message = email.sent.at(-1);
    const token = message?.html.match(/verify-email\?token=([a-f0-9]+)/)?.[1];
    if (!token) throw new Error('Signup verification email did not contain a token.');
    await service.verifyEmail(token);
    return service.login({ email: input.email, password: input.password });
  }

  it('signup creates a pending user and sends a one-use verification link', async () => {
    await service.signup({ email: 'new@example.com', password: 'a-strong-password', fullName: 'New User' });
    const stored = await repos.users.findByEmail('new@example.com');
    expect(stored?.status).toBe('invited');
    expect(stored?.emailVerifiedAt).toBeNull();
    expect(stored?.passwordHash).not.toBe('a-strong-password');
    expect(email.sent.at(-1)?.subject).toContain('Verify');
    const token = email.sent.at(-1)?.html.match(/verify-email\?token=([a-f0-9]+)/)?.[1];
    expect(token).toBeTruthy();
    await service.verifyEmail(token!);
    expect((await repos.users.findByEmail('new@example.com'))?.status).toBe('active');
    await expect(service.verifyEmail(token!)).rejects.toMatchObject({ code: 'INVALID_RESET_TOKEN' });
  });

  it('signup rejects a duplicate email', async () => {
    await signupActive({ email: 'dup@example.com', password: 'password-one', fullName: 'A' });
    await expect(
      signupActive({ email: 'dup@example.com', password: 'password-two', fullName: 'B' }),
    ).rejects.toMatchObject({ code: 'EMAIL_TAKEN' });
  });

  it('login succeeds with the right password and fails with the wrong one', async () => {
    await signupActive({
      email: 'user@example.com',
      password: 'correct-password',
      fullName: 'U',
    });

    await expect(
      service.login({ email: 'user@example.com', password: 'correct-password' }),
    ).resolves.toMatchObject({ accessToken: expect.any(String) });

    await expect(
      service.login({ email: 'user@example.com', password: 'wrong-password' }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('login gives the same error for a missing account and a wrong password (no user enumeration)', async () => {
    await signupActive({ email: 'real@example.com', password: 'real-password', fullName: 'R' });

    const missingAccount = (await service
      .login({ email: 'nobody@example.com', password: 'anything' })
      .catch((err) => err)) as AuthError;
    const wrongPassword = (await service
      .login({ email: 'real@example.com', password: 'wrong' })
      .catch((err) => err)) as AuthError;

    expect(missingAccount.message).toBe(wrongPassword.message);
    expect(missingAccount.code).toBe(wrongPassword.code);
  });

  it('performs password verification for both missing and existing accounts', async () => {
    await repos.users.create({
      email: 'timing@example.com',
      passwordHash: 'stored-password-hash',
      fullName: 'Timing User',
      status: 'active',
    });
    const verify = vi.fn(async (_password: string, _storedHash: string) => false);
    const timingService = new AuthService(
      repos as unknown as ConstructorParameters<typeof AuthService>[0],
      SECRETS,
      { hash: vi.fn(async (_password: string) => 'unused'), verify },
    );

    await expect(
      timingService.login({ email: 'missing@example.com', password: 'wrong-password' }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    await expect(
      timingService.login({ email: 'timing@example.com', password: 'wrong-password' }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });

    expect(verify).toHaveBeenCalledTimes(2);
    expect(verify.mock.calls[0]?.[1]).toMatch(/^pbkdf2\$600000\$/);
    expect(verify.mock.calls[1]?.[1]).toBe('stored-password-hash');
  });

  it('refresh rotates the token: the old one stops working, the new one works', async () => {
    const first = await signupActive({
      email: 'rotate@example.com',
      password: 'password-123',
      fullName: 'R',
    });

    const second = await service.refresh(first.refreshToken);
    expect(second.refreshToken).not.toBe(first.refreshToken);

    // The old, now-rotated token must be rejected -- this is what catches a
    // stolen-and-replayed refresh token.
    await expect(service.refresh(first.refreshToken)).rejects.toMatchObject({
      code: 'REFRESH_TOKEN_ROTATED',
    });

    await expect(service.refresh(second.refreshToken)).resolves.toMatchObject({
      accessToken: expect.any(String),
    });
  });

  it('allows only one concurrent rotation of the same refresh token', async () => {
    const first = await signupActive({
      email: 'concurrent-refresh@example.com',
      password: 'password-123',
      fullName: 'C',
    });

    const results = await Promise.allSettled([
      service.refresh(first.refreshToken),
      service.refresh(first.refreshToken),
    ]);

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    if (rejected[0]?.status === 'rejected') {
      expect(rejected[0].reason).toMatchObject({
        code: 'REFRESH_TOKEN_ROTATED',
      });
    }

    if (fulfilled[0]?.status === 'fulfilled') {
      await expect(service.refresh(fulfilled[0].value.refreshToken)).resolves.toMatchObject({
        accessToken: expect.any(String),
      });
    }
  });

  it('revokes every live session when a rotated token is replayed after the concurrency grace window', async () => {
    const first = await signupActive({
      email: 'stale-replay@example.com',
      password: 'password-123',
      fullName: 'S',
    });
    await service.refresh(first.refreshToken);

    const rotated = [...repos._rawRefreshTokens.values()].find(
      (row) => row.replacedByTokenId != null,
    );
    expect(rotated).toBeDefined();
    rotated!.revokedAt = new Date(Date.now() - 11_000);

    await expect(service.refresh(first.refreshToken)).rejects.toMatchObject({
      code: 'INVALID_REFRESH_TOKEN',
    });

    const active = await repos.refreshTokens.listActiveForUser(rotated!.userId);
    expect(active).toHaveLength(0);
  });

  it('refresh rejects a valid token once the account is deactivated -- a suspended user cannot keep renewing an existing session', async () => {
    const tokens = await signupActive({
      email: 'deactivated@example.com',
      password: 'password-123',
      fullName: 'D',
    });
    const user = await repos.users.findByEmail('deactivated@example.com');
    await repos.users.update(user!.id, { status: 'suspended' }, user!.id);

    await expect(service.refresh(tokens.refreshToken)).rejects.toMatchObject({
      code: 'ACCOUNT_INACTIVE',
    });
  });

  it('logout revokes the refresh token so it can no longer be used', async () => {
    const tokens = await signupActive({
      email: 'logout@example.com',
      password: 'password-123',
      fullName: 'L',
    });

    await service.logout(tokens.refreshToken);

    await expect(service.refresh(tokens.refreshToken)).rejects.toMatchObject({
      code: 'INVALID_REFRESH_TOKEN',
    });
  });

  it('logout is idempotent -- logging out twice does not throw', async () => {
    const tokens = await signupActive({
      email: 'idempotent@example.com',
      password: 'password-123',
      fullName: 'I',
    });
    await service.logout(tokens.refreshToken);
    await expect(service.logout(tokens.refreshToken)).resolves.toBeUndefined();
  });
  // --- Password reset & change (Block 1.5) ---------------------------------

  /** Signs a user up and returns the raw reset token that was emailed to
   * them -- the only place it exists in plaintext, exactly as for a real
   * user. Parsed out of the link rather than read from the DB fake, so the
   * test exercises the same path a user actually takes. */
  async function signupAndRequestReset(email_: string, password = 'original-password-1') {
    await signupActive({ email: email_, password, fullName: 'Reset User' });
    email.sent.length = 0;
    await service.requestPasswordReset({ email: email_ });
    const last = email.sent.at(-1);
    const match = last?.html.match(/[?&]token=([a-f0-9]+)/);
    return { rawToken: match?.[1] ?? '', message: last };
  }

  it('requestPasswordReset emails a link containing a token', async () => {
    const { rawToken, message } = await signupAndRequestReset('reset@example.com');

    expect(message?.to).toBe('reset@example.com');
    expect(rawToken).toHaveLength(64);
    expect(message?.html).toContain(`${WEB_BASE_URL}/reset-password?token=`);
  });

  it('stores the reset token hashed, never raw', async () => {
    const { rawToken } = await signupAndRequestReset('hashed@example.com');
    const stored = [...repos._rawResetTokens.values()];

    expect(stored).toHaveLength(1);
    expect(stored[0]?.tokenHash).not.toBe(rawToken);
    expect(stored[0]?.tokenHash).toBeTruthy();
  });

  it('requestPasswordReset stays silent for an unknown email (no enumeration)', async () => {
    await expect(
      service.requestPasswordReset({ email: 'nobody@example.com' }),
    ).resolves.toBeUndefined();
    expect(email.sent).toHaveLength(0);
  });

  it('requestPasswordReset stays silent for a deactivated account', async () => {
    await signupActive({
      email: 'inactive@example.com',
      password: 'original-password-1',
      fullName: 'X',
    });
    const user = await repos.users.findByEmail('inactive@example.com');
    await repos.users.update(user!.id, { status: 'suspended' }, user!.id);
    email.sent.length = 0;

    await service.requestPasswordReset({ email: 'inactive@example.com' });
    expect(email.sent).toHaveLength(0);
  });

  it('H3-5: a second request inside the 120 s window is suppressed: same outcome, no email, the first link still works', async () => {
    const first = await signupAndRequestReset('twice@example.com');
    email.sent.length = 0;
    await expect(service.requestPasswordReset({ email: 'twice@example.com' })).resolves.toBeUndefined();
    expect(email.sent).toHaveLength(0);
    expect([...repos._rawResetTokens.values()]).toHaveLength(1);
    await expect(
      service.resetPassword({ token: first.rawToken, newPassword: 'brand-new-password-1' }),
    ).resolves.toBeUndefined();
  });

  it('H3-5: after the window a new request issues a fresh link and invalidates the first', async () => {
    const first = await signupAndRequestReset('later@example.com');
    for (const r of repos._rawResetTokens.values()) r.createdAt = new Date(Date.now() - 121_000);
    email.sent.length = 0;
    await service.requestPasswordReset({ email: 'later@example.com' });
    expect(email.sent).toHaveLength(1);
    await expect(
      service.resetPassword({ token: first.rawToken, newPassword: 'brand-new-password-1' }),
    ).rejects.toMatchObject({ code: 'INVALID_RESET_TOKEN' });
  });

  it('H3-5: a used or cancelled token does not suppress a new request; an expired one neither', async () => {
    const used = await signupAndRequestReset('used@example.com');
    await service.resetPassword({ token: used.rawToken, newPassword: 'brand-new-password-1' });
    email.sent.length = 0;
    await service.requestPasswordReset({ email: 'used@example.com' });
    expect(email.sent).toHaveLength(1);
    for (const r of repos._rawResetTokens.values()) r.expiresAt = new Date(Date.now() - 1000);
    email.sent.length = 0;
    await service.requestPasswordReset({ email: 'used@example.com' });
    expect(email.sent).toHaveLength(1);
  });

  it('H3-5: suppression is per account: another account is unaffected', async () => {
    await signupAndRequestReset('one@example.com');
    await signupAndRequestReset('two@example.com');
    expect(email.sent).toHaveLength(1);
    expect([...repos._rawResetTokens.values()]).toHaveLength(2);
  });

  it('H3-5: concurrent requests for one account send exactly one email', async () => {
    await signupActive({ email: 'race@example.com', password: 'original-password-1', fullName: 'R' });
    email.sent.length = 0;
    await Promise.all(Array.from({ length: 8 }, () => service.requestPasswordReset({ email: 'race@example.com' })));
    expect(email.sent).toHaveLength(1);
  });

  it('H3-5: a failed email send cancels the new token so an immediate retry is NOT suppressed', async () => {
    await signupActive({ email: 'fail@example.com', password: 'original-password-1', fullName: 'F' });
    email.sent.length = 0;
    const realSend = email.service.send;
    email.service.send = async () => { throw new Error('provider down'); };
    await expect(service.requestPasswordReset({ email: 'fail@example.com' })).rejects.toThrow('provider down');
    email.service.send = realSend;
    await service.requestPasswordReset({ email: 'fail@example.com' });
    expect(email.sent).toHaveLength(1);
  });

  it('H3-5: the suppressed and the sent outcomes are indistinguishable to the caller (returns undefined either way)', async () => {
    const sent = await signupActive({ email: 'same@example.com', password: 'original-password-1', fullName: 'S' }).then(() => service.requestPasswordReset({ email: 'same@example.com' }));
    const suppressed = await service.requestPasswordReset({ email: 'same@example.com' });
    expect(sent).toBeUndefined();
    expect(suppressed).toBeUndefined();
  });

  it('resetPassword sets the new password and rejects the old one', async () => {
    const { rawToken } = await signupAndRequestReset('happy@example.com');

    await service.resetPassword({ token: rawToken, newPassword: 'brand-new-password-1' });

    await expect(
      service.login({ email: 'happy@example.com', password: 'original-password-1' }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    await expect(
      service.login({ email: 'happy@example.com', password: 'brand-new-password-1' }),
    ).resolves.toMatchObject({ accessToken: expect.any(String) });
  });

  it('a reset link is single use', async () => {
    const { rawToken } = await signupAndRequestReset('single@example.com');
    await service.resetPassword({ token: rawToken, newPassword: 'brand-new-password-1' });

    await expect(
      service.resetPassword({ token: rawToken, newPassword: 'another-password-99' }),
    ).rejects.toMatchObject({ code: 'INVALID_RESET_TOKEN' });
  });

  /** The race the guarded `WHERE consumed_at IS NULL` update exists to stop
   * -- the sequential single-use test above cannot catch it by construction,
   * which is the same gap docs/SECURITY-REVIEW.md called out for loyalty
   * redemption. */
  it('two concurrent redemptions of one link -- exactly one succeeds', async () => {
    const { rawToken } = await signupAndRequestReset('race@example.com');

    const results = await Promise.allSettled([
      service.resetPassword({ token: rawToken, newPassword: 'first-new-password-1' }),
      service.resetPassword({ token: rawToken, newPassword: 'second-new-password-2' }),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
  });

  it('rejects a link invalidated after lookup but before atomic consumption', async () => {
    const { rawToken } = await signupAndRequestReset('invalidation-race@example.com');
    const consume = repos.passwordResetTokens.consume;
    repos.passwordResetTokens.consume = async (id: string) => {
      repos._rawResetTokens.get(id)!.invalidatedAt = new Date();
      return consume(id);
    };

    await expect(
      service.resetPassword({ token: rawToken, newPassword: 'brand-new-password-1' }),
    ).rejects.toMatchObject({ code: 'INVALID_RESET_TOKEN' });
    await expect(
      service.login({
        email: 'invalidation-race@example.com',
        password: 'original-password-1',
      }),
    ).resolves.toMatchObject({ accessToken: expect.any(String) });
  });

  it('rejects a link that expires after lookup but before atomic consumption', async () => {
    const { rawToken } = await signupAndRequestReset('expiry-race@example.com');
    const consume = repos.passwordResetTokens.consume;
    repos.passwordResetTokens.consume = async (id: string) => {
      repos._rawResetTokens.get(id)!.expiresAt = new Date(Date.now() - 1);
      return consume(id);
    };

    await expect(
      service.resetPassword({ token: rawToken, newPassword: 'brand-new-password-1' }),
    ).rejects.toMatchObject({ code: 'INVALID_RESET_TOKEN' });
    await expect(
      service.login({ email: 'expiry-race@example.com', password: 'original-password-1' }),
    ).resolves.toMatchObject({ accessToken: expect.any(String) });
  });

  it('rejects an expired reset token', async () => {
    const { rawToken } = await signupAndRequestReset('expired@example.com');
    for (const row of repos._rawResetTokens.values()) {
      row.expiresAt = new Date(Date.now() - 1000);
    }

    await expect(
      service.resetPassword({ token: rawToken, newPassword: 'brand-new-password-1' }),
    ).rejects.toMatchObject({ code: 'INVALID_RESET_TOKEN' });
  });

  it('rejects an unknown reset token with the same error as an expired one', async () => {
    await expect(
      service.resetPassword({ token: 'f'.repeat(64), newPassword: 'brand-new-password-1' }),
    ).rejects.toMatchObject({ code: 'INVALID_RESET_TOKEN' });
  });

  it('rejects a reset for an account deactivated after the link was issued', async () => {
    const { rawToken } = await signupAndRequestReset('deactivated@example.com');
    const user = await repos.users.findByEmail('deactivated@example.com');
    await repos.users.update(user!.id, { status: 'suspended' }, user!.id);

    await expect(
      service.resetPassword({ token: rawToken, newPassword: 'brand-new-password-1' }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_INACTIVE' });
  });

  it('resetPassword revokes every existing session', async () => {
    await signupActive({
      email: 'sessions@example.com',
      password: 'original-password-1',
      fullName: 'S',
    });
    const live = await service.login({
      email: 'sessions@example.com',
      password: 'original-password-1',
    });
    email.sent.length = 0;
    await service.requestPasswordReset({ email: 'sessions@example.com' });
    const rawToken = email.sent.at(-1)?.html.match(/[?&]token=([a-f0-9]+)/)?.[1] ?? '';

    await service.resetPassword({ token: rawToken, newPassword: 'brand-new-password-1' });

    await expect(service.refresh(live.refreshToken)).rejects.toMatchObject({
      code: 'INVALID_REFRESH_TOKEN',
    });
  });

  it('sends a confirmation email after a successful reset', async () => {
    const { rawToken } = await signupAndRequestReset('confirm@example.com');
    email.sent.length = 0;

    await service.resetPassword({ token: rawToken, newPassword: 'brand-new-password-1' });

    expect(email.sent).toHaveLength(1);
    expect(email.sent[0]?.subject).toMatch(/password was changed/i);
  });

  it('changePassword requires the current password', async () => {
    await signupActive({
      email: 'change@example.com',
      password: 'original-password-1',
      fullName: 'C',
    });
    const user = await repos.users.findByEmail('change@example.com');

    await expect(
      service.changePassword({
        userId: user!.id,
        currentPassword: 'wrong-password-xx',
        newPassword: 'brand-new-password-1',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('changePassword updates the password and revokes every session', async () => {
    await signupActive({
      email: 'changeok@example.com',
      password: 'original-password-1',
      fullName: 'C',
    });
    const live = await service.login({
      email: 'changeok@example.com',
      password: 'original-password-1',
    });
    const user = await repos.users.findByEmail('changeok@example.com');

    await service.changePassword({
      userId: user!.id,
      currentPassword: 'original-password-1',
      newPassword: 'brand-new-password-1',
    });

    await expect(service.refresh(live.refreshToken)).rejects.toMatchObject({
      code: 'INVALID_REFRESH_TOKEN',
    });
    await expect(
      service.login({ email: 'changeok@example.com', password: 'brand-new-password-1' }),
    ).resolves.toMatchObject({ accessToken: expect.any(String) });
  });

  it('allows only one concurrent change authorized by the same current password', async () => {
    await signupActive({
      email: 'concurrent-change@example.com',
      password: 'original-password-1',
      fullName: 'C',
    });
    const user = await repos.users.findByEmail('concurrent-change@example.com');

    const results = await Promise.allSettled([
      service.changePassword({
        userId: user!.id,
        currentPassword: 'original-password-1',
        newPassword: 'first-new-password-1',
      }),
      service.changePassword({
        userId: user!.id,
        currentPassword: 'original-password-1',
        newPassword: 'second-new-password-2',
      }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);

    const acceptedPasswords = await Promise.allSettled([
      service.login({
        email: 'concurrent-change@example.com',
        password: 'first-new-password-1',
      }),
      service.login({
        email: 'concurrent-change@example.com',
        password: 'second-new-password-2',
      }),
    ]);
    expect(acceptedPasswords.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  });

  /** Block 1K: a full happy-path regression check covering BOTH cleanup
   * effects together, not just refresh revocation -- the existing test
   * above never had a reset token in flight to invalidate. */
  it('changePassword invalidates outstanding reset tokens AND revokes sessions when both succeed', async () => {
    const { rawToken } = await signupAndRequestReset('bothok@example.com');
    const live = await service.login({
      email: 'bothok@example.com',
      password: 'original-password-1',
    });
    const user = await repos.users.findByEmail('bothok@example.com');

    await service.changePassword({
      userId: user!.id,
      currentPassword: 'original-password-1',
      newPassword: 'brand-new-password-1',
    });

    await expect(
      service.resetPassword({ token: rawToken, newPassword: 'irrelevant-password-1' }),
    ).rejects.toMatchObject({ code: 'INVALID_RESET_TOKEN' });
    await expect(service.refresh(live.refreshToken)).rejects.toMatchObject({
      code: 'INVALID_REFRESH_TOKEN',
    });
  });

  /**
   * Block 1K security-invariant test: once the password itself has changed,
   * a failure in the (comparatively low-stakes) reset-token cleanup step
   * must not be able to prevent the security-critical one -- session
   * revocation -- from having already happened. This is the exact
   * production failure shape the Block 1 investigation traced (an
   * invalidateAllForUser() failure silently leaving refresh_tokens
   * untouched), reproduced here without a database.
   */
  it('still revokes every session even when password-reset-token invalidation fails', async () => {
    await signupActive({
      email: 'resetfail@example.com',
      password: 'original-password-1',
      fullName: 'C',
    });
    const live = await service.login({
      email: 'resetfail@example.com',
      password: 'original-password-1',
    });
    const user = await repos.users.findByEmail('resetfail@example.com');

    repos.passwordResetTokens.invalidateAllForUser = async () => {
      throw new Error('password_reset_tokens unavailable');
    };

    // The failure still surfaces -- this does not silently succeed -- but
    // by the time it rejects, revocation must already have happened.
    await expect(
      service.changePassword({
        userId: user!.id,
        currentPassword: 'original-password-1',
        newPassword: 'brand-new-password-1',
      }),
    ).rejects.toThrow('password_reset_tokens unavailable');

    await expect(service.refresh(live.refreshToken)).rejects.toMatchObject({
      code: 'INVALID_REFRESH_TOKEN',
    });
  });

  /** The mirror case: a failure in the security-critical step itself must
   * still be surfaced as a failure, never swallowed into a false "success"
   * that would leave the caller believing sessions were revoked when they
   * were not. */
  it('surfaces a failure in refresh-token revocation rather than reporting false success', async () => {
    await signupActive({
      email: 'revokefail@example.com',
      password: 'original-password-1',
      fullName: 'C',
    });
    await service.login({ email: 'revokefail@example.com', password: 'original-password-1' });
    const user = await repos.users.findByEmail('revokefail@example.com');

    repos.refreshTokens.revokeAllForUser = async () => {
      throw new Error('refresh_tokens unavailable');
    };

    await expect(
      service.changePassword({
        userId: user!.id,
        currentPassword: 'original-password-1',
        newPassword: 'brand-new-password-1',
      }),
    ).rejects.toThrow('refresh_tokens unavailable');
  });

  /** A confirmation-email outage must not undo a password the user has
   * already successfully changed -- the deliberate asymmetry with
   * requestPasswordReset, where a send failure does surface. */
  it('a failing confirmation email does not roll back the password change', async () => {
    const { rawToken } = await signupAndRequestReset('mailfail@example.com');
    email.service.send = async () => {
      throw new Error('Email delivery failed with status 500');
    };

    await expect(
      service.resetPassword({ token: rawToken, newPassword: 'brand-new-password-1' }),
    ).resolves.toBeUndefined();
    await expect(
      service.login({ email: 'mailfail@example.com', password: 'brand-new-password-1' }),
    ).resolves.toMatchObject({ accessToken: expect.any(String) });
  });

  // CX-27: credential-only verification used when linking accounts. It must prove control without creating a session.
  it('verifyCredentials proves control of an active business account without issuing tokens or touching last login', async () => {
    await signupActive({ email: 'link@example.com', password: 'correct-password', fullName: 'L' });
    const before = (await repos.users.findByEmail('link@example.com'))?.lastLoginAt ?? null;
    const result = await service.verifyCredentials('link@example.com', 'correct-password');
    expect(result).toEqual({ userId: (await repos.users.findByEmail('link@example.com'))!.id });
    expect(result).not.toHaveProperty('accessToken');
    expect((await repos.users.findByEmail('link@example.com'))?.lastLoginAt ?? null).toEqual(before);
  });

  it('verifyCredentials gives one generic null for a wrong password, an unknown email and an account that is not active', async () => {
    await signupActive({ email: 'link2@example.com', password: 'correct-password', fullName: 'L' });
    expect(await service.verifyCredentials('link2@example.com', 'wrong-password')).toBeNull();
    expect(await service.verifyCredentials('nobody@example.com', 'correct-password')).toBeNull();
    await service.signup({ email: 'pending@example.com', password: 'another-password', fullName: 'P' });
    expect(await service.verifyCredentials('pending@example.com', 'another-password')).toBeNull();
  });

  it('verifyCredentials never qualifies a managed cashier identity or a platform administrator for linking', async () => {
    await signupActive({ email: 'admin@example.com', password: 'correct-password', fullName: 'A' });
    const admin = await repos.users.findByEmail('admin@example.com');
    (admin as { platformRole: string | null }).platformRole = 'platform_admin';
    expect(await service.verifyCredentials('admin@example.com', 'correct-password')).toBeNull();
    (admin as { platformRole: string | null }).platformRole = null;
    (admin as { managedBusinessId: string | null }).managedBusinessId = '00000000-0000-4000-8000-000000000001';
    expect(await service.verifyCredentials('admin@example.com', 'correct-password')).toBeNull();
  });

  it('verifyOwnPassword re-checks the signed-in user only, and refuses a wrong password or an unknown user', async () => {
    await signupActive({ email: 'own@example.com', password: 'correct-password', fullName: 'O' });
    const id = (await repos.users.findByEmail('own@example.com'))!.id;
    expect(await service.verifyOwnPassword(id, 'correct-password')).toBe(true);
    expect(await service.verifyOwnPassword(id, 'wrong-password')).toBe(false);
    expect(await service.verifyOwnPassword('00000000-0000-4000-8000-0000000000ff', 'correct-password')).toBe(false);
  });
});
