# MASTER-07 — Infrastructure and security reconciliation (read-only, 2026-12-18)

Status words (strict): tested/inspected only. No Cloudflare, Neon, DNS, secret or workflow change was made by this block except the dependency-override repository change below.

## Verified facts (evidence: read-only MCP/API/HTTP calls this session)
| Area | Finding |
|---|---|
| Workers | Personal Cloudflare account holds the six product Workers (api, api-staging, web, web-staging, cashier, cashier-staging); last modified 2026-12-15 to 2026-12-17, i.e. before the MASTER-01..07 repository work. The INFINICUS LLC account holds only two unrelated Workers (`infinicus-voice*`). |
| Health | Production and staging API `/health` answer 200 with `environment` production / staging. Web (`echo-grid.uk`) 200, cashier host 307. |
| `api.infini-cus.com` HTTP 525 | Reproduced again. The hostname is **not part of the current architecture**: no repository file, Worker route, binding or config references it; the API Worker declares `routes = []`; the product Workers live in a different account from the INFINICUS LLC zone; the web Worker reaches the API by its workers.dev URL. The 525 is an origin-TLS failure on an INFINICUS-zone record that this product does not use. **No repair was attempted**: the DNS read was refused by the permission classifier earlier and was not retried, and the zone belongs to unrelated INFINICUS infrastructure. Decision for the Owner: remove the stale record or, if an API custom domain is wanted, attach it to the API Worker (CL-01 item 3). |
| Neon | Production `divine-voice-54333763`: protected primary branch ready; 183 migrations applied (through 0182). Staging `lucky-glitter-47218268`: protected primary ready; 186 applied (through 0185). Repository journal: 192 (through 0191). Branch `br-shy-queen-aueufksu` is intact (ready, untouched). |
| Recovery | Production has 22 manual snapshots; latest `restore-point-pre-0175-0182-production-2026-12-17`. No automatic snapshot schedule exists on either production branch (empty schedule). A fresh snapshot is mandatory before applying 0183+ (MASTER-12). |
| Hyperdrive | Two configs, ids match `wrangler.toml` (production `542dd173…`, staging `fdf77795…`); caching disabled; each points at its own Neon endpoint (environment separation holds). **Finding:** both origins connect as `neondb_owner` (the database owner), not the non-owner runtime role, so the runtime-role grant model is not enforced at runtime. Switching needs the role's password (a secret) stored in Hyperdrive: Owner-gated, not done. |
| Runtime role | Manifest and generated SQL extended for the new tables (handling, attachments, tombstones); verification test passes locally. Staging role was NOLOGIN and stale at last check (CL-01); provisioning needs the governed `provision-runtime-role` workflow. |
| Platform plumbing | Queues (producer and consumers), rate limiters (seven bindings), cron triggers and `[observability]` are declared in `wrangler.toml`. |
| Dependencies | `pnpm audit` had 120 findings (production tree 1 moderate; dev tooling 7 low, 44 moderate, 64 high, **5 critical**). Added overrides for the five critical paths (vite, tinypool, cross-spawn, proxy-addr); critical count is now 0 (108 remain, all dev/build tooling: 6 low, 41 moderate, 61 high). API unit suite 6034/6034 and web platform/i18n suites pass with the new lockfile. The picomatch exemption was re-checked: npm latest is still 4.0.7, so it stays; its review date moved to 2027-01-18. There is no CI step that runs `pnpm audit`; adding one is recommended. |
| Secrets | None read or written. No secret value appears in any file changed. |

## Not done (exact dependencies)
- Hyperdrive cutover to the runtime role, staging role provisioning and verification: governed workflow plus Owner approval and a credential.
- Custom domains, TLS and DNS repair for `infini-cus.com`: unrelated INFINICUS zone; Owner decision.
- Live email-delivery and queue-processing probes: would send real mail or enqueue real work; left to MASTER-12 staging smoke tests.
- Neon automatic snapshot schedule: creating one is a settings change on a protected branch; recommended, not applied.
- Remaining 108 dev-tooling advisories: need individual upgrade testing.
