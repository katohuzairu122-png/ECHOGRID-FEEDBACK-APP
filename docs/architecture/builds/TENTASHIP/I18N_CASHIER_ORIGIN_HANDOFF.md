# I18N-GLOBAL-FINAL — dedicated cashier origin

The existing authenticated dashboard launcher and dedicated cashier Worker do not share browser preferences: the existing ff_locale cookie is host-only by design. Do not broaden its domain or use the checkout URL to transport any identity or credentials.

The authorized “Open Cashier App” action appends only an approved interface locale in a fragment on the configured, recognized dedicated HTTPS cashier origin. The cashier sign-in page offers that choice only when it has neither an existing locale cookie nor a cashier access/refresh session. The operator must explicitly accept. The server repeats every check before saving to the same host-only preference cookie with no customer/business write. Declining, a direct cashier URL or installed app launch, a pre-existing preference, or an already signed-in cashier leaves the terminal unchanged.

The production web Worker configuration currently intentionally lacks CASHIER_APP_URL; this change does not provision or bind the dedicated cashier domain or set its deployment variables. The separately configured staging origin is covered by the same narrow allowlist. Validate actual separate-origin production behavior only after Owner approval of the existing domain setup. An authenticated cashier session or cross-device account-language sync is expressly not handed off.
