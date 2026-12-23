# TCSA grants and MEDIA-01 audiences: PROPOSAL (not an approval)

SUPERSEDED by `TCSA_09_GRANTS_AUDIENCES_AND_MEDIA01.md` (Owner directive TCSA-09 supplied the allowances and the audience rules). Historical text follows.

Status: proposal for the Owner. Nothing here is implemented, approved, deployed or activated. `APPROVED_COMMERCIAL_GRANTS` stays EMPTY and the community, network and public audiences stay `pending_review` until the Owner decides.

## 1. Commercial grants (Owner fills the values; none are invented here)

A grant is one entry in `apps/api/src/entitlements/tcsa-grants.ts`: a `planId` (from `billing/subscription-catalog.ts`), the capabilities that plan may use, and an explicit numeric monthly limit per capability. A missing grant or limit refuses the capability, so the safe default is "no grant".

| Plan | survey_publish | campaign_publish | campaign_trial | referral_ticket | product_promotion | combined_campaign | usage_expansion |
|---|---|---|---|---|---|---|---|
| starter | OWNER TO DECIDE | OWNER TO DECIDE | n/a | n/a | n/a | n/a | n/a |
| growth (proposed primary package) | OWNER TO DECIDE | OWNER TO DECIDE | OWNER TO DECIDE | OWNER TO DECIDE | OWNER TO DECIDE | OWNER TO DECIDE | OWNER TO DECIDE |
| business | OWNER TO DECIDE | OWNER TO DECIDE | OWNER TO DECIDE | OWNER TO DECIDE | OWNER TO DECIDE | OWNER TO DECIDE | OWNER TO DECIDE |
| enterprise | OWNER TO DECIDE | OWNER TO DECIDE | OWNER TO DECIDE | OWNER TO DECIDE | OWNER TO DECIDE | OWNER TO DECIDE | OWNER TO DECIDE |

Decision notes (technical facts, not commercial terms):
- Limits are counted per billing period and metered atomically at publication, so a limit is a hard cap per month.
- `product_promotion` meters publication of a product promotion; units sold are bounded by each campaign's own quantity, not by this limit.
- `APPROVED_PLAN_ENTITLEMENTS` currently lists starter, growth and business as approved loyalty plans; free and enterprise are refused regardless of a grant until they are approved there too.
- Approval = adding the entries, updating the pinning test, and a release. Customers are free to register; businesses fund 100% of rewards; Tentaship assumes no reward liability (unchanged).

Recommended process: the Owner returns the filled table; the change is one small PR (entries plus test), then the governed activation steps (migrations 0195-0200, `TCSA_COMMERCIAL_ENABLED`).

## 2. MEDIA-01 audiences (community, network, public)

Recommendation: route them through the existing MEDIA-01 screening and independent two-approver path, not the owner-direct path.

Why:
- Owner-direct publication (MEDIA-01-RBAC-01) is reserved for the verified platform owner and explicitly delegated publishers publishing OFFICIAL content. A business's commercial campaign is business content with a separate publisher identity and must not borrow official authority.
- The two-approver path already exists, is auditable and keeps the administrator, support and billing roles unable to publish.
- A merchant-funded offer shown beyond its own members affects consent and consumer-protection exposure, so it should pass screening first.

Proposed behaviour (to build only after approval):
1. A TCSA publication for these audiences stays `pending_review` and creates a MEDIA-01 review item referencing the immutable publication (no copy of terms).
2. Release needs a screening PASS plus two independent approvers (neither is the publisher); evidence is append-only.
3. Release flips status to `active` only; terms stay immutable. Customer visibility for non-member audiences also requires the customer's consent and eligibility rules the Owner defines (open decision).
4. Behind its own control, off by default (name proposed: `TCSA_EXTENDED_AUDIENCES_ENABLED`), separate from `NETWORK_FEED_ENABLED` and `TCSA_COMMERCIAL_ENABLED`.

Open Owner decisions: approver roles and count; consent basis for non-member audiences; whether `public` is allowed at all; whether a closed publication can be re-released.
