# TSH-REDESIGN-01 — execution-order and dependency assessment

Status: ASSESSMENT ONLY (PCC-OD-03 final-completion directive). Nothing here is implemented, migrated, merged or activated. No requirement is invented: the 14 blocks and their scope are exactly those recorded for TSH-OD-01 in `FOLLOW_UP_SCHEDULE.md`. Where the repository cannot answer a question, it is listed under "Owner decisions" instead of being assumed.

## 1. Verified starting point (repository, main at the time of writing)

**Legacy prize-era surface (what R01 must contain).**
- API: `apps/api/src/shuffle/` (campaign, participation, selection, drop-allocation, flag, gate), `qualification/`, `notifications/shuffle-notification-delivery.service.ts`, shuffle coupling in `governance/` and `fraud/`, `sponsors/sponsor-permissions.ts`, `customer-data/customer-data-inventory.ts`.
- Routes: `/platform/shuffle` (TSH-03), `/platform/shuffle-drops` (TSH-04, shared with TentaDrops), governance fraud/dispute routes (TSH-08). Each answers a generic 404 unless its control is `true`.
- Tables (migrations 0097-0106): `qualification_referrals`, `shuffle_campaign_versions`, `shuffle_campaigns`, `shuffle_eligibility_snapshots`, `shuffle_allocation_events`, `shuffle_entries`, `shuffle_invitations`, `shuffle_invitation_events`, `shuffle_notification_intents`, `shuffle_selection_results`, `shuffle_drop_allocations`, `shuffle_notification_deliveries`.
- Web: platform console `app/platform/tentaship/campaigns*` (staff view only) and a "planned" tile on the landing page. **There is no customer or business Shuffle screen.** `shuffle-notification-delivery.service.ts` has no caller outside its own tests (verified by search).
- Controls: `TENTASHIP_SHUFFLE_ENABLED`, `TENTASHIP_DROPS_ENABLED`, `TENTASHIP_BADGES_ENABLED` are off by default and read-only in the PCC configuration registry.
- Shared with TentaDrops (must not be touched without an impact assessment): `shuffle_drop_allocations`, `shuffle-drop-link.routes.ts`, `drops/`, the fraud/near-duplicate and governance modules.

**Data that discovery can already use (verified in the schema).**

| Discovery need | Exists today | Gap |
|---|---|---|
| Business identity and description | `business_public_profiles` + revision translations (name, summary, description; reviewed and published only) | none |
| Business category | `businesses.category_id` + `business_category_translations`, `industry` text | taxonomy depth unknown |
| Business place | `business_profile_revision_locations` (country, city, region; street only by opt-in) | none |
| Customer follows a business | `network_follows`, `business_customer_memberships` | none |
| Customer follows a customer | `community_customer_follows` | not a discovery signal unless the Owner says so |
| B2B discovery | `b2b_partnerships`, `b2b_commercial_catalogue`, `b2b_inquiries`, `b2b_research` | none identified |
| Aggregated analytics, small-group suppression | existing analytics and the `SUPPRESSED_SMALL_GROUP` pattern (TDP-04) | none |
| Entitlements | `entitlements/` (plan features, enforcement, gate) | which existing feature key gates premium analytics is an Owner choice |
| **Customer location** | **absent** (`customers` has only `preferred_locale`) | needs a new, voluntary, manually entered field (R09) |
| **Customer interests** | **absent** | needs a new source and taxonomy (Owner decision) |

Not inspected: contents of the shared staging and production databases (whether any prize-era rows exist is UNKNOWN; the controls are off, so none is expected).

## 2. Dependency graph

```
R01 legacy inspection/containment ──┬─> R02 eligibility ──> R03 engine ──> R04 five modes ──┬─> R05 customer workspace ─┐
                                    │                                                       └─> R06 business workspace ─┤
R09 privacy + manual location ──────┘ (policy gates R02-R04)                                                              │
R10 legal reconciliation record  (gates R05/R06 copy and R14)                                                             v
R07 commercial (free basic, premium analytics via existing entitlements) ──> R08 KPIs ──────────────────────────> R11 PCC oversight
R12 localization  — per UI block, see below                                                               R13 acceptance ──> R14 release
```

Hard dependencies: R02 needs R01's containment and R09's data rules; R03 needs R02; R04 needs R03; R05 and R06 need R04; R08 needs R06 and R07; R11 needs R03-R08 data; R13 needs R05-R12; R14 needs R13, R01 containment and R10.

## 3. Recommended order (and where it departs from the listed order)

1. **R01** reconciliation: read-only inventory report, containment (the new discovery path gets its own control; legacy routes stay off and are verified unreachable), impact assessment for shared TentaDrops infrastructure. No destructive change.
2. **R09 and R10 before R02** (listed later): privacy and legal rules decide which data the engine may read, so they must be settled before the engine exists. R10 is a reconciliation record only; no certification is written.
3. **R02, R03, R04**, in that order, backend only, behind the new control.
4. **R05 and R06** together or in either order after R04.
5. **R07, R08** after R06.
6. **R11**, then **R13**, then **R14**.
7. **R12 is not a final block.** The repository's i18n gates (catalogue parity across 16 locales, batch-2 completeness, RTL checks) fail CI for any new UI string without translations. Each UI block (R05, R06, R11) must ship its keys in all active languages; R12 becomes the cross-cutting verification (RTL, Day/Night, all 16 languages in a real browser) before R13.

## 4. Migrations and Owner-gated actions per block (assessment, not a design)

| Block | Likely schema change | Owner gate |
|---|---|---|
| R01 | none (containment by controls and documentation) | none |
| R02 | none expected (reads existing data) | none |
| R03 | persistence for fair rotation and newcomer exposure (counters/seen-state) | migration + Neon-branch rehearsal + Owner authorization |
| R04 | none expected | none |
| R05 | possibly voluntary contact/join intent; manual location if R09 places it on the customer | migration as above |
| R06 | none expected (aggregates; small-group suppression reused) | none |
| R07 | none (existing entitlements only; no new products or prices) | Owner chooses the entitlement key |
| R08 | none expected | none |
| R09 | new customer manual-location (and interest) fields with consent and deletion coverage | migration + customer-data inventory + deletion path |
| R10-R14 | none | R14: activation is the Owner's alone |

Every shared-database migration follows the migration-governance runbook and the rehearsal pattern used for 0175/0176. Nothing in this assessment authorizes any of it.

## 5. Owner decisions needed before the affected block (nothing is assumed)

1. **Name.** The directive says "TentaShuffle"; `CLAUDE.md` says the standalone "Tenta" convention is abandoned and the approved feature name is **Tentaship Shuffle**. Proposed: new user-visible text and code use "Tentaship Shuffle"; confirm.
2. **Control.** Reuse `TENTASHIP_SHUFFLE_ENABLED` (which today guards prize-era routes) or add an independent discovery control. Proposed: a new independent control, so legacy paths stay closed regardless (R01, R14).
3. **Fate of prize-era tables and routes.** Proposed non-destructive default: retain read-only, keep routes closed, remove nothing until the Owner approves an archival plan.
4. **Customer location.** Manual entry only (per directive): fields, granularity (country/city), retention, deletion.
5. **Interests.** Source and taxonomy (reuse business categories, or a new voluntary list). No sensitive-category inference.
6. **Fair rotation and newcomer rule.** The definition (window, weights) is a product decision.
7. **Premium analytics gate.** Which existing entitlement key.
8. **Legal L-1 to L-6.** Needs the legal owner's text; no wording or certification will be produced by engineering.
9. **TentaDrops coupling.** Whether Shuffle stops feeding `shuffle_drop_allocations` (R01 impact assessment decides; TentaDrops obligations stay untouched).

## 6. Risks

- Turning on `TENTASHIP_SHUFFLE_ENABLED` today re-opens prize-era platform routes; containment (R01) must precede any activation.
- Customer location and interests are new personal data: consent, deletion (`customer-data-inventory`), export and sanction handling must be in scope of R09, not afterthoughts.
- Fair rotation can look arbitrary without an explanation surface; the directive's "randomness never decides prizes" implies no prize language remains in copy (R10/R12).
- The i18n gate makes late localization a CI blocker (section 3, point 7).

## 7. Verdict

The 14 blocks are executable in the order above with no external dependency except the Owner decisions in section 5 (decisions 1-3 before R01 starts; 4-5 before R09; 6 before R03; 7 before R07; 8 before R10). Nothing was built.
