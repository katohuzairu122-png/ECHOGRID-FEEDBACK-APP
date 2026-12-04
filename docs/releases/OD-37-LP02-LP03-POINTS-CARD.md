# OD-37 block 2 — LP-02 / LP-03 points customer card

Scope: Fixed points per purchase (LP-02) and Spend and earn (LP-03) share ONE customer points card on the existing shared card face (`LoyaltyCardFace`) and the existing card-design engine. Appearance is the business's published design; rules are not on the card.

- `pointsTarget()` / `pointsCardState()` (shared-types): next reward and state derived only from the authoritative balance, reward list, earned entitlements and redemption history. State is `reward_ready` as soon as the cheapest active reward is affordable.
- `PointsProgrammeCard` renders on the customer dashboard when the active programme view is `points`; the duplicate big-number line is then suppressed. No editing controls exist on the customer card (asserted in the Playwright spec).
- Five starter looks reused (progress bar variant); states new / earning / reward ready / redeemed.
- Messages added in en/es/fr/ar (`programme.points.*`; automated/AI-assisted translation only, no native certification).

Verification: web tsc clean; web vitest 243 files / 1931+ tests pass; Chromium component specs 104 pass (desktop+mobile, en/ar/es/fr). Screenshots: `od37-points-screenshots/` (en+ar). Not performed: staging, deployment, migration. Final visual acceptance remains with the Owner.

Not in this block: QR on the points card, business image delivery (needs the OD-34 public media route), LP-04..LP-07 cards.
