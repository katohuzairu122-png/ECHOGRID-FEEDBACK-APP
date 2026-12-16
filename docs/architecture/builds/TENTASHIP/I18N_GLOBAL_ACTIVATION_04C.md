# I18N-GLOBAL-ACTIVATION-04C — reviewer evidence intake

Tracks #912 after merged #911. This is an offline validation aid, not an approval or activation mechanism.

## Procedure

1. On the exact release candidate checkout, generate fresh packets in a new directory:

   `node --experimental-strip-types apps/web/scripts/i18n-activation-review.mjs /path/to/new-review-directory`

2. A qualified reviewer examines the complete rendered catalogue, source and context. Provide a separate JSON record with the packet's exact locale and revision, reviewer name, qualifications, reviewDate (YYYY-MM-DD), evidence reference and rows (one per key).
3. For ordinary translated or unchanged copy, use decision `accept` or `changes-required`. For governing fallback rows, use `accept-governing-fallback` or `changes-required`. Every correction requires a nonempty note. Preserve evidence under approved access controls; do not include credentials or personal customer information.

Illustrative record structure (not real evidence; rows must cover the entire candidate):

```json
{
  "locale": "lg",
  "revision": "sha256:<exact digest from fresh packet>",
  "reviewer": "<actual reviewer>",
  "qualifications": "<actual qualifications>",
  "reviewDate": "<YYYY-MM-DD>",
  "evidence": "<verifiable review record>",
  "rows": [
    {"key": "<actual catalogue key>", "decision": "accept"}
  ]
}
```

4. Run `node apps/web/scripts/i18n-review-intake.mjs /path/to/fresh-packet.json /path/to/completed-review.json`. A nonzero exit means invalid or unresolved review. Successful structural intake does not establish reviewer identity, expertise, integrity of supplied input files or release authorization. Use only freshly generated packets from the trusted checkout; manually verify identity, qualification and evidence, then obtain explicit owner authorization for the exact revision.
5. Resolve corrections and regenerate and re-review the changed revision before release. Register only genuinely approved records in a separate activation PR. Protected legal/content locale boundaries remain unchanged.

No production or shared staging actions, approval record insertion, or changes to selectable locales are included.

## Addendum (I18N-GOV-02H, 2026-12-16): proposed amendment, awaiting Owner approval

Professional linguistic review is OPTIONAL for ordinary interface languages (navigation, labels, buttons, help text, operational copy) and remains MANDATORY where law or protected content requires it (legal, privacy, consent, financial and contractual text, and anything the legal owner designates). Recorded assurance classes (AI_TRANSLATED, AI_VALIDATED, COMMUNITY_REVIEWED, PROFESSIONALLY_REVIEWED) are defined in `I18N_GOV_02_FOUNDATION.md`. This addendum changes no existing activation record: the Owner's 15 Dec 2026 waiver for the 12 machine-drafted locales stands exactly as recorded, and the procedure above still governs any review that is performed.

