await page.getByLabel('Password').fill(newPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  try {
    await expect(page).toHaveURL(/\/loyalty\/dashboard\/community(?:\?|$)/);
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
  await expect(page).toHaveURL(/\/loyalty\/dashboard\/qr(?:\?|$)/);

  await page.goto('/loyalty/login/email?next=https%3A%2F%2Fevil.example%2Fsteal');
  await expect(page.locator('input[name="next"]')).toHaveValue('/loyalty/dashboard/community');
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
