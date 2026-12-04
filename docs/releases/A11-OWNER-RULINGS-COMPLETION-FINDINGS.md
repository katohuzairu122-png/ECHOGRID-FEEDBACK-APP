# A11 Owner rulings: completion findings (PR #758)

## 1. Business verification: authoritative source (findings, no invention)
- No completed source exists. `apps/api/src/b2b/b2b-verification.ts` deliberately fails closed with `B2B_VERIFICATION_UNAVAILABLE`; SPLIT-09 decision register row "Business identity verification" is still open ("specify the authoritative verification state/source and what happens on loss of verification").
- Email verification (`email_verification_tokens`) proves control of a mailbox only; it is NOT business identity and is not used.
- Public profile therefore returns `verification: null` always and the web never renders a verified badge. `B2B_VERIFICATION_UNAVAILABLE` is untouched.
- **Owner decision required (precise):** choose the authoritative verification mechanism and state model for BOTH public discovery and the B2B Network. Needed: (a) the source (platform-staff review of submitted business documents, or a named external registry/provider; an external provider is a new paid provider and needs separate authorization); (b) states (suggested: `unverified`, `pending`, `verified`, `lapsed`) and who may set them (suggested: platform admin only, audited, evidence reference stored); (c) loss rule (suggested: lapse hides the badge immediately and suspends B2B eligibility; the directory listing itself remains because it rests on the BDPN opt-in); (d) whether verification is re-checked periodically. Once ruled, the integration is one adapter behind `requireAuthoritativeB2bVerification` plus filling the existing `verification` field.

## 2. Manager permissions (D-02 preserved)
No default grant was added. Business routes require business-wide access plus `profile:edit` / `profile:submit`; Owner and Admin hold them by default, Manager and Staff resolve neither (existing integration test `business-profile-permissions`). Delegation works only by granting those keys through the existing role model. New test proves cashier-scoped tokens reach none of the profile, publication, messaging-policy or card-design paths.

## 3. Media architecture
- Reused: `business_assets` registry (CCP-04, migration 0124, not applied). Added kinds `profile_logo` and `profile_cover` (migration 0134 replaces the kind CHECK).
- A profile revision references assets by registry id only (never URLs or bytes). Saving or submitting requires each asset to be business-owned, of the matching kind and `ready`; the public read drops an image whose asset is no longer `ready`.
- No storage provider is bound, so no asset can become `ready` today: images are refused rather than pointing at nothing, and every profile uses its fallback (generated cover, initial badge). `PUBLIC_MEDIA_BASE_URL` (https) is the single seam to light images up after separate authorization of storage; it is unset.
- No upload endpoint, no paid infrastructure, no provider activation.

## 4. Public profile fields
Business name, category, description, locations, website: existing BDPN fields. New, optional and business-controlled, stored in ONE new table `business_profile_revision_presentation` (migration 0134), part of the digest-bound review and frozen once submitted: logo and cover reference, weekly hours, social links (host-bound per platform), explicitly published contact (email, E.164 phone), and "show my programme". Digest is unchanged for every profile without these fields (published vectors still pass).

## 5. Loyalty card integration
Eight programme definitions reconciled to the canonical registry LP-01..LP-08 (LP-01..LP-07 available, LP-08 `NEEDS_ITEM_LEVEL_EVIDENCE`). Five starter looks per type (40 total) in `card-design-starters.ts`, validated by the existing card-design module and applied through the existing `LoyaltyCardDesignService` (`POST /loyalty-card-designs/programmes/:id/from-starter`, `GET /loyalty-card-designs/starters`); the existing designer gets a picker. Public programme card = the active programme's terms at zero progress plus the published design's colours/marketing text; no balance, account, QR or asset id. LP-07 rewards discovery untouched. `CARD_DESIGNS_ENABLED` stays off; designs (migration 0123) are read only when the flag is on and the table exists.

## 6. Defect found and fixed during screenshots
`/b/<handle>` was not on the middleware public-path list, so signed-out visitors were redirected to sign-in (the unit tests could not see this). Fixed with a regression test.

## 7. Open Owner decisions
Verification mechanism (section 1); authorization of a media storage provider; real support URLs (A12); native review of es/fr/ar copy (machine translated, not reviewed); whether starter looks need brand review.
