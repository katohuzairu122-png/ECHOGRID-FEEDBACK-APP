# MASTER-05 — Screenshot UI and malware scanner

Status words are strict: **implemented, tested locally**. Not CI verified, merged, deployed, activated or accepted.

## Delivered
- Reporter control: an optional PNG/JPEG file field (2 MB, checked in the browser and again on the server) in the Report-an-issue panel, shown only to signed-in people and only when `QUALITY_ATTACHMENTS_ENABLED` is exactly `"true"` on the web side. The screenshot is sent only after the report exists. If it fails, the report stays sent and the person is told the image was not saved. Anonymous reporters have no upload route.
- Platform console: a Screenshots section on a report (list, scan status, download for CLEAN files only, rescan for PENDING/SCAN_UNAVAILABLE, nothing offered for INFECTED). Downloads go through a same-origin streaming route that attaches the staff session; the API enforces role, CLEAN status, checksum and audit; never inline, never cached.
- Control `QUALITY_ATTACHMENTS_ENABLED` registered in the PCC configuration registry as an owner-approval control. Absent from every Worker config (off).
- 14 strings across 16 locales (12 remain machine-drafted AI_TRANSLATED, not human-reviewed).

## Scanner: BLOCKED by an external dependency
The API contract is implemented and tested (`ATTACHMENT_SCANNER_URL` https endpoint + `ATTACHMENT_SCANNER_TOKEN`; only an explicit CLEAN verdict allows serving; anything else is SCAN_UNAVAILABLE and the file is never served). No malware-scanning service exists in this architecture, and provisioning one (a hosted ClamAV-class service or a paid scanning API) is a new external/paid resource that needs the Owner. Until one is deployed and the control is activated, uploads are refused (control off) and nothing is faked.

## Activation prerequisites (Owner)
1. Provision a scanner service honoring the documented contract and set the two secrets on the API Worker.
2. Migrate 0190/0191, then deploy API and web.
3. Set `QUALITY_ATTACHMENTS_ENABLED` on API and web (staging first); run a synthetic upload, an EICAR rejection and a rescan.
