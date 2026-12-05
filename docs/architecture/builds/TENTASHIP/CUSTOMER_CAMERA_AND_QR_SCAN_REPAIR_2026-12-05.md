# CUSTOMER-CAMERA-REPAIR-01 and QR-SCAN-REPAIR-02 (P0, 2026-12-05)

Registered alongside CASHIER-REPAIR-01. Status: implemented and tested locally; NOT deployed; no physical-device acceptance yet.

## Confirmed root cause (from the repository; production headers could not be inspected from this environment)
The customer's "Scan a Business QR Code" card (`ScanBusinessCard`) renders on **`/loyalty/dashboard/loyalties`** (the wallet page). The camera allow-list (`lib/camera-routes.ts` and `next.config.ts`) listed only `/loyalty/dashboard`, which since the Community hub change only redirects to `/loyalty/dashboard/community`. The scanner page therefore carried the site-wide `Permissions-Policy: camera=()`, so `getUserMedia` was refused before any permission prompt and the customer saw "The camera could not be opened".

Second defect on the same journey: four in-app `next/link` transitions (wallet back-link on a business page, two profile links, the QR page activity link) entered the scanner page client-side. Even with the correct allow-list, a client-side transition keeps the previous document's camera policy.

## Hardware scanner and "stuck" behaviour
- The customer card had no input a keyboard-emulating USB or Bluetooth scanner could type into. Scanner keystrokes went nowhere, so nothing appeared.
- `publicApiFetch` (used server-side by `/loyalty/<token>`) had no timeout, so a stalled API left the landing page waiting indefinitely, and the route had no error boundary.
- The card gave no feedback between detection and the page change, and no way to retry or cancel.

## Pipeline findings that were NOT defects
Real generated codes were decoded: the dashboard's plain codes (`/loyalty/<token>` and `/feedback/<token>`) and the branded A6 poster's embedded QR (branch and business-wide) decode through the bundled local decoder to the authoritative URL, and `businessQrTarget` rebuilds the same-site path `/loyalty/<token>`. The 4-module quiet zone and contrast are preserved. Foreign, credential-shaped and malformed content yields no destination.

## Repairs
- Camera allow-list: `/loyalty/dashboard/loyalties` added (route list, `next.config.ts` header rule, and pinned by tests). The camera stays denied everywhere else; microphone and geolocation stay denied everywhere.
- The four in-app links into the scanner page are full-document links.
- Scanner: a precise message when the document's Permissions-Policy forbids the camera (`document.permissionsPolicy.allowsFeature('camera')`), so a policy block is no longer reported as a user denial. Existing behaviour retained: request only after the button press, rear camera preferred, `audio: false`, release on stop, detection and unmount, native detector with local fallback.
- Customer card: a labelled single input for keyboard-emulating scanners and pasted links (Enter submits; the value is cleared at once; never logged; no global key capture), the same `businessQrTarget` validation, duplicate-detection guard, an "opening" status that after 12 seconds offers Retry and Cancel.
- `publicApiFetch`: 15 second bound; `/loyalty/[token]/error.tsx` gives a Retry boundary.
- Messages added in en, fr, es, ar (including the Arabic right-to-left field set to `dir="ltr"` for URLs).

## Evidence classes
| Item | Evidence |
|---|---|
| Header allow-list per route | Automated (`next-config-headers.test.ts`, `camera-routes.test.ts`) |
| Scanner lifecycle (permission, denial, in-use, missing, policy block, release, native and local decoders) | Automated simulated (`qr-camera-scanner.test.tsx`) |
| Hardware-scanner input, duplicate guard, timeout, retry, cancel, unsafe text refused | Automated simulated (`scan-business-card.test.tsx`) |
| Generated QR decode round trip | Automated simulated (`qr-generated-roundtrip.test.tsx`) |
| Deployed response headers, service-worker cached document behaviour | NOT VERIFIED: the agent proxy blocks production hostnames |
| Android Chrome, Samsung Internet, iPhone Safari, desktop Chrome and Edge, installed PWAs | NOT PERFORMED: needs physical devices |
| USB and Bluetooth scanners | NOT PERFORMED: keyboard emulation is simulated only |
| Printed and screen-displayed QR scans | NOT PERFORMED |

## Remaining requirements
Merge by the Owner, then deployment of the web Worker under the existing gated workflow, then the physical-device acceptance above. Enrollment capacity, consent, membership and tenant isolation are server-side and untouched.
