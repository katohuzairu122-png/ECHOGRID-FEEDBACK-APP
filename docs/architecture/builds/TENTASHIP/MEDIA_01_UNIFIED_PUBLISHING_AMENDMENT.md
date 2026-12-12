# MEDIA-01 / MEDIA-01-UNIFIED — Unified publishing and content governance (architecture amendment)

**Status:** development and testing only. Branch `claude/media-01`. Nothing merged, no shared database migrated, nothing deployed, no production control changed. Migration `0162` has been applied to disposable local PostgreSQL only.
**Authority:** Owner directives "MEDIA-01 Authorized Publishing and Content Governance" and "MEDIA-01-UNIFIED" (2026-12-12). This document amends `NETWORK_01_OFFICIAL_PUBLISHING_FOUNDATION.md` (Owner Decision Required #1: author plus two approvers) and extends the COMMUNITY-SCREEN series. It does not rebuild Community.

## 1. Principles adopted (locked by the Owner)
1. One shared publishing foundation (validation, normalisation, rendering, hashtags, mentions, screening, lifecycle, reporting, moderation, audit) with **separate publisher identities**: platform official, business, customer. No third engine: the official path extends `network_posts` / `network_post_revisions`; business and customer keep their own tables and services.
2. Authorization to publish, content validation, policy compliance, eligibility, distribution, post-publication moderation and account enforcement are distinct concerns.
3. Compliant content from an eligible, authorised publisher is published directly. Only uncertain, suspicious, restricted or prohibited content needs a person.
4. Publication never grants immunity: published content stays reportable, restrictable, suspendable, removable and appealable.

## 2. Reconciliation (main `d713793f` plus open PRs #865 and #866, which do not touch publishing code)
| Area | State on main | Decision |
|---|---|---|
| Official posts (NETWORK-01) | Implemented. Author plus **two** distinct approvers enforced in service **and** triggers `network_post_guard`, `network_revision_guard`, `network_approval_guard`; plain text only; 2,000 chars (CHECK); no hashtags or mentions | **Amended (MEDIA-01A)** |
| Business posts | Implemented (BCOMM-03/04, COMMUNITY-SCREEN-01E direct publication behind `COMMUNITY_DIRECT_PUBLICATION_ENABLED`, closed on production), screening, notices, appeals, reports | Reused unchanged. See section 8 for what is deferred |
| Customer posts | Implemented (COM-LIVE-04..), **pre-moderation** (`pending`), own tables, reports, appeals | Unchanged here. Risk-based direct publication for customers is deferred (section 8) |
| Screening | `evaluateScreening` (business-specific: link host, daily cap, profile) plus stored policy and decisions | **Reused**: official screening reuses the same lexicon, spam and similarity helpers (now exported) and the active stored policy; it adds an official profile, not a new engine |
| Moderation, reports, appeals, notices, enforcement ledger | Implemented for business posts (`community_*`); official posts use suspend/lift/withdraw/pin | Reused. Official posts remain subject to the same moderator actions |
| RBAC | Code-owned platform permissions `network:author`, `network:moderate` (platform `admin` only) | **Added `network:publish_direct`** (same pattern) |
| Feature control | `NETWORK_FEED_ENABLED` gates all `/platform/network-moderation/*` routes | Unchanged; the new routes sit behind it (generic 404 when not exactly `"true"`) |
| Migrations | 0000 to 0161 on staging and production | **0162 added** |

## 3. MEDIA-01A — official direct publication (implemented, tested locally)
* **Permission:** `network:publish_direct`, code-owned, resolved per request from the database (impersonation refused). Held by platform `admin` only; not by `support`, `billing`, any business role, any customer or any cashier. No existing production role was granted anything; **no RBAC seed or database role data changed**. Open Owner decision D1: narrow it to named accounts.
* **Flow:** author saves a draft → `POST /platform/network-moderation/posts/:handle/publish` re-validates, runs the authoritative screening from server-read facts, and only on **PASS** (one transaction, row locks) submits, writes append-only evidence (`network_official_publications`), supersedes the previous live revision and publishes. `REVIEW_REQUIRED` submits the revision to the **existing two-approver queue**; `CORRECTION_REQUIRED` and `BLOCKED` change nothing; a screening that cannot complete is HTTP 503 and publishes nothing.
* **Narrow trigger amendment (migration 0162):** `network_post_guard` and `network_revision_guard` keep every old rule. One new branch: an **official** revision may go live without two approvers only when `decision_basis = 'official_direct'`, `decided_by IS NULL` and a `network_official_publications` row exists for that exact revision with outcome PASS, the same content digest, publisher = the post's author **and** the revision's creator. A new trigger on that table requires the publisher to hold the platform `admin` role, requires a submitted revision of an official post, and makes the table append-only (update, delete, truncate refused). Revision `title` joins the immutability list. Everything is `ENABLE ALWAYS`.
* **Edit, withdraw, archive, pin:** an edit is revision n+1; the old live revision is superseded only in the same transaction that makes the new one live, so a declined edit never replaces approved content. New state `archived` (reversible, unlike `withdrawn`). Restore needs the same evidence the guard re-checks. Moderator suspension and lift are unchanged.
* **Not changed:** business and customer flows, the business direct-publication guard branch, the approval guard, never-delete rules.

## 4. MEDIA-01C/E — content format, hashtags, mentions (implemented for official posts)
* One shared module `packages/shared-types/src/official-content.ts` (parser, validator, screening) used by the API, the editor preview and the Feed renderer. Stored as plain text; the format is a closed subset: `#`/`##` headings, `**bold**`, `*italic*`, `-` bullets, `1.` numbers, `>` quotation, `[label](https://…)`, bare https links, `#hashtag`, `@business-url-name`. `<` is rejected everywhere, so markup cannot be stored; the renderer builds React elements from the typed tree and never injects HTML. Legacy plain text parses as ordinary paragraphs.
* **Limit 4,000 characters** (editor counter, zod bound, shared validator, DB CHECK `network_rev_body_length`; parity tests). Title up to 120. Business posts keep 2,000 in their own service.
* **Hashtags:** Unicode letters, marks, digits, underscore; NFC plus lower-case normalisation and de-duplication; at most 10 distinct, at most 20 occurrences; density review; rendered as text, not links (no discovery index yet).
* **Mentions:** `@` plus a business **URL name (slug)** only. A mention must resolve to a business with a **published** profile and active status, otherwise CORRECTION_REQUIRED. At most 5. Customers and internal ids can never be mentioned. In the Feed only currently published businesses become links (to `/b/:profileHandle`); otherwise the text stays plain. **No mention notification is sent** (no flooding vector exists).

## 5. MEDIA-01D — screening outcomes (official profile)
PASS, CORRECTION_REQUIRED, REVIEW_REQUIRED, BLOCKED, SCREENING_UNAVAILABLE. Promotional wording, ordinary hashtags and the supported formatting are not findings. Findings: structure and size; e-mail and phone (privacy); unresolved mentions; exact duplicates of recent official posts (correction) and near duplicates (review); fraud and misleading-claim lexicon (review); threats and illegal-goods lexicon (block); raw-IP links (block); look-alike and shortened links (review); spam heuristics tuned for long official text (review); languages without lexicon coverage (review, safe failure). Findings are stable codes, never post text. This is guidance and a safe gate, not legal or safety certification.

## 6. Lifecycle mapping (reuse, no duplicate states)
DRAFT = revision draft; SCREENING = transient inside the publish call; CORRECTION_REQUIRED = draft plus findings; PENDING_REVIEW = revision submitted; PUBLISHED = post published; RESTRICTED/SUSPENDED = post suspended; REJECTED = revision rejected; WITHDRAWN = withdrawn; ARCHIVED = **new** `archived`; EXPIRED = derived (`expires_at`). The workspace shows a derived `displayStatus` and never reports success for a draft or pending revision.

## 7. Design register (Owner mock-up, mobile)
Create Post: Post as (identity), Category, Post Title (0/120), Content with toolbar (0/4,000), Add Media (JPG, PNG, WEBP, MP4), Hashtags chips, Mention chips, Audience and Visibility (Public, Members only, My business customers), optional Schedule, Publishing Guidelines, Save Draft and Publish. **Implemented now:** identity, title, toolbar editor, counters, detected hashtag and mention chips, live preview, guidelines text via findings, Save Draft, Publish, honest status. **Designed, switched off, labelled in the UI:** media (images need the business asset pipeline; **video is limited to 10-second clips**, a separately controlled capability, costs are an Owner decision), scheduling, audience targeting beyond existing Feed visibility, category. None is faked.

## 8. Scope deliberately not changed in this PR (stacked follow-ups; none authorised or started)
* **MEDIA-02 business**: hashtags for business posts, categories, product and offer fields, delegated marketing roles and rate limits. Needs a changed screening message (`businessCommunity` namespace, 12-locale drafts) and is a live-flow policy change.
* **MEDIA-03 customer**: replacing customer pre-moderation by risk-based direct publication, customer hashtags in screening. Touches live Community controls and customer privacy rules; needs the Owner's eligibility and rate-limit parameters.
* **MEDIA-04 media**: video (10-second clips), storage quotas, malware scanning and cost approval.
* **Rescreening of published content and automated enforcement** build on the existing report, appeal and ledger services and are not added here.

## 9. Activation and rollback
* Requires, in order and each by explicit Owner instruction: merge; staging migration `MIGRATE_STAGING`; staging deploy; staging verification; production restore point; production migration; production deploy. `NETWORK_FEED_ENABLED` is already `"true"` on production, so the new official routes become reachable for platform admins **at deploy**; direct publication needs no extra switch. **Owner must confirm D1 before production deploy** (see below).
* Rollback: migration 0162 is additive except the widened CHECKs and replaced trigger bodies. To roll back code, redeploy the previous worker (old code ignores the new column, table and state). Database objects stay in place (append-only evidence must not be dropped); restoring the 0160 trigger bodies is a new forward migration, never an edit of 0162.

## 10. Owner decisions still required
D1 Who holds `network:publish_direct` (all platform admins today, or named accounts, or a grant table). D2 Approve mention scope (business URL names only). D3 Approve official limits (10 hashtags, 5 mentions, 5 links, 4,000 characters). D4 Media, video cost and storage quotas. D5 Customer direct-publication parameters (MEDIA-03). D6 Whether hashtags become searchable (discovery index).
