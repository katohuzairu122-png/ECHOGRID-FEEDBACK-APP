# PCC-18E — Human screen-reader acceptance checklist

Purpose: record what automated scans cannot prove. Nothing below is verified until a named person completes it with a real screen reader. No result is claimed in this file; every row starts NOT RUN.

Automated evidence already in the repository (not a substitute): `apps/web/e2e/platform-console.spec.ts` runs axe-core (WCAG 2.0/2.1/2.2 A and AA, including colour contrast and target size) in Chromium against every console page in Day and Night, keyboard Tab order with visible focus, RTL (ar, ur), phone width and 320 to 1920 px responsive checks. It cannot judge whether announcements are understandable.

Pairs to test: NVDA + Firefox (Windows), VoiceOver + Safari (macOS and iOS), TalkBack + Chrome (Android). Pages: `/platform` and each department overview, `/platform/staff`, `/platform/configuration` (control catalogue table), customer and business directories, the cashier card (CASHIER-CX-02).

| # | Check | Expected | Result | Tester / date |
|---|---|---|---|---|
| 1 | Skip link is the first stop and moves focus to main content | announced "skip to content", focus lands on the page heading region | NOT RUN | |
| 2 | Page title heading is announced first; one level-1 heading | h1 then h2 per section, no skipped level | NOT RUN | |
| 3 | Staff directory: each person announced as a heading with role, status, owner mark, permissions, last sign-in | readable in order; permission keys read acceptably | NOT RUN | |
| 4 | Staff list name is understandable | list is named by the workspace title | NOT RUN | |
| 5 | Control catalogue table: caption, column headers, row headers | cell announces control name + column; "not permitted" read per row | NOT RUN | |
| 6 | Scrollable table region reachable by keyboard, named | focus ring visible; arrow keys scroll | NOT RUN | |
| 7 | Unavailable state (API refused) announced | status message read without moving focus | NOT RUN | |
| 8 | Day and Night modes keep focus ring and text readable | no information lost by colour alone | NOT RUN | |
| 9 | Arabic and Urdu (RTL): reading order, punctuation, mixed LTR keys | control keys read left-to-right inside RTL text | NOT RUN | |
| 10 | Phone width, zoom 200 percent and 400 percent reflow | no horizontal page scroll, no lost content | NOT RUN | |
| 11 | Cashier card: customer identified, preview amounts, CONFIRM and CANCEL announced; scanner stops | state changes announced; focus management sensible | NOT RUN | |
| 12 | Machine-drafted locales: spot-check message intelligibility | not claimed as human-reviewed translation | NOT RUN | |

Rule: do not record a row as passed without the tester, device, screen reader, browser and date.
