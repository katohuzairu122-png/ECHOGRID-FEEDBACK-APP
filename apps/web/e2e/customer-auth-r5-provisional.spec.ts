import { test, expect, type Page } from '@playwright/test';
import { pauseCustomerGuide } from './helpers/guidance';

/**
 * CUSTOMER-AUTH-R5 isolated Chromium acceptance slice.
 * D01 approves the A-H contract; this fixture currently covers only the
 * scenarios present below and must not be treated as the complete contract.
 */
test.skip(
  process.env.CUSTOMER_AUTH_R5_TEST_ONLY !== 'true',
  'R5 customer-auth tests run only with the isolated CI mail/database fixture.',
);

const email = process.env.E2E_CUSTOMER_EMAIL ?? '';
const password = process.env.E2E_CUSTOMER_PASSWORD ?? '';
let currentPassword = password;
const mailboxToken = process.env.CUSTOMER_AUTH_R5_MAILBOX_TOKEN ?? '';
let verifyUrl = '';

test.describe.configure({ mode: 'serial' });

async function requestProof(page: Page, address: string, name = 'Synthetic R5 Customer') {
  await page.goto('/loyalty/signup');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(address);
  await page.getByLabel('Choose a password').fill(password);
  await page.getByLabel('Confirm password').fill(password);
  await submitRegistration(page);
}

async function submitRegistration(page: Page) {
  await page.getByRole('button', { name: 'Send confirmation link' }).click();
}

async function expectGenericConfirmation(page: Page, previousError?: string) {
  const heading = page.getByRole('heading', { name: 'Check your email' });
  const alert = page.getByRole('alert');
  await expect
    .poll(
      async () => {
        if (await heading.isVisible()) return true;
        const messages = (await alert.allTextContents()).map((message) => message.trim());
        return messages.some((message) => message && message !== previousError);
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  if (!(await heading.isVisible())) {
    const messages = (await alert.allTextContents())
      .map((message) => message.trim())
      .filter((message) => message && message !== previousError);
    throw new Error(`Registration returned a generic UI error: ${messages.join(' | ')}`);
  }
}

async function capturedVerificationLink(page: Page, address: string): Promise<string> {
  const response = await page.request.get(
    `http://127.0.0.1:8792/__test/mailbox?recipient=${encodeURIComponent(address)}`,
    { headers: { Authorization: `Bearer ${mailboxToken}` } },
  );
  expect(response.status()).toBe(200);
  const payload = (await response.json()) as {
    messages?: Array<{ html?: string; subject?: string }>;
  };
  const message = payload.messages?.at(-1);
  expect(message?.subject).toContain('Confirm your email');
  const href = message?.html?.match(/href="([^"]+)"/)?.[1];
  expect(href).toBeTruthy();
  return href!;
}

test('A/H — customer enters account details once; registration form remains usable at mobile width', async ({
  page,
}) => {
  expect(email).toMatch(/@example\.test$/);
  expect(password.length).toBeGreaterThanOrEqual(12);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/loyalty/signup');
  await expect(page.getByLabel('Name')).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByLabel('Choose a password')).toBeVisible();
  await expect(page.getByLabel('Confirm password')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByLabel('Name')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });

  await page.getByLabel('Name').fill('Synthetic R5 Customer');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Choose a password').fill(password);
  await page.getByLabel('Confirm password').fill(`${password}-mismatch`);
  await submitRegistration(page);
  await expect(page.getByText('The passwords do not match.', { exact: true })).toBeVisible();

  await page.getByLabel('Confirm password').fill(password);
  expect((await page.getByLabel('Name').inputValue()) === 'Synthetic R5 Customer').toBe(true);
  expect((await page.getByLabel('Email').inputValue()) === email).toBe(true);
  expect((await page.getByLabel('Choose a password').inputValue()) === password).toBe(true);
  await submitRegistration(page);
  await expectGenericConfirmation(page, 'The passwords do not match.');
  expect(new URL(page.url()).searchParams.get('email')).toBeNull();
  expect(
    (await page.context().cookies()).some((cookie) =>
      cookie.name.startsWith('__Host-ff_customer_'),
    ),
  ).toBe(false);
  verifyUrl = await capturedVerificationLink(page, email);
});

test('B/G — email proof completes once, creates a rotating session, and rejects replay', async ({
  page,
  context,
}) => {
  expect(verifyUrl).toContain('/loyalty/signup/verify');
  await page.goto(verifyUrl);
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();
  await expect(page.getByLabel('Name')).toHaveCount(0);
  await expect(page.getByLabel('Email')).toHaveCount(0);
  await expect(page.getByLabel('Choose a password')).toHaveCount(0);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/loyalty\/dashboard\/loyalties(?:\?|$)/);

  const issued = await context.cookies();
  const sessions = issued.filter((cookie) => cookie.name.startsWith('__Host-ff_customer_'));
  expect(sessions.length).toBeGreaterThanOrEqual(2);
  for (const cookie of sessions) {
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.secure).toBe(true);
    expect(cookie.sameSite).toBe('Lax');
  }

  await context.clearCookies();
  await page.goto(verifyUrl);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(
    page.getByText(
      'This confirmation link is invalid, expired or already used. Request a new link.',
      {
        exact: true,
      },
    ),
  ).toBeVisible();
  expect(
    (await context.cookies()).filter((cookie) => cookie.name.startsWith('__Host-ff_customer_')),
  ).toHaveLength(0);
});

test('C — password login rejects wrong credentials generically and accepts the verified account', async ({
  page,
}) => {
  await page.goto('/loyalty/login/email');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(`${password}-wrong`);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(
    page.getByText('The email or password is not correct.', { exact: true }),
  ).toBeVisible();

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/loyalty\/dashboard\/loyalties(?:\?|$)/);
  expect(
    (await page.context().cookies()).some((cookie) => cookie.name === '__Host-ff_customer_access'),
  ).toBe(true);
});

test('D — refresh rotates credentials; logout revokes the issued session', async ({
  page,
  context,
}) => {
  await page.goto('/loyalty/login/email');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/loyalty\/dashboard\/loyalties(?:\?|$)/);

  const beforeRefresh = await context.cookies();
  const oldRefresh = beforeRefresh.find(
    (cookie) => cookie.name === '__Host-ff_customer_refresh',
  )?.value;
  expect(oldRefresh).toBeTruthy();
  await context.clearCookies({ name: '__Host-ff_customer_access' });
  await page.goto('/loyalty/session/refresh?next=%2Floyalty%2Fdashboard');
  await expect(page).toHaveURL(/\/loyalty\/dashboard\/loyalties(?:\?|$)/);
  const afterRefresh = await context.cookies();
  const rotatedRefresh = afterRefresh.find(
    (cookie) => cookie.name === '__Host-ff_customer_refresh',
  )?.value;
  expect(rotatedRefresh).toBeTruthy();
  expect(rotatedRefresh).not.toBe(oldRefresh);

  const issued = afterRefresh;
  await pauseCustomerGuide(page);
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(url => url.pathname === '/');
  await context.clearCookies();
  await context.addCookies(issued);
  await page.goto('/loyalty/session/refresh?next=%2Floyalty%2Fdashboard');
  await expect(page).toHaveURL(/\/loyalty\/login(?:\?|$)/);
});

test('F — Settings phone verification uses the protected customer route and a single-use synthetic provider proof', async ({
  page,
}) => {
  await page.goto('/loyalty/login/email');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/loyalty\/dashboard\/loyalties(?:\?|$)/);

  await page.goto('/loyalty/dashboard/settings');
  await expect(page.getByRole('heading', { name: 'Account settings' })).toBeVisible();
  await expect(page.getByText('Not verified', { exact: true })).toBeVisible();
  // A click that lands while the page is still hydrating can be lost; repeat it until the destination renders.
  await expect(async () => {
    await page.getByRole('link', { name: 'Verify a phone number' }).click();
    await expect(page.getByRole('heading', { name: 'Verify your phone' })).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 20_000 });
  const attachedPhone = '+15550184923';
  await page.getByLabel('Phone number').fill(attachedPhone);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('heading', { name: 'Enter the code' })).toBeVisible();
  await page.getByLabel('Verification code').fill('000000');
  await page.getByRole('button', { name: 'Verify phone' }).click();
  await expect(page.getByText('That code is not correct or has expired.', { exact: true })).toBeVisible();
  await page.getByLabel('Verification code').fill('123456');
  await page.getByRole('button', { name: 'Verify phone' }).click();
  // Successful verification returns through the legacy dashboard alias; wait for My Loyalty.
  await expect(page).toHaveURL(/\/loyalty\/dashboard\/loyalties(?:\?|$)/);

  await page.goto('/loyalty/dashboard/settings');
  await expect(page.getByText('Verified', { exact: true })).toHaveCount(2);
  await expect(page.locator('body')).toContainText('+•••••••4923');
  await expect(page.locator('body')).not.toContainText(attachedPhone);
});

test('F — legacy phone customer upgrades on the original identity with membership and points retained', async ({
  page,
}) => {
  const legacyPhone = '+15550000001';
  const legacyEmail = `r5-legacy-${Date.now()}@example.test`;
  const seed = await page.request.post('http://127.0.0.1:8792/__test/seed-legacy-customer', {
    headers: { Authorization: `Bearer ${mailboxToken}` },
    data: { phone: legacyPhone },
  });
  expect(seed.status()).toBe(200);
  const readSnapshot = async () => {
    const response = await page.request.get(
      `http://127.0.0.1:8792/__test/legacy-customer-snapshot?phone=${encodeURIComponent(legacyPhone)}`,
      { headers: { Authorization: `Bearer ${mailboxToken}` } },
    );
    expect(response.status()).toBe(200);
    return (await response.json()).customer as {
      id: string; fullName: string | null; email: string | null; memberships: number; points: number;
    };
  };
  const before = await readSnapshot();
  expect(before).toMatchObject({ id: (await seed.json()).customerId, fullName: null, memberships: 1, points: 42 });

  const resetBudget = await page.request.post('http://127.0.0.1:8792/__test/reset-login-budget', {
    headers: { Authorization: `Bearer ${mailboxToken}` },
  });
  expect(resetBudget.status()).toBe(204);
  await page.goto('/loyalty/login?method=phone&next=%2Floyalty%2Fdashboard%2Fsettings');
  await page.getByLabel('Phone number').fill(legacyPhone);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByLabel('Verification code')).toBeVisible();
  const legacyAuthResponses: Array<{ path: string; status: number }> = [];
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname;
    if (/customer|auth|otp|verify/i.test(path)) legacyAuthResponses.push({ path, status: response.status() });
  });
  await page.getByLabel('Verification code').fill('123456');
  await page.getByRole('button', { name: 'Verify' }).click();
  try {
    await expect(page).toHaveURL(/\/loyalty\/dashboard\/(?:settings|profile\/account)(?:\?|$)/);
  } catch {
    const diagnostic = await page.request.get('http://127.0.0.1:8792/__test/legacy-otp-diagnostics', {
      headers: { Authorization: `Bearer ${mailboxToken}` },
    });
    const failureUrl = new URL(page.url());
    throw new Error(`Legacy OTP acceptance failed; reason: ${failureUrl.searchParams.get('error')}; synthetic stages: ${JSON.stringify(await diagnostic.json())}; auth responses: ${JSON.stringify(legacyAuthResponses)}`);
  }
  // The email-link form lives on the Password and security tab (PROF-03); the legacy Settings route lands on Account information.
  await page.waitForURL(/\/loyalty\/dashboard\/profile\/account(?:\?|$)/); // let the legacy Settings redirect finish before navigating on
  await page.goto('/loyalty/dashboard/profile/security');
  await expect(page.getByLabel('Email to link')).toBeVisible();
  await page.getByLabel('Email to link').fill(legacyEmail);
  await page.getByRole('button', { name: 'Send email confirmation' }).click();
  await expect(page.getByRole('status')).toContainText('a confirmation link has been sent');

  const message = await page.request.get(
    `http://127.0.0.1:8792/__test/mailbox?recipient=${encodeURIComponent(legacyEmail)}`,
    { headers: { Authorization: `Bearer ${mailboxToken}` } },
  );
  expect(message.status()).toBe(200);
  const delivery = (await message.json()).messages?.at(-1) as { subject?: string; html?: string } | undefined;
  expect(delivery?.subject).toBe('Confirm your email to secure your existing Tentaship account');
  const proofLink = delivery?.html?.match(/href="([^"]+)"/)?.[1];
  expect(proofLink).toBeTruthy();
  await page.goto(proofLink!);
  await expect(page.getByRole('heading', { name: 'Confirm email and set password' })).toBeVisible();
  await page.getByLabel('Name').fill('Legacy Customer Restored');
  await page.getByLabel('Email to link').fill(legacyEmail);
  await expect(page).not.toHaveURL(/#c=/);
  await page.getByLabel('New password', { exact: true }).fill(password);
  await page.getByLabel('Confirm new password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Secure my existing account' }).click();
  await expect(page).toHaveURL(/\/loyalty\/login(?:\?|$)/);

  await page.getByLabel('Email').fill(legacyEmail);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/loyalty\/dashboard\/loyalties(?:\?|$)/);
  await page.goto('/loyalty/dashboard/settings');
  await expect(page.getByLabel('Name')).toHaveValue('Legacy Customer Restored');
  const after = await readSnapshot();
  expect(after).toMatchObject({
    id: before.id,
    fullName: 'Legacy Customer Restored',
    email: legacyEmail,
    memberships: before.memberships,
    points: before.points,
  });
});

test('E — recovery verifies independent email and phone factors, resets password, and revokes sessions', async ({
  page,
  context,
}) => {
  const mailbox = `http://127.0.0.1:8792/__test/mailbox`;
  const fixture = `http://127.0.0.1:8792/__test/mark-phone-verified`;
  const markPhone = await page.request.post(fixture, {
    headers: { Authorization: `Bearer ${mailboxToken}` },
    data: { recipient: email },
  });
  expect(markPhone.status()).toBe(200);

  const resetBudget = await page.request.post(
    'http://127.0.0.1:8792/__test/reset-login-budget',
    { headers: { Authorization: `Bearer ${mailboxToken}` } },
  );
  expect(resetBudget.status()).toBe(204);

  await page.goto('/loyalty/login/email');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/loyalty\/dashboard\/loyalties(?:\?|$)/);
  const passwordBeforeRecovery = await page.request.post(
    'http://127.0.0.1:8792/__test/password-hash-check',
    {
      headers: { Authorization: `Bearer ${mailboxToken}` },
      data: { email, password },
    },
  );
  expect(passwordBeforeRecovery.status()).toBe(204);

  const oldSessionCookies = await context.cookies();
  const oldAccess = oldSessionCookies.find((cookie) =>
    cookie.name.includes('customer_access'),
  )?.value;
  expect(oldAccess).toBeTruthy();
  const activeRead = await page.request.get(
    'http://127.0.0.1:8792/__test/customer-session-status',
    {
      headers: {
        Authorization: `Bearer ${oldAccess}`,
        'x-customer-auth-r5-fixture': mailboxToken,
      },
    },
  );
  expect(activeRead.status()).toBe(204);

  await page.goto('/account/recovery');
  await page.getByLabel('Account email').fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
  const sendEmailProof = page.getByRole('button', { name: 'Send email confirmation' });
  try {
    await expect(sendEmailProof).toBeVisible({ timeout: 15_000 });
  } catch {
    throw new Error(`Recovery initiation rendered: ${await page.locator('body').innerText()}`);
  }
  await sendEmailProof.click();

  await expect(
    page.getByText('If the recovery can continue, an email will arrive with a secure link.', {
      exact: true,
    }),
  ).toBeVisible();
  const mail = await page.request.get(`${mailbox}?recipient=${encodeURIComponent(email)}`, {
    headers: { Authorization: `Bearer ${mailboxToken}` },
  });
  expect(mail.status()).toBe(200);
  const messages = (await mail.json()) as { messages?: Array<{ html?: string; subject?: string }> };
  const recoveryMessage = messages.messages?.at(-1);
  expect(recoveryMessage?.subject).toContain('Confirm your email');
  const recoveryUrl = recoveryMessage?.html?.match(/href="([^"]+)"/)?.[1];
  expect(recoveryUrl).toContain('/account/recovery/email#c=');

  await page.goto(recoveryUrl!);
  await page.getByRole('button', { name: 'Confirm this email factor' }).click();
  const awaitingFactor = page.getByText(
    'One more independent factor is required before a password can be reset.',
    { exact: true },
  );
  try {
    await expect(awaitingFactor).toBeVisible({ timeout: 10_000 });
  } catch {
    throw new Error(
      `Recovery email verification rendered: ${await page.locator('body').innerText()}`,
    );
  }
  await page.getByRole('button', { name: 'Send phone code' }).click();
  await page.getByLabel('Phone verification code').fill('000000');
  await page.getByRole('button', { name: 'Verify phone code' }).click();
  await expect(
    page.getByText('This recovery request is invalid, expired or already used.', {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByLabel('Phone verification code').fill('123456');
  await page.getByRole('button', { name: 'Verify phone code' }).click();

  await expect(
    page.getByText('For your security, this recovery is on hold until', { exact: false }),
  ).toBeVisible();
  await expect(page.getByLabel('New password', { exact: true })).toHaveCount(0);
  const advanceHold = await page.request.post(
    'http://127.0.0.1:8792/__test/advance-recovery-hold',
    { headers: { Authorization: `Bearer ${mailboxToken}` }, data: { recipient: email } },
  );
  expect(advanceHold.status()).toBe(200);
  expect((await advanceHold.json()).accepted).toBe(true);
  await page.clock.install({ time: new Date(Date.now() + 86_401_000) });
  await page.clock.fastForward(1_000);
  await expect(page.getByLabel('New password', { exact: true })).toBeVisible();

  const newPassword = `${password}-recovered`;
  await page.getByLabel('New password', { exact: true }).fill(newPassword);
  await page.getByLabel('Confirm new password').fill(newPassword);
  await page.getByRole('button', { name: 'Reset password' }).click();
  const recoveryCompleted = page.getByText(
    'Your password was reset and all existing sessions were revoked.',
    { exact: false },
  );
  try {
    await expect(recoveryCompleted).toBeVisible({ timeout: 10_000 });
  } catch {
    throw new Error(`Recovery password reset rendered: ${await page.locator('body').innerText()}`);
  }

  const passwordStored = await page.request.post(
    'http://127.0.0.1:8792/__test/password-hash-check',
    {
      headers: { Authorization: `Bearer ${mailboxToken}` },
      data: { email, password: newPassword },
    },
  );
  expect(passwordStored.status()).toBe(204);

  await context.clearCookies();
  await context.addCookies(oldSessionCookies);
  await page.goto('/loyalty/dashboard');
  // The shell preflight only checks cookie presence. Prove that the old
  // session is rejected by the database-backed session validator.
  const revokedRead = await page.request.get(
    'http://127.0.0.1:8792/__test/customer-session-status',
    {
      headers: {
        Authorization: `Bearer ${oldAccess}`,
        'x-customer-auth-r5-fixture': mailboxToken,
      },
    },
  );
  expect(revokedRead.status()).toBe(401);

  await context.clearCookies();
  await page.goto('/loyalty/login/email');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(
    page.getByText('The email or password is not correct.', { exact: true }),
  ).toBeVisible();
  // Start a fresh login document after the deliberately wrong-password attempt.
  await page.goto('/loyalty/login/email');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(newPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  try {
    await expect(page).toHaveURL(/\/loyalty\/dashboard\/loyalties(?:\?|$)/);
  } catch {
    throw new Error(`Post-reset password login rendered: ${await page.locator('body').innerText()}`);
  }
  currentPassword = newPassword;
});

test('F/G — QR destination survives sign-in and an external destination is sanitized', async ({
  page,
}) => {
  await page.context().clearCookies();
  await page.goto('/loyalty/dashboard/qr');
  await expect(page).toHaveURL(/\/loyalty\/login\?next=/);
  expect(new URL(page.url()).searchParams.get('next')).toBe('/loyalty/dashboard/qr');

  await page.goto('/loyalty/login/email?next=%2Floyalty%2Fdashboard%2Fqr');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(currentPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // CX-LOYALTY-UNIFIED-01: the legacy QR destination now redirects to the unified My Loyalty page.
  await expect(page).toHaveURL(/\/loyalty\/dashboard\/loyalties(?:\?|$)/);

  await page.goto('/loyalty/login/email?next=https%3A%2F%2Fevil.example%2Fsteal');
  await expect(page.locator('input[name="next"]')).toHaveValue('/loyalty/dashboard/loyalties');
});

test('G — duplicate and unknown registration requests use the same confirmation response', async ({
  page,
}) => {
  const unknown = `unknown-${Date.now()}@example.test`;
  await requestProof(page, email);
  await expectGenericConfirmation(page);
  const existingText = await page.getByRole('heading', { name: 'Check your email' }).textContent();
  await requestProof(page, unknown);
  await expectGenericConfirmation(page);
  const unknownText = await page.getByRole('heading', { name: 'Check your email' }).textContent();
  expect(existingText).toBe(unknownText);
});

test('G — registration delivery limit returns a generic throttle response', async ({ page }) => {
  const limited = `limited-${Date.now()}@example.test`;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await requestProof(page, limited);
    await expectGenericConfirmation(page);
  }
  await requestProof(page, limited);
  await expect(
    page.getByText('Too many attempts. Please wait a few minutes and try again.', { exact: true }),
  ).toBeVisible();
});

test('B/G — malformed and forged confirmation links cannot activate a customer session', async ({
  page,
  context,
}) => {
  await context.clearCookies();
  await page.goto('/loyalty/signup/verify#c=malformed');
  await expect(page.getByRole('button', { name: 'Create account' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Request a new link' })).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
  const forged = '141664f8-1ef4-4872-b445-fca151ba65aa.' + 'a'.repeat(64);
  await page.goto('/loyalty/signup/verify#c=' + forged);
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(
    page.getByText(
      'This confirmation link is invalid, expired or already used. Request a new link.',
      { exact: true },
    ),
  ).toBeVisible();
  expect(
    (await context.cookies()).some((cookie) => cookie.name.startsWith('__Host-ff_customer_')),
  ).toBe(false);
});

test('C/G — unknown email and wrong password receive the same generic login denial', async ({
  page,
  context,
}) => {
  await context.clearCookies();
  await page.goto('/loyalty/login/email');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password + '-incorrect');
  await page.getByRole('button', { name: 'Sign in' }).click();
  const error = page.getByText('The email or password is not correct.', { exact: true });
  await expect(error).toBeVisible();
  const knownError = await error.textContent();
  await page.getByLabel('Email').fill('unknown-login-' + Date.now() + '@example.test');
  await page.getByLabel('Password').fill(password + '-incorrect');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(error).toHaveText(knownError ?? '', { timeout: 15_000 });
  expect(
    (await context.cookies()).some((cookie) => cookie.name.startsWith('__Host-ff_customer_')),
  ).toBe(false);
});

test('H — customer email login localization remains navigable in en/fr/es/ar and Arabic is RTL', async ({
  page,
  context,
}) => {
  await context.clearCookies();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/loyalty/login/email');
  const translations = [
    { locale: 'en', heading: 'Sign in with email', direction: 'ltr' },
    { locale: 'fr', heading: 'Se connecter avec l’e-mail', direction: 'ltr' },
    { locale: 'es', heading: 'Iniciar sesión con correo', direction: 'ltr' },
    { locale: 'ar', heading: 'تسجيل الدخول بالبريد الإلكتروني', direction: 'rtl' },
  ] as const;
  for (const item of translations) {
    await page.locator('select').first().selectOption(item.locale);
    await expect(page.getByRole('heading', { name: item.heading })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', item.locale);
    await expect(page.locator('html')).toHaveAttribute('dir', item.direction);
    await expect(page.locator('input[type="email"]')).toBeVisible();
    await expect(page.locator('input[type="password"]')).toBeVisible();
  }
});
