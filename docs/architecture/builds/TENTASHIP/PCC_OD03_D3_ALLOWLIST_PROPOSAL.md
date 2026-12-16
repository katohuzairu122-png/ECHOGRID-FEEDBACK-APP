# PCC-OD-03 D-3: key-level runtime-write allow-list PROPOSAL

Status: PROPOSAL for Owner approval. Nothing here is implemented, enabled or activated. `RUNTIME_WRITE_ALLOW_LIST` in `apps/api/src/platform/config-registry.ts` stays EMPTY and no runtime write exists until the Owner approves individual keys below. Category approval never activates a feature.

## 1. Category-to-key recovery (from `CONTROL_KEYS`, 63 keys)

| Owner category | Registry keys found | Current class | Proposal |
|---|---|---|---|
| Registration | none (`CUSTOMER_EMAIL_AUTH_ENABLED`, `CUSTOMER_LEGACY_UPGRADE_ENABLED`, `CUSTOMER_RECOVERY_ENABLED` are identity paths) | DEPLOYMENT_ONLY | Not eligible: they gate authentication. No key proposed |
| Maintenance mode | none exists | n/a | Would need a NEW key and a reader; separate build, not proposed now |
| Customer messaging | `COMMUNICATIONS_ENABLED` | OWNER_APPROVAL | Keep Owner-approval; not proposed |
| Community participation | `COMMUNITY_INTERACTIONS_ENABLED`, `COMMUNITY_REVIEWS_ENABLED`, `COMMUNITY_CUSTOMER_FOLLOWING_ENABLED`, `COMMUNITY_MEMBERSHIP_JOIN_ENABLED`, `COMMUNITY_MEMBERSHIP_REJOIN_ENABLED`, `COMMUNITY_MEMBERSHIP_RESTORE_ENABLED`, `COMMUNITY_MEMBERSHIP_CLEARANCE_ENABLED`, `COMMUNITY_PROFILES_DISCOVERY_ENABLED`, `COMMUNITY_PLATFORM_FEEDBACK_ENABLED` | READ_ONLY | Candidates (see section 2) |
| Business Network | `NETWORK_BUSINESS_PUBLISHING_ENABLED`, `NETWORK_BUSINESS_DISTRIBUTION_ENABLED`, `NETWORK_FEED_ENABLED` | OWNER_APPROVAL | Not proposed; Owner-approval keys stay deployment-governed |
| Commercial catalogue | `B2B_CATALOGUE_ENABLED`, `B2B_INQUIRIES_ENABLED`, `CARD_DESIGNS_ENABLED` | READ_ONLY | Candidates (B2B pair only) |
| Research participation | `B2B_RESEARCH_PUBLICATION_ENABLED` | OWNER_APPROVAL | Not proposed |
| Notifications | none distinct from `COMMUNICATIONS_ENABLED` | n/a | No key proposed |
| Language availability | none (locale availability lives in the shared locale registry, a code artefact, not a control) | n/a | Not a control; no key proposed |
| Media publishing | `COMMUNITY_POST_IMAGES_ENABLED`, `COMMUNITY_CUSTOMER_MEDIA_ENABLED`, `NETWORK_OFFICIAL_ATTACHMENTS_ENABLED`, `NETWORK_OFFICIAL_MEDIA_PREFLIGHT_ENABLED` | READ_ONLY / OWNER | Candidates: the two COMMUNITY media keys only |
| Emergency restrictions | none exists (a kill-switch would be a NEW, restrict-only key) | n/a | Separate build: a key that may only be turned OFF at runtime |

Finding: five of the eleven categories have no existing key. They would need new, narrowly scoped keys, which is a design decision and a code change, not a registry edit.

## 2. Proposed first allow-list (for Owner selection, key by key)

All are "may be switched OFF or back ON by an authorised role"; none grants a new capability by itself because each is already gated by consent, screening and moderation.

| Key | Direction allowed | Class if approved | Required role (proposed) |
|---|---|---|---|
| `COMMUNITY_INTERACTIONS_ENABLED` | on/off | OPERATIONAL | platform administrator with `config:write` |
| `COMMUNITY_REVIEWS_ENABLED` | on/off | OPERATIONAL | same |
| `COMMUNITY_CUSTOMER_FOLLOWING_ENABLED` | on/off | OPERATIONAL | same |
| `COMMUNITY_POST_IMAGES_ENABLED` | on/off | OPERATIONAL | same |
| `COMMUNITY_CUSTOMER_MEDIA_ENABLED` | on/off | OPERATIONAL | same |
| `B2B_INQUIRIES_ENABLED` | on/off | OPERATIONAL | same |
| `B2B_CATALOGUE_ENABLED` | on/off | OPERATIONAL | same |

Never eligible (PROHIBITED_RUNTIME_WRITE): credentials, signing keys, financial and reward rules, security boundaries (`PLATFORM_IMPERSONATION_ENABLED`, `COMMUNITY_SCREENING_ENABLED`, `ENTITLEMENT_ENFORCEMENT_ENABLED`), database settings, legal acceptance (`LEGAL_ACCEPTANCE_ENABLED`, `BUSINESS_AGREEMENT_ENABLED`, `PRIVACY_CENTER_ENABLED`), `TENTASHIP_*` and every OWNER_APPROVAL key.

## 2A. Per-key assessment (PCC-OD04-C, 2026-12-16)

Recovered from `CONTROL_KEYS`, the readers under `apps/api/src` and the committed `apps/api/wrangler.toml`. **Common facts for all seven keys:**
- Permissible values: the strings `"true"` (on) or anything else, including absent (off). Every reader compares exactly to `"true"`. A runtime override would store a boolean only (`evaluateConfigChange` refuses non-boolean).
- Current value: **none of the seven is set in the committed `wrangler.toml`, so the repository default is OFF.** The live staging and production values are UNKNOWN: they are set in the Cloudflare environments and were not inspected in this task (an E-3 read-only inspection would be needed). Do not assume off in production.
- Authority today: deployment configuration (Cloudflare variables), changed by a deployment under Owner authorization. Authority if approved: platform administrator holding the proposed `config:write` permission, with re-authentication and audit (preconditions 1 to 7 in section 3). No runtime write path exists, so nothing here is usable yet.
- Ceiling rule (precondition 6): an override may switch a feature OFF freely, but may switch it ON only where the deployment default permits it. Otherwise an administrator could activate a feature the Owner has not activated.
- The allow-list stays EMPTY. Approval of a key below does not activate anything.

| Key | What it gates (reader) | Security and privacy implications | Activation consequence if turned ON | Consequence if turned OFF |
|---|---|---|---|---|
| `COMMUNITY_INTERACTIONS_ENABLED` | Community reactions and comments (`community-interactions.routes.ts`, social-controls area `interactions`, also gates feed content) | Enables user-generated content; screening (`COMMUNITY_SCREENING_ENABLED`) and moderation must be on first. That screening key is itself never writable | Customers can interact on posts; moderation load starts | Interaction routes and feed entries hidden; stored rows kept |
| `COMMUNITY_REVIEWS_ENABLED` | Customer reviews and business responses (`community-reviews.routes.ts`, `community-review-responses.routes.ts`) | Public opinion about named businesses; defamation and retaliation risk; needs moderation and the review policy | Reviews and responses accepted and shown | Reviews not accepted or shown; stored rows kept |
| `COMMUNITY_CUSTOMER_FOLLOWING_ENABLED` | Customer-to-customer following (`community-social-controls.ts`, area `customer_following`) | Reveals relationships between customers; depends on consent and block rules | Follow graph becomes live | Follow actions refused; existing follows kept but inert |
| `COMMUNITY_POST_IMAGES_ENABLED` | Images on posts (`network-flag.ts` `isPostImagesEnabled`) | Image upload risk: unsafe content, personal data in images, storage cost; requires media screening | Image handles appear in the Feed and the image route works | No `imageHandle` in the Feed, no image route; text posts unaffected; stored objects untouched |
| `COMMUNITY_CUSTOMER_MEDIA_ENABLED` | Customer media submission (`community-customer-media.routes.ts`) | Same as images plus user-submitted media about businesses; moderation queue required | Customers can submit media for review | Submission refused; queue and rows kept |
| `B2B_INQUIRIES_ENABLED` | Business-to-business inquiries (`b2b-engagement-policy.ts` `inquiriesEnabled`) | Business contact between parties; abuse and spam risk; commercial-block rules apply | Partners can send inquiries | Inquiry creation refused; history kept |
| `B2B_CATALOGUE_ENABLED` | Commercial listings (`b2b-catalogue.service.ts` `requireCatalogueEnabled`, answers 404 when off) | Publishes commercial offers to partners; entitlement (Growth and above) still applies | Listings become reachable | Routes answer a generic 404; stored listings kept |

Observations for the Owner:
1. Five of the seven keys (`COMMUNITY_*`) publish user-generated content. Their safe use depends on screening and moderation being enabled, and those controls stay non-writable. Recommended first approval, if any: the two B2B keys, then `COMMUNITY_POST_IMAGES_ENABLED` and `COMMUNITY_CUSTOMER_MEDIA_ENABLED` as restrict-only (OFF direction only), which is the lowest-risk use (a kill switch).
2. Recommended direction policy: allow OFF at any time by a `config:write` holder; allow ON only with the ceiling rule and a recorded reason.
3. No key was added to the allow-list, no code or migration changed, and nothing was activated.

## 3. Preconditions before any runtime write is built (all mandatory)

1. Permission: a dedicated `config:write` platform permission, server-checked, re-authentication proof, never inferred from role names.
2. Audit: an append-only `audit_log` entry with key, old value, new value, actor, reason, request id; no value of any secret.
3. Validation: key must be in the allow-list; value must be boolean; keys outside the list return 403 without any read of their value.
4. Concurrency: optimistic version on the override row (compare-and-set); conflicting writer receives 409.
5. Rollback: every override is a row that can be deleted to restore the deployed default; a documented one-step revert and a test that proves it.
6. Fail-closed: an override may only be applied if the deployment default permits it to exist; the environment value remains the ceiling for switching something ON (an override can never enable a feature the deployment disabled).
7. Storage: a new table, therefore a migration under `docs/MIGRATION-GOVERNANCE.md` and the Owner's separate authorization.

## 4. Staff email invitations and role expiry (D-2, separate controlled extensions)

Design only, not built: (a) invitation record with hashed single-use token, 72-hour expiry, role pre-bound, accepted only by the invited verified email, audit on issue/accept/revoke; (b) `expires_at` on `platform_staff_grants` honoured on every request, with an expiry sweep that revokes (never deletes) and writes audit. Both need a migration (after 0176) and Owner authorization.

## 5. Owner decisions requested

Approve, amend or reject each key in section 2; decide whether to commission new keys for maintenance mode and emergency restriction (restrict-only); confirm the `config:write` permission name.
