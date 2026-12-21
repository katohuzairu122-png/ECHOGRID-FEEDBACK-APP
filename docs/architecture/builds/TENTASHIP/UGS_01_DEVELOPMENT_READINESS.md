# UGS-01A–I — development readiness register (initial slice)

Owner directive 2026-12-21; base 327de1cf4cd5d1a1515b0a9cfb8f3a1903ba44b3. Development only, never merge or deploy under this directive.

| Block | Implementation / remaining acceptance |
|---|---|
| A | Shared versioned dialog and opaque browser preference scopes; authoritative programme records and wallet data remain the source of truth. Browser preferences are local, not backend-synchronized: customer scope is session-derived and may change after credential rotation or login. Cross-device persistence outstanding. |
| B | Type selection, existing programme draft form, branch enrollment QR fetch, explicitly confirmed validate/activate. Creation and earning configuration must be atomic per existing programme contract; reward-dependent types require existing eligible prize rewards. Links to existing reward/branch screens are fallback steps, not embedded creation. A read of the backend controls real draft/active progress; QR can be retrieved again on refresh. All programme names are existing type names and currency is the business currency. No new API or schema. |
| C | Empty wallet opens a three-step QR enrollment modal: authenticated QR resolution, canonical disclosure and explicit consent, then fresh backend membership/card retrieval with points and reward names. Existing members may launch it manually to join another business; active membership skips consent. A failed card read never reports completion. Search still goes to the existing public directory and requires a QR; verification and business-specific entry links still use established routes. A scanned QR is not stored across refresh. |
| D | Loyalty-first for permitted management users, Serve customers for cashier, loyalty wallet for customer; legacy root and contextual auth return paths retained. Settlement moves into authorized Loyalty subnav, with fallback where a user can access settlement but not accounts. Existing Community and messages retained. Full proposed Discover/activity reorganization outstanding. |
| E | Read-only page tutorials with back/next/dismiss/restart, progress and semantic region highlight; no live action simulation. Target-per-step positioning, automatic first visit, robust missing-target fallback and cross-page engine outstanding. |
| F | Initial business loyalty, Serve customers, customer wallet topics only. Full feature/role tutorial inventory outstanding. |
| G | Initial contextual launch and existing support link, not a complete permanent help centre. |
| H | Shared dialog and existing released translation keys only. No approved catalogue bytes or locale-release signatures changed. New guidance-specific copy requires approved locale revision process. Cross-browser/mobile/RTL/PWA acceptance outstanding. |
| I | Unit tests cover pause, separate tutorial state, scope isolation and guided activation contract. Full hosted and authenticated browser acceptance required. |

No migrations, runtime credentials, feature flag changes, moderation or consent bypass, staging, production deployment, or release approval. Do not declare UGS-01 complete or merge this draft PR until all gaps are resolved and acceptance actually passes.
