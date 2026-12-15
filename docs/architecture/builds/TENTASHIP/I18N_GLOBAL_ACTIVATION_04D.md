# I18N-GLOBAL-ACTIVATION-04D — controlled publication

Tracks #912. Continues 04C without relaxing the existing registry policy. The publication tool regenerates the actual catalogue packet from a clean tracked checkout and validates complete linguistic review, exact-revision and exact-commit technical evidence, human verification reference and explicit owner authorization. It emits a proposal only.

## Input

Use a completed 04C review record and a separate authorization record with this illustrative shape (placeholders are not real evidence):

```json
{
  "locale": "lg",
  "revision": "<exact sha256 revision>",
  "technical": {
    "revision": "<same revision>",
    "commit": "<exact 40-character candidate commit>",
    "decision": "passed",
    "evidence": "<verified hosted CI record>"
  },
  "linguistic": {
    "revision": "<same revision>",
    "reviewer": "<actual reviewer name>",
    "reviewEvidence": "<same completed review evidence reference>",
    "verificationEvidence": "<actual human verification of evidence and reviewer>",
    "decision": "verified"
  },
  "owner": {
    "revision": "<same revision>",
    "decision": "activate",
    "active": true,
    "authorization": "<actual explicit owner decision>"
  }
}
```

From the reviewed and technically validated candidate checkout run:

```sh
node --experimental-strip-types apps/web/scripts/i18n-prepare-publication.mjs lg /path/to/review.json /path/to/authorization.json
```

The proposal is not a signed or independently authenticated authorization. The accountable release reviewer must verify the underlying human and CI records against authoritative sources. Store them securely outside public artifacts if appropriate. Apply only genuinely approved entries to the existing RELEASE_APPROVALS map via a separately reviewed activation change; preserve all unrelated entries. Re-run exact-head CI and staging acceptance on the final activation candidate. Do not modify translation bytes after review; changed revisions require fresh evidence. Keep the four existing interface locales and legal/Community content eligibility independent.

## Rollback

Revert the specific approved registry change and redeploy the previous validated release through the existing release process. Verify stored preferences for disabled locales safely resolve using existing fallback behaviour and new writes are rejected. Do not alter customer records merely to roll back language availability.

No actual review or owner evidence is supplied by this development. No locale is enabled by the proposal generator. No staging, production, shared migration or runtime registry change is performed.
