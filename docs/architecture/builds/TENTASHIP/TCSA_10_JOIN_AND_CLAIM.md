# TCSA-10 Customer join and claim of discovered offers

Status words (strict): implemented, tested. Not CI verified, merged, deployed or activated by this document.

## Purpose
A customer who chose to discover community or network offers (TCSA-09E) can join the business behind an offer and then claim it. Discovery stays read-only; joining and claiming are two explicit customer actions.

## Design
1. **Eligibility is discovery's own.** `TcsaService.offerBusiness(customerId, publicationId)` resolves the business only for an offer the customer could see in discovery (extended-audiences control on, the customer's own audience choice, active inside its window, business capability open, business not yet joined). Anything else is the generic 404. The business always comes from the stored publication, never from the client.
2. **Same consented join.** `POST /customer-tcsa/offers/:id/join` calls the existing `CustomerMembershipService.join`: literal `consentAccepted: true`, the JOIN_LOYALTY consent version, the programme disclosure digest while `LOYALTY_JOIN_DISCLOSURE_ENABLED` is on, and Starter capacity control. `GET /customer-tcsa/offers/:id/join-disclosure` serves the disclosure before consent.
3. **Attribution.** New onboarding source `network_offer` (migration 0202 widens `customer_onboarding_events_source_check`); `branch_id` and `cashier_user_id` stay NULL (never guessed); `reference` is the publication id. It is not recorded as a business invitation or a customer referral and awards nothing.
4. **Claim.** After joining, the customer is a member and sees the offer through their own offers; claiming uses the existing claim route and its existing rules. Members may now see and claim their own business's active community and network campaigns (previously business and segment audiences only). Segment rules are unchanged.
5. **UI.** The discovery panel on Loyalty > Offers shows a "Join to claim" control per offer: it loads the disclosure, requires the consent box (`JoinConsentField`, shared wording), joins, then points the customer to their offers. No new navigation.

## Not changed
No new table, no loyalty points, no notification, no Community publication, no marketing consent (external messages keep their own explicit consent), no pricing. Digital Commerce untouched.

## Owner gates
Migration 0202 (shared databases), deployment, and the controls `TCSA_COMMERCIAL_ENABLED` and `TCSA_EXTENDED_AUDIENCES_ENABLED` remain Owner-only. Onboarding analytics group by source, so a new `network_offer` bucket appears once used.

## Deferred
Browser acceptance; a one-tap "join and claim" (deliberately not built: consent first, claim separately); claim-time re-screening is not needed (screening happens at publication).
