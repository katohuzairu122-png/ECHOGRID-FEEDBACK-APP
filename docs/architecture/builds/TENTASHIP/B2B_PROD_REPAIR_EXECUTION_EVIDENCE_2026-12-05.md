# B2B production permission repair: execution evidence (2026-12-05)

Authority: Owner master directive 2026-12-05, section B1. Reviewed script: `B2B_PROD_PERMISSION_RECONCILIATION.sql` (merged via #771, main `925e0a0`; #770 and #772 also merged, main `a7de13d`). Hosted CI on the reviewed head was green (25/25) before the Owner merged.

| Step | Evidence |
|---|---|
| Database identity | Neon project `echo-grid-production` (`divine-voice-54333763`), primary protected branch `production` (`br-blue-paper-atrcoge1`), database `neondb` |
| Pre-state | 35 permissions, 0 `b2b:*`, 285 grants, migration ledger 137 rows (max 137), 3 businesses, all active |
| Snapshot | `snap-lively-wildflower-atprmktl` (`pre-b2b-permission-repair-2026-12-05`, created 2026-12-05T10:32:40Z) |
| Dry run (read-only) | 13 roles in 3 businesses; 9 eligible system roles (3 Owner, 3 Admin, 3 Manager); Cashier (1) and Staff (3) excluded; expected +3 permissions, +27 grants |
| Execution | The script statements ran in ONE transaction through the Neon SQL transaction API; all in-script assertions passed; result `permissions_added=3`, `grants_added=27` |
| Post-state | 38 permissions, 312 grants; Owner/Admin/Manager each hold `b2b:view`, `b2b:manage`, `b2b:message` (9 grants per role name); Cashier 0, Staff 0; `b2b:moderate` has 0 rows (platform-only, code-owned) |

Not done and not claimed: Business Network visibility in the production web UI was NOT verified (production hostnames are blocked from this environment; a session may need to sign in again to pick up new permissions). Participation remains blocked by design: production has no published B2B terms version and no verified business. No terms were accepted, no business verified, no flag changed.

Not applied: `network:post`, `profile:edit`, `profile:submit` (separate narrow reconciliation, B2).
