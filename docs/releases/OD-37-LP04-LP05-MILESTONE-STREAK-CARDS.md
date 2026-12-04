# OD-37 block 3 — LP-04 milestone / LP-05 streak customer cards

Both programmes now render on the existing shared card face (`LoyaltyCardFace`) from the published design, replacing the plain progress bars. Appearance only; rules, thresholds, counters and eligibility come from the authoritative programme card service (`programmeCardView`).

- `milestoneCardState()` / `streakCardState()` (shared-types): new / in_progress / reward_ready / redeemed, derived only from authoritative counters and earned entitlements.
- Milestones: one stamp per milestone (earned of total), the current value as the headline figure, the next milestone's reward, and the existing ladder list (Earned / Not yet).
- Streaks: one stamp per required period (day or week); thresholds above 20 fall back to a progress bar so the face never mis-scales. Grace-period note retained.
- No editing control on the customer cards (asserted in Playwright). Messages added in en/es/fr/ar (automated/AI-assisted translation only).

Verification: web tsc clean; Chromium component specs 136 pass (desktop+mobile, en/ar/es/fr); unit tests for both state helpers and message parity. Screenshots in `od37-milestone-streak-screenshots/` (en, ar). No QR, no business image delivery, no staging or deployment. Final visual acceptance remains with the Owner.
