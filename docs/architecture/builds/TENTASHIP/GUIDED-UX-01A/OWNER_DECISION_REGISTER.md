# GUIDED-UX-01A — Owner decision register

Open until the Owner answers. Recommendations are engineering defaults, not decisions. Status words are strict; nothing here is accepted.

| ID | Decision | Recommendation | Blocks |
|---|---|---|---|
| D1 | Feature-local hamburger: contextual action icon opening the feature's own section list (same registry), versus reusing the existing Menu trigger | Contextual icon scoped to the feature; link to full Menu; never a second registry | UX-01B |
| D2 | Sheet versus dialog breakpoint | Sheet below 640 px, dialog from 640 px | UX-01B, C |
| D3 | Tabs and the feature icon on the same page | Tabs on wide screens, icon on narrow screens only | UX-01B |
| D4 | Desktop dialog width | About 40rem | UX-01C |
| D5 | Draft expiry | 30 days after last edit | UX-01D |
| D6 | Reminders for unfinished registration (external message to someone not yet a member) | Not in v1; same-tab resume only; optional single opt-in reminder after email verification later | UX-01D, G |
| D7 | External reminder channels (email, SMS) | In-app only first; external behind opt-in and a separate approval | UX-01D |
| D8 | Cross-feature index table versus extending each feature's draft | Thin index table plus pointers, after a read-only list ships first | UX-01D |
| D9 | Migration approval (staging first, then production) for the index table | Approve at UX-01D phase 2 only | UX-01D |
| D10 | Reminder timings (24 h first, 72 h minimum interval) | Adopt package defaults, configurable | UX-01D |
| D11 | Feedback forms need a server draft | Yes; decide schema (draft version) at UX-01E | UX-01E |
| D12 | Starter loyalty programme parameters and cost-acceptance wording | RESOLVED 2026-12-27 (Owner, TENTASHIP D12 IMPLEMENTATION AUTHORIZATION): 1 point per currency unit; reward threshold 100 points; reward type and value set by the merchant; every parameter editable before activation; programme creation free; rewards funded entirely by the issuing merchant; no automatic cash value or cross-business redemption; explicit merchant acceptance before activation, approved wording `STARTER_COST_ACCEPTANCE_WORDING` (`packages/shared-types/src/starter-loyalty.ts`, version `tentaship-starter-cost-acceptance-v1`). Implemented as Tentaship Starter Loyalty (`/dashboard/loyalty/starter`, `POST /loyalty/starter`). Status: implemented and tested locally; not merged, deployed, activated or accepted. | UX-01F |
| D13 | Business registration fields beyond what the API accepts today (category, location) | Add only where API and legal already support them | UX-01G |
| D14 | Product and service workflow | Out of scope for this repository; handled in the partner-commerce architecture | none |
| D15 | Order of adoption after the survey wizard | Business post, then communications, then profile, then loyalty | UX-01C onward |
| D16 | New guided-flow flags `GUIDED_DRAFTS_ENABLED`, `GUIDED_REMINDERS_INAPP_ENABLED`, `GUIDED_REMINDERS_EXTERNAL_ENABLED` | Approve names; default closed | UX-01D |

## Standing constraints (not decisions)
No public onboarding, real financial activity or external publication is authorized. Migrations, staging or production deployment, flag activation and merges need the Owner's explicit instruction. Account login is excluded. TCDC, Project Zero, ACG and JARVIS are never modified.

## Evidence gaps to close at block start (U items)
Whether `template-starter.tsx` creates a disabled draft; exact permissions for survey creation; feedback preview presence; business registration category and location fields; erased-customer cleanup path for new rows; which browser specs cover each workflow end to end.
