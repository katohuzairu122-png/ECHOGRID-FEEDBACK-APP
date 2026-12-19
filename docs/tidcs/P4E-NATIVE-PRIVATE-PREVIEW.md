# P4E native private audiovisual draft preview
Status: implementation candidate; formal acceptance blocked. Preserve existing official MEDIA publication jobs, preflight limits, source and release authority. No migrations, deployment, real provider execution or storage provisioning are authorised.

## Scope and boundary
The real Hono platform moderation router resolves the current actor, delegated `network:author` permission, owned draft revision and exact content digest. The new multipart-content binary envelope is bounded to 12 MiB, validated against H.264/AAC container geometry and timing, and independently SHA-256 checked. The host does **not** establish source, speech, character, rights or moderation authority from a client receipt hash. Existing MEDIA publishable attachment records and processing routes are untouched. No official AV attachment or publication eligibility exists.

Custody uses **a dedicated private R2 binding** rather than browser storage, SQLite or a public URL. One immutable object per existing draft revision is conditional-created; exact duplicates read back without overwrite. Actor, revision, digest, length and hashes are checked again on every protected read. The current draft and author authorization are re-resolved before and after access. A changed draft or revoked permission denies delivery; historical bytes remain private and inaccessible. The object key never leaves the server. One-draft cap is not a production aggregate quota or retention policy.

Enabled only in `ENVIRONMENT=development`, with exact `TIDCS_PRIVATE_AV_PREVIEW_ENABLED=true`, `NETWORK_FEED_ENABLED=true` and an explicitly bound **isolated** `TIDCS_PRIVATE_AV_BUCKET`; missing bindings and all production/staging configs deny. No binding is added to checked-in Wrangler configs. Do not bind production or public buckets. The private store is limited to disposable local synthetic test data; aggregate quota, retention, deletion, trusted decode/rights and screening remain formal gates.

## Native browser rehearsal — isolated test host only
1. Merge/review the dependent Studio and host changes in order; use a disposable local database with the host's existing schema and separate local Wrangler R2 persistence. Do not point any environment at a shared database or remote bucket.
2. Prepare two disposable platform authors with distinct authenticated sessions, a saved owned official draft and separate browser storage-state files outside the repo (never attach these to evidence). Ensure both sessions can open the official publishing page.
3. Start the real API and web locally using the development-only flag above and isolated binding. Do not change publication flags or call a publish endpoint.
4. Export a verified P4D candidate using the Studio exporter. Install the host's locked dependencies and Playwright Chromium locally (`pnpm --filter @echo-grid-feedback/api exec playwright install chromium`).
5. From host root, execute:
   ```bash
   pnpm --filter @echo-grid-feedback/api exec tsx scripts/acceptance/tidcs-p4e-native.ts http://127.0.0.1:3000 DRAFT_HANDLE /absolute/candidate.tidcsav /private/owner-state.json /private/foreign-state.json
   ```
   Repeat using distinct saved draft revisions for landscape, portrait and square. Reload/restart the isolated host and repeat to verify durable readback. The test uses the real publisher page, actual API, draft scope and R2, and checks playback/seek/captions, component digest equality, range, foreign and digest denial.
6. In isolated test data only, change the saved draft content or revoke the owner's author delegation. Repeat with the final argument `denied` to verify the prior candidate URL is inaccessible. Audit the native database and private storage before and after; verify no official publishable attachment, moderation or provider job was created. Retain only bounded logs and test receipts. Cleanly stop the disposable services. Never claim acceptance based on a failed or incomplete run.

Formal host acceptance requires observed real-host three-profile, lifecycle, denial, durable-readback, evidence and independent review results. The bundled local wire tests substitute DB methods and do not certify the native database/browser. An isolated R2 emulator is not production storage acceptance.
