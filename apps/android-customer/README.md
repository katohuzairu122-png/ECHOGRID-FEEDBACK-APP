# Tentaship Floating Card for Android

**CUSTOMER-FLOAT-ANDROID-01.** A native Kotlin companion, separate from the installable web app. Open the card directly from the companion or pin its launcher shortcut on supported launchers. Neither needs overlay permission. To use the optional bubble, grant Android’s overlay permission and open it over an eligible app. Both require an explicit **Display my card** tap before showing the universal QR. The window is native, movable, minimizes without retaining card data, and has a Close control. The foreground notification has no account information and lets the user Stop. Android system windows and other apps can suppress overlays; do not work around that.

## Build and gates

Use JDK 17+, Gradle 8.13, Android SDK platform 35 and build tools 35.0.0. Run inside this directory:

```sh
gradle :app:assembleDebug :app:assembleRelease
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Use `-PtentashipWebOrigin=https://your-isolated-host.example` only for an approved isolated HTTPS environment. The maintained web application must serve this branch with `CUSTOMER_FLOAT_ANDROID_ENABLED=true` and an active **rotating customer email/password session** environment. The flag is off by default and is not set in any checked-in deployment configuration. Legacy customer JWTs are intentionally not accepted. Login is the existing first-party customer UI in the companion's isolated WebView profile, not a credential form built by the companion. The dashboard does not need to run. No staff/cashier tokens, copied browser cookies, database migration, new points ledger, or redemption write endpoint.

In debug builds only, **Start synthetic demo** tests the overlay with an explicitly non-credential QR; **Open synthetic standalone card** tests the no-overlay screen; that source is omitted from release builds. Use normal **Enable floating card** for first-party integration tests. Keep logs/screenshots free of real card data.

## Privacy and lifecycle

- The dedicated other browser session is not imported. The WebView cookie jar retains HTTP-only session cookies using the platform; native code does not inspect or export those cookies. The data view is locked to the exact HTTPS response URL, with no JavaScript bridge, insecure scheme, file/content access, third-party cookies, or permissive TLS. Dedicated login uses the same HTTPS origin and rejects off-origin navigation.
- The server checks the rotating customer session through the existing first-party profile endpoint without returning the profile. Only the existing signed customer identity QR is returned on explicit reveal. Neither surface requests or displays business names, balances or rewards. The QR is identification only, never permission to redeem or enroll.
- Each user enable gets a fresh random binding. The server sends only a nonce-bound digest, which is neither a bearer credential nor an account identifier. A switched or rotated access credential fails closed; open the companion again to reconnect. QR responses are not cached, stored or put in intents, and the local display is cleared after at most 15 seconds. The existing server-side signed QR expires according to its existing rules; dismissing the window does not revoke credentials already copied outside the app.
- Minimize cancels the load and stops requests. The expanded window reads on demand and checks again every 20 seconds; a failed read, session rejection or device lock clears the window. A server-side logout-all is observed on the next read, not instant push. Disconnect clears the companion's separate login locally, not the user's other browser sessions. The card uses `FLAG_SECURE`; this is not a guarantee against a physical camera or every device's recording behavior.
- Do not enable on boot or restart after kill. Only a visible Activity initiates the foreground service. User must permit notifications on Android 13+; devices or settings that disable the service notification fail closed. Confirm the Play Console declaration for foreground-service special use, target SDK rules, privacy/disclosure, accessibility and review requirements before any publication. No store approval is implied.

## Acceptance

On an API 35 emulator and physical Android before release: enable/deny permission, open a different app (e.g. Calculator), expand/minimize/drag/close the bubble, reveal and hide QR, use the standalone card with overlay permission denied, pin and launch the shortcut, confirm notification Stop, lock screen, withdraw overlay permission. Use the real isolated signed-in route with synthetic accounts to verify the same account QR with two authorized synthetic cashier businesses, each seeing only its own membership; verify that scanning at a business not joined does not create membership, then revoke the session, simulate expired credentials, switch accounts, and verify that network loss drops data instead of showing stale values. Also verify TalkBack, font scaling, landscape, older supported Android, and policies on apps that suppress overlays.

Run the repeatable synthetic cross-app check with `bash scripts/verify-synthetic-overlay.sh <debug-apk> <evidence-dir>` on a disposable emulator, or use the Android floating card pull-request workflow. Android deliberately omits secure overlay contents from ordinary screenshots; window-manager evidence is used for the overlay itself.

References: [Android 15 foreground services](https://developer.android.com/about/versions/15/behavior-changes-15#fgs-system-alert-window), [Android sensitive windows](https://developer.android.com/security/fraud-prevention/activities), [Play Console foreground-service requirements](https://support.google.com/googleplay/android-developer/answer/13392821).
