# OD-37 block 4 — LP-06 off-peak / LP-07 missions customer cards

Both programmes now render on the existing shared card face (`LoyaltyCardFace`) from the published design. Appearance only; rules, windows, targets, counters and eligibility come from the authoritative programme card service (`programmeCardView`).

- `missionsCardState()` / `offpeakCardState()` (shared-types).
- Missions: one stamp per mission (completed of total) with a state of new / in progress / reward ready / redeemed (all completed, nothing waiting); expired missions never count as progress. The per-mission progress bars, reward and end date remain below the card.
- Off-peak: earning is time-window based and has no per-customer progress, so the face renders no progress indicator (`hideProgress`) and has two honest states only: active, and reward ready when an earned reward waits. The windows list and end date remain below the card.
- `LoyaltyCardFace`: long headline figures (over 14 characters) use a smaller size, which also slightly reduces the milestone "N visits so far" figure introduced in block 3.
- No editing controls on the customer cards (asserted in Playwright). Messages in en/es/fr/ar (automated/AI-assisted translation only).

Verification: web tsc clean; full web vitest 243 files / 1938 tests pass; Chromium component specs 168 pass in the full run, and 128 LP specs re-run after the final figure-size change pass. Screenshots in `od37-offpeak-missions-screenshots/` (en, ar). No QR, no business image delivery, no staging or deployment. Final visual acceptance remains with the Owner.
