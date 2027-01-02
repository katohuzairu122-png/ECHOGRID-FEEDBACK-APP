# Staging synthetic businesses: Owner runbook (TSL-B2B-RECON-04, Block 05)

Reuses the approved runbook in `B2B_EXT_12_STAGING_READINESS.md` section 7 and the ACTIVATION-01 sequence. Staging only. No production step. No payment details are entered, no paid subscription is created, no charge is incurred, mailbox verification is never bypassed and no verification record is written by anyone except the platform's own verification workflow. The assistant cannot do these steps: staging sign-up needs a mailbox the Owner controls and a staging platform-admin session, and direct SQL seeding is prohibited.

## Preconditions (each is an Owner gate; status on 2027-01-02)
| # | Precondition | Status |
|---|---|---|
| P1 | PR 1101 merged and `deploy-staging` approved, so the eight routes, corrections and the terms-activation control are live | Pending (Owner) |
| P2 | Terms text approved (10 decisions, `B2B_TERMS_V02_DECISION_REGISTER.md`) and entered as a version | Pending (Owner, counsel) |
| P3 | Two platform administrators on staging (author and a DIFFERENT reviewer) | Unknown: confirm on staging |
| P4 | Two mailboxes you control (for example `name+a@` and `name+b@` on one address) | Yours |

## Steps (two businesses, A and B). Use letters-only names, a category, a website and a London location.
1. **Register (mailbox-verified).** On the staging web address, sign up as a business owner with mailbox A. Open the verification email, click the link, sign in. Repeat for B with mailbox B (use a separate browser profile).
2. **Create the business.** Create it on the first-run screen, complete the public profile and submit it. A platform admin approves both profiles (Platform Console, profile review).
3. **Verification.** Each owner opens Business Network, Network Settings, then the verification step and submits the evidence requested. A platform staff member reviews each in the existing Business Verifications queue and approves. Nothing is automatic.
4. **Eligible commercial entitlement.** Commercial features need Growth or higher for BOTH businesses (decision D-04). Use the product's own Growth trial if the staging billing screen offers one (a valid unexpired trial carries the Growth entitlements under the 2026-12-05 ruling). Do not enter card details. If no trial is offered, you authorise a plan assignment through the existing administrator path; the assistant will not change plans, pricing or entitlement policy.
5. **Terms (one platform admin flow, then each business).** Admin 1 enters the approved text as a draft, submits it; Admin 2 (different person) reviews and approves; then, with `B2B_TERMS_ACTIVATION_ENABLED` open on staging (Block 03), Admin 1 or 2 activates it with the digest confirmation (Platform Console, Business Network, Terms). Each owner then accepts the exact active version under Network Settings. The receipt reference appears on screen.
6. **Enrolment.** A platform admin enrols each business (Platform Console, Business Network, Enrolments) within 24 hours of acceptance. Unverified businesses are refused.
7. **Discovery and listing.** Each owner opts in to discovery, creates a commercial profile and one listing (My Listings), submits it; a platform admin approves it (Catalogue review); it appears under Materials & Procurement for the other business.
8. **Tell the assistant** when steps 1 to 7 are done and give the two business handles (not passwords). The assistant then runs the consolidated acceptance read-only where it can, and records what it observes; journeys that need your sessions (sign-in) are done by you with the checklist in the register.

## Stop conditions
A refused step (verification, entitlement, terms) is a correct fail-closed result, not a defect to bypass. Report the exact refusal message to the assistant. Never share a password or a mailbox link in chat.
