import { z } from 'zod';
import { MIN_PASSWORD_LENGTH } from './password-reset';

/**
 * Request validation for the auth endpoints. Lives here (not
 * packages/shared-types) on purpose -- shared-types is reserved for the
 * public API contract starting Block 7; until then, request shapes that
 * only the API itself consumes stay local to the feature that owns them.
 */

/** One definition of "an acceptable new password", shared by signup, reset
 * and change -- see MIN_PASSWORD_LENGTH's comment in password-reset.ts for
 * why these three must not be allowed to drift apart. */
const newPasswordSchema = z.string().min(MIN_PASSWORD_LENGTH, {
  error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
});

export const signupSchema = z.object({
  email: z.email().trim().toLowerCase(),
  password: newPasswordSchema,
  fullName: z.string().trim().min(1).max(200),
  next: z.string().max(2048).optional(),
});

export const loginSchema = z.object({
  email: z.email().trim().toLowerCase(),
  password: z.string().min(1),
});

const deviceLabelSchema = z.string().trim().min(1).max(80).optional();

/** Cashier sign-in (CASHIER-PWA-01 C3). The same credentials as the web login, plus an optional device name. */
export const cashierLoginSchema = z.object({
  email: z.email().trim().toLowerCase(),
  password: z.string().min(1),
  deviceLabel: deviceLabelSchema,
});

/**
 * CASHIER-AUTH-02A (D-3): sign-in for a business-managed cashier. No email. The code and username are normalised (not trusted)
 * by the service; limits here only bound the request size.
 */
export const managedCashierLoginSchema = z.object({
  businessCode: z.string().trim().min(1).max(40),
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(256),
  deviceLabel: deviceLabelSchema,
});

/**
 * CASHIER-AUTH-02C: switch the active branch of a live managed-cashier session. The credential is the session's own refresh token
 * (like refresh and logout, so no bearer is sent); `fromBranchId` is the branch the caller believes is active, so a stale tab or a
 * concurrent switch is a clear conflict instead of a silent change.
 */
export const cashierSwitchSchema = z.object({
  refreshToken: z.string().min(1).max(4096),
  branchId: z.uuid(),
  fromBranchId: z.uuid().optional(),
});

/** Finishes a cashier sign-in when the user has more than one place to serve. */
export const cashierSessionSchema = z.object({
  ticket: z.string().min(1).max(4096),
  businessId: z.uuid(),
  branchId: z.uuid().optional(),
  deviceLabel: deviceLabelSchema,
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

export const requestPasswordResetSchema = z.object({
  email: z.email().trim().toLowerCase(),
});

export const requestEmailVerificationSchema = z.object({ email: z.email().trim().toLowerCase(), next: z.string().max(2048).optional() });
export const verifyEmailSchema = z.object({ token: z.string().min(1).max(512) });

export const resetPasswordSchema = z.object({
  // Length-bounded but not format-checked against the 64-char hex tokens
  // generateResetToken() produces: a malformed token must fail the same way
  // an unknown one does (INVALID_RESET_TOKEN from the service), not with a
  // distinguishable 422 that tells an attacker their guess was the wrong
  // *shape*. The cap is there only to reject absurd payloads cheaply.
  token: z.string().min(1).max(512),
  newPassword: newPasswordSchema,
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(1).max(200),
  phone: z.string().trim().max(50).nullable().optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: newPasswordSchema,
});

export type SignupBody = z.infer<typeof signupSchema>;
export type LoginBody = z.infer<typeof loginSchema>;
export type RefreshBody = z.infer<typeof refreshSchema>;
export type RequestPasswordResetBody = z.infer<typeof requestPasswordResetSchema>;
export type ResetPasswordBody = z.infer<typeof resetPasswordSchema>;
export type UpdateProfileBody = z.infer<typeof updateProfileSchema>;
export type ChangePasswordBody = z.infer<typeof changePasswordSchema>;
