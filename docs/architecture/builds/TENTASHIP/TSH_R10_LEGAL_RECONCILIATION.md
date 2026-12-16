# TSH-R10: legal reconciliation of L-1 to L-6 for the non-prize Shuffle discovery engine

Status: RECORD AND QUESTIONS FOR THE LEGAL OWNER. **No legal conclusion, classification, wording or approval is produced here.** Engineering supplies facts about what the software does; counsel decides what they mean. No draft was edited, published or approved, and the drafts under `docs/legal/tentaship/drafts/` remain "NOT LEGALLY APPROVED — NOT FOR PUBLICATION". Nothing in this record closes an obligation of Tentaship Drops, of prize-era Shuffle history, or of any other register item.

## 1. What changed (engineering facts, verified in the repository)
| Fact | Evidence |
|---|---|
| Discovery has no prize, draw, entry, winner, ticket, odds, reward or allocation of any kind | `src/shuffle-discovery/*`; ranking input has no commercial or reward field (tested); the feature never writes `shuffle_drop_allocations` (integration test) |
| Taking part costs the customer nothing and requires no purchase or payment | no payment code path; customer use needs only a signed-in customer account and optional preferences |
| Ranking cannot be paid for | no paid input exists; advanced results reuse the existing `analytics_advanced` entitlement for READING aggregate results only, not for visibility (Owner confirmation of the key reuse is still open) |
| Prize-era Shuffle routes now refuse state changes | `409 SHUFFLE_PRIZE_RETIRED` (R01); history rows preserved; the committed `wrangler.toml` still carries the prize-era controls as `"true"`, an Owner decision |
| New control is off | `TENTASHIP_SHUFFLE_DISCOVERY_ENABLED` absent from `wrangler.toml`; routes answer a generic 404 |

## 2. Personal data processed by discovery (for counsel and the privacy notice)
| Data | Subject | Source | Purpose in code | Retention in code | Rights path in code |
|---|---|---|---|---|---|
| Country, city, region (text, optional) | customer | typed by the customer; never read from a device; coordinates rejected | local and interest suggestions | until the customer changes or removes it; removed with the customer (cascade) | `GET/PUT/DELETE /customer-discovery/preferences` |
| Interest categories (max 12) | customer | chosen from the business category catalogue | interest suggestions | same | same |
| Exposure rows (customer, business, mode, position, shown time, opened time) | customer | generated when a suggestion is shown | rotation, no repeats, aggregate results | 90 days by design; the purge function exists but NO scheduler runs it yet | cleared by `DELETE /preferences`; no export builder exists |
| Participation record (status, disclosure version, consenting user, timestamps) | business and its consenting user | explicit opt-in with an acknowledgement | proof of consent; withdrawal | kept as history; audit-logged | `PUT/DELETE /business-discovery/participation` |
| Aggregate results | business | computed from exposures | reach, impressions, opens, follows | none stored; groups under 10 people are hidden | n/a |

Not done and not claimed: a privacy notice update; a retention schedule approved by the Owner; an account-export builder; the purge scheduler; a data-protection impact assessment; a legitimate-interest or consent basis decision; a processor or controller role decision for the business-side display.

## 3. Reassessment of L-1 to L-6 (questions only; each needs the legal owner)
| Item | Register meaning | Does the discovery engine change the question? | Question for counsel |
|---|---|---|---|
| L-1 operating jurisdictions | where the service may operate | The software does not restrict by jurisdiction; the country field is voluntary and is not used to block anyone | Which jurisdictions may see and use discovery, and does any need the feature withheld? |
| L-2 Shuffle classification (promotional competition, lottery, gambling) | classification of a prize draw | The engineering facts in section 1 describe a feature without a prize, draw or entry. The prize-era Shuffle that did have those concepts is retired for new activity but its history, and Tentaship Drops, remain | Does the new engine fall outside any such classification? Can the prize-era classification be treated as closed for retired activity, and is anything about retained history still open? Drops stays open regardless |
| L-3 consumer protection | fair presentation, no misleading claims | Suggestions show the reason they were shown; the fairness text says rankings cannot be paid for; an unapproved disclosure label `tsh-discovery-draft-1` is recorded at opt-in | Is the on-screen wording (customer how-it-works and fairness text; business disclosure) acceptable, or what must change? |
| L-4 participation terms, age eligibility, free-entry alternative | terms for taking part in a prize scheme | No entry or prize exists, so a free-entry alternative has no object in discovery; the drafts address the prize model | Are participation terms needed at all for discovery? Is an age gate needed (it is not implemented)? What happens to the prize-era participation-terms and free-route drafts: retire, keep for Drops, or rewrite? |
| L-5 privacy and marketing consent | lawful basis, notice, consent | Preferences are voluntary and removable; no marketing is sent by discovery; no consent record is created for customers | Lawful basis for storing location text, interests and exposure history; notice wording; retention period for exposures; whether the business opt-in acknowledgement is sufficient and must be versioned and approved |
| L-6 tax and fulfilment | tax and delivery duties for prizes | No prize, reward or delivery exists in discovery | Confirm there is no tax or fulfilment obligation arising from discovery (Drops obligations are unchanged) |

## 4. Mapping to the existing drafts (no edits made)
`tentaship-participation-terms`, `tentaship-free-route-statement`, `tentaship-sponsor-terms`, `tentaship-marketing-consent` (Shuffle and Drops, prize model): disposition for counsel, not engineering. `tentaship-privacy-supplement`: would need a discovery section if counsel accepts the facts in section 2. All five exist in en, fr, es, ar only; none has legal approval, and no translation of any is claimed to be reviewed.

## 5. What this record does NOT do
Classify the engine legally; approve or rewrite any text; mark L-1 to L-6 satisfied, partly satisfied or withdrawn; close any Drops, history, privacy or retention obligation; authorize activation. Activation of `TENTASHIP_SHUFFLE_DISCOVERY_ENABLED` stays blocked until the Owner records the legal owner's answers.

## 6. Owner and legal actions requested
1. Name the legal owner and send section 3 and the facts in sections 1 and 2.
2. Return, per item, one of: accepted as stated / changes required (with wording) / not applicable (with reason).
3. Decide the disposition of the five prize-era drafts.
4. Decide the exposure retention period, then authorize the purge scheduler and the export builder as separate blocks.
5. Confirm the `analytics_advanced` reuse and the prize-era `wrangler.toml` controls.
