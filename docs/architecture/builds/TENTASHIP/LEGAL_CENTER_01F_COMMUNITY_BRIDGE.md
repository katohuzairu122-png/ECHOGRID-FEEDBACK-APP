# LEGAL-CENTER-01F — Community joining and the published Community Terms

Status: implemented, tested; not CI verified; not merged. Nothing here publishes legal text, opens joining, activates a gate or touches any consent or acceptance record.

## Reconciliation (existing authority is unchanged)
- Community joining is governed only by `community_terms_publications` (append-only) + `community_terms_current` and `CommunityTermsAuthority.resolve(locale)`; it fails closed with `503 COMMUNITY_TERMS_UNAVAILABLE` and has no language fallback. Publications have no application insertion path.
- The Legal Center `community-participation-terms` document (01A) is governance text. Publishing it there does **not** create a Community publication and does **not** open joining.
- 01F therefore adds a read-only bridge. No migration, no write path, no change to `validCommunityConsent` or audit evidence.

## Behaviour
`GET /public/legal/community-terms-status?locale=` (public, `Cache-Control: no-store`):

| State | Meaning |
|---|---|
| `no_published_terms` | Neither source has a published text for the locale; joining is unavailable |
| `awaiting_community_publication` | Legal Center published a version, but the Community authority has none for the locale; joining stays unavailable |
| `available` | Authority resolves; `match` = `identical` (same sha256-utf8 content hash as the Legal Center version), `different`, or `not_in_legal_center` |

- Requested locale only; no cross-language fallback. The response exposes no content hash, publication id or approval reference.
- Web: a `role="status"` note on the Community hub (above the existing controls) and on `/legal/community-participation-terms`. It has no join control. Any API failure or malformed payload hides the note (never an optimistic state).
- i18n: 8 keys in en/fr/es/ar plus 12 offline drafts (`b6d.json`); drafts are unapproved.

## Verification
- API integration `community-terms-bridge` 8/8 (no-published, awaiting, no fallback, identical, different, authority-only, read-only, Legal Center publication does not open joining).
- Web unit 7 new tests; full API unit 386 files / 5498 tests; full web unit 281 files / 2407 tests; `tsc` and ESLint clean in both packages; i18n gate 1434/1434.

## Open items (Owner / legal)
- Community terms D1–D5, a Community publication through the privileged publisher, and activation remain Owner decisions.
- Wording is product copy awaiting legal review.
