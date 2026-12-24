# HFR-11 Consolidated Historical Feature Reconciliation (register)

Source: the Owner's HFR-11 archive (START-HERE.md plus nine candidate packages HFR-02 to HFR-10; no HFR-01 package). The packages are small pure-policy helpers (about 76 KB in total, 40 files) with no database adapters, HTTP routes or finished UI, and their own notes say they were compiled against an older archive. They were treated as candidates and compared with `main` at `55b89e6f`, not overlaid. Latest Owner decisions in START-HERE supersede package text. Digital Commerce, Project Zero, ACG and JARVIS untouched; no Network Points introduced.

Status words are strict. Nothing here is CI verified, merged, deployed, activated or accepted unless a row says so.

## Integrated in this block

| Ref | Change | Evidence | Status |
|---|---|---|---|
| HFR-09B/E | `apps/web/src/lib/guidance/refinement-policy.ts` (automatic offer policy and explicit resume step). `GuidanceProvider` now takes the server-resolved `audience` (from `classifyWorkspace`, never inferred from a route) and decides automatic offers through the policy: cashiers, unresolved audiences, active operations, open activation guides, already offered or completed tutorials receive no unsolicited offer. Missing audience fails closed. `setOperationalBusy` is exposed on the guidance context for operational surfaces. | `lib/guidance/refinement-policy.test.ts` (19), `components/guidance/guidance.test.tsx` (new cashier and unavailable cases), web unit suite 3395 passed | implemented and tested |
| HFR-08C | Customer QR page no longer offers "Replace QR" (manual revoke) or a manual "Renew QR" while the code is valid. Automatic renewal, expiry, the server revoke action and ledger links are unchanged. After a code lapses, one recovery "Renew QR" button remains so the expiry message stays truthful. | `customer-qr-display.test.tsx` rewritten (6 pass); no e2e references to the removed controls | implemented and tested |

## Reconciled, deliberately not integrated (no unwired code added)

| Package | Finding against `main` | Decision |
|---|---|---|
| HFR-02 badges (terms, recognition, physical award) | The badge engine (`tentaship-badges/`: rules, qualification adapter, award service with locks and revocation, flag and gate) already exists and is closed-registry. Supplied terms/recognition policies are adapter contracts with no persistence. The million-point milestone conflicts with the existing rule threshold maximum. Terms are a draft, not effective. | Not integrated. Needs Owner decision on thresholds and legal publication through the existing legal-versioning authority. |
| HFR-03 Tentashuffle | `shuffle-discovery/` (discovery service, ranking, analytics, flag) exists and is organic and non-prize. The supplied engine duplicates ranking; atomic exposure reservation needs a schema decision. | Not integrated. Existing ranking kept. Sponsorship stays disabled pending approval. |
| HFR-04 Drops | `drops/` is the synthetic, admin-only, payment-free TDP-02 harness. Supplied claim orchestration needs a real runtime and atomic allocation against the authoritative ledger. | Not integrated. Harness stays isolated. Real runtime requires separate review. |
| HFR-05 continuity / reconciliation | Customer auth, sessions, recovery and memberships exist. Supplied code is store contracts only; account switching and reconciliation need new tables, MFA-operator flows and Owner legal terms. Automatic balance merge is forbidden. | Not integrated. Requires its own authorized block with a migration. |
| HFR-06 B2B | Network routes (catalogue, discover, business, inquiries) and `B2bDiscoveryService` exist. Supplied helpers are presentation only. | Not integrated. No new routes invented. |
| HFR-07 communications routing | `communications/` (delivery gate, campaign preview, segments) and the notification stack exist and already enforce consent, preview and gating. The supplied router would be a second decision point. | Not integrated. Candidate rules kept as a checklist for a later adapter into `delivery-gate.ts`. |
| HFR-08 QR (B, D to F) | Existing: customer lookup service with exact phone match, miss throttle, per-staff and per-business caps and audit. Progressive prefix lookup (seven digits, five results, 300 ms debounce) needs an indexed prefix query, opaque handles and Owner/security review of the limits. Single canonical business enrollment QR needs an audit of signed branch claims and uniqueness constraints before any migration. | Blocked on Owner/security review. Not started. |
| HFR-10 Community | Customer posts, social controls, moderation, interactions and the exact-string controls exist and are off by default (none enabled in `wrangler.toml`). Direct publication stays off. `community-point-*` services exist and need an inventory against "no engagement rewards" before any activation. | Not integrated. No flag changed. |

## Report gaps (item 7)

| Item | Result |
|---|---|
| PR 1037 and staging flags | PR 1037 merged. The TCSA flags are in `[env.staging.vars]`; they take effect only when staging is redeployed (not yet done, per the Owner). |
| NGMP-09 orphan index | Re-issued as migration 0204 in PR 1038 (CI green, not applied to any shared database). |
| CI bottleneck | PR 1039 splits CI; longest job 19 min against about 33 min before. |
| Web source maps | 62,241 KiB exceeded Cloudflare's 60 MiB limit; uploading is disabled in `apps/web/wrangler.toml` (PR 1035, merged). |
| API 525 | `api.infini-cus.com` is in the unrelated INFINICUS zone; no repo reference; DNS untouched; Owner decision remains. |
| Branch deletion | None performed. |

## Not run in this block

Real-Postgres integration tests for the changed files (none touch the API), browser/PWA runs of the two web changes, baseline versus post-change mobile latency, bundle sizes, 320 to 1920 px, RTL and dark acceptance, and staging evidence. Hosted CI for this branch is the first run of the changed code.
