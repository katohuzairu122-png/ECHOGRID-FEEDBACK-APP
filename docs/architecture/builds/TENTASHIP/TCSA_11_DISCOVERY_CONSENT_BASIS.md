# TCSA-11 Consent basis for non-member discovery

Status words (strict): implemented, tested. Not CI verified, merged, deployed or activated.

## Purpose
Record the legal basis for showing a customer offers from businesses they have not joined (TCSA-09E discovery), using the platform's existing consent infrastructure, without creating marketing consent.

## Basis
- **In-app discovery** rests on the customer's own explicit, revocable opt-in per audience (community, network). Each choice writes a platform-level `consent_grants` row, purpose `offer_discovery` (new, migration 0203), scope `community` or `network`, `business_id` NULL, version `v1`, with its own idempotency key. Turning an audience off revokes the active row; turning it on again writes a NEW row (history is kept). Decided from the grants themselves, serialised per customer, so it is idempotent and self-healing.
- **Both the switch and its active grant are required** for an audience to be discoverable. A switch without a record shows nothing.
- **Not marketing consent.** `offer_discovery` is independent of `platform_marketing` and per-business `marketing`; it permits no email, SMS, push or other external message. Any external promotional communication to a non-member needs its own explicit consent (`platform_marketing` or the business's `marketing` consent for that channel), which this block does not add or imply. Nothing is sent today.
- **No business data is shared.** Discovery returns the offer and the business id only; the business learns nothing about the customer until the customer joins (TCSA-10).
- **History.** The Privacy Center history lists the decisions (category `discovery`, label "Offer discovery"); the switch itself stays on Loyalty > Offers.

## Changed
`consent_grants_purpose_check` widened (0203), `CONSENT_PURPOSES`, `TcsaService.setDiscoveryPreferences/discoverOffers`, `PrivacyCenterService` category, one string x 16 locales.

## Owner gates
Migration 0203 on shared databases, deployment, and both TCSA controls remain Owner-only. Wording/version of the discovery consent beyond `v1`, a withdrawal control inside the Privacy Center, and any external-communication gate are deferred until an external sender exists.
