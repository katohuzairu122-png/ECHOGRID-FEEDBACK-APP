# LP-VISUAL-01 — landing page visual implementation (evidence)

Scope: presentation layer only (existing Next.js landing route, components, design tokens, localisation). No new routes, API, database,
financial or loyalty logic. Commercial positioning unchanged (no public pricing, COM-ACQ-01).

## Design fidelity gate (honest status)
The approved mockup file and the Nectar / Blue Rewards / PAYBACK / Scene+ / Flybuy / yuu reference screenshots are **not present in the
repository, the connected Drive, or this session**. Pixel-level fidelity to them is therefore **NOT claimed**. The implementation follows the
structural characteristics the directive names (alternating image-and-text sections, product demonstrations, membership cards, journey, dashboard,
carousel, strong hierarchy, distinct calls to action). The Owner is asked to supply the mockup for a side-by-side comparison; deviations found
then will be corrected in a follow-up block.

## Before / after
`evidence/LP-VISUAL-01/before-*.jpg` (text-card grid) and `after-*.jpg`, `acq-*.jpg` (section at 360/390/768/1024/1440, light, dark),
`rtl-*.jpg` and `acq-1440-rtl.jpg` (Arabic, RTL).

## Visual asset register
| Asset | Origin / licence | Use |
|---|---|---|
| `cafe-hero.webp`, `industries.webp` | existing approved repository imagery (unchanged) | hero; industries |
| `photo-cafe/retail/fitness/hotel/salon/clinic.webp` | crops of existing `industries.webp` (300x600, 12-30 KB each) | acquisition scenes, network nodes |
| `photo-counter.webp` | crop of existing `cafe-hero.webp` (640x640, 36 KB) | cashier scene |
| Membership cards, programme preview, chat, reward stepper, cashier terminal, network graph, dashboard | original CSS/SVG/React illustrations, synthetic data, theme tokens | acquisition scenes |
No competitor logos or imagery, no third-party hotlinks, no empty or broken images (e2e asserts zero broken `<img>`). No new photography was
generated: only existing approved imagery is reused.

## Section -> visual
attract: discovery overlay on photograph with pulsing pin; retain: floating membership cards with animated progress; programmes: interactive
Points/Stamps/Tiers preview (ARIA tabs, arrow keys); relationships: consent-labelled message thread; rewards: example reward and redemption
stepper (illustration only; LP-07 stays deferred); cashier: terminal over counter photograph with scanning line, states that identification
alone does not record a purchase (CASH-02); network: node graph labelled "not actual partners"; insight: KPI tiles and animated bars labelled synthetic.

## Animation
Hero entrance and float (phone, QR stand), Ken Burns on photographs, floating cards, animated progress/stamps/tiers/bars, scroll reveal
(`reveal.tsx`, IntersectionObserver; content is fully visible without JS and for reduced motion), hover/focus states. CSS-only except the reveal.
All disabled under `prefers-reduced-motion`. No new dependency.

## Screenshot defects
- Next.js dev issue indicator: cause was the strict CSP applied in `next dev` (blocked React script evaluation and the HMR websocket). `next.config.ts` now
  adds `'unsafe-eval'` and local `ws:` only when `NODE_ENV !== 'production'`; the production policy string is unchanged. Console now reports no errors.
- Skip link: visually hidden (clip, 1px) until keyboard focus, then visible with outline; still the first focusable control and functional.
- New photographs added to the middleware public-asset allow-list (exact paths), with its test; without this they redirected to /login.

## Existing components reused
`LandingIcon`, `Logo`, landing palette variables, `landing-lp.module.css` section/heading/button classes, `react-qr-code`, `next/image`,
the existing carousel/journey/wallet/community components (untouched).

## Verification (local)
web `tsc --noEmit` clean; eslint clean on touched files; vitest landing, lib and middleware suites pass; `e2e/landing-live.spec.ts` 17/17
(overflow at 360/768/1440 light+dark, RTL, reduced motion, touch targets, no broken images, no console errors, skip link, programme tabs).
Known dev-only console notice: Next warns that a lazily loaded image "was detected as LCP" during scripted full-page scrolling; those images are
below the fold and the notice is an artefact of programmatic scrolling.

## LP-VISUAL-02 — animated walk-through (Owner request: animated visuals)
`live-demo.tsx` ("See it in motion", `#live-demo`): a looping five-step animation — card, QR scan, customer identified, purchase recorded **by the
business**, progress updated. Identification is shown as separate from the purchase (CASH-02). Synthetic, no API or data. Plays only while on
screen, has a Pause/Play control (WCAG 2.2.2), clickable steps, starts paused on the final state for `prefers-reduced-motion`, works in RTL.
`count-up.tsx` animates the at-a-glance figures on scroll (final value for server render and reduced motion).
Evidence: `evidence/LP-VISUAL-01/live-demo-steps-1440-dark.jpg`, `live-390-light-s2.jpg`, `live-1440-dark-rtl-s4.jpg`.
Tests: `live-demo.test.tsx` (3), `landing-live.spec.ts` autoplay/pause/step check.
