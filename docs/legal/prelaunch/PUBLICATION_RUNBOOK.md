# CG-01J/K: restricted provisional Community publication and activation

Internal development only. Nothing here is legal approval, public publication or the final signature.

## What is published
- Only the PROVISIONAL Community terms (`docs/legal/prelaunch/preview.en.json`, slug `community-participation-terms`) into the Community terms registry as version `internal-cg01-<first 12 hex of content hash>`, approval reference `PRELAUNCH INTERNAL PROVISIONAL — NOT LEGAL APPROVAL`.
- The other 13 provisional documents stay preview-only (permission-gated endpoint and Legal Administration Console). The Legal Center refuses to publish them publicly (`LEGAL_STATE_CONFLICT`).
- Provisional acceptance is distinguishable from acceptance of final terms: the consent grant stores the publication id and version, and every provisional version is prefixed `internal-cg01-`.

## How (governed, no Worker route)
`.github/workflows/publish-prelaunch-legal.yml`: manual dispatch, target staging or production, full SHA equal to the tip of main, confirmation `PUBLISH_PRELAUNCH_LEGAL_STAGING` or `..._PRODUCTION`, GitHub environment approval. Runs `apps/api/scripts/legal/publish-prelaunch-community-terms.ts` (own confirmation phrase). Idempotent; refuses to replace any publication that is not `internal-cg01-*`; `material_change` input pauses new Community activity of members until they accept the revision. Prints identifiers and hashes only.

## Activation (CG-01K)
Community membership controls (`COMMUNITY_MEMBERSHIP_CLEARANCE/JOIN/REJOIN/RESTORE_ENABLED`) are already true in staging and production configuration. Joining is therefore possible as soon as a publication exists; before it, the offer correctly fails closed. Access stays restricted by the environment (no public onboarding authorized) and by the final signature gate.

## Verification
- `cg01-prelaunch-publication.integration.test.ts` (3): publish, idempotent re-run, label and join by an internal account, refusal to replace a non-provisional publication, refusal of unlabelled content.
- `cg01-prelaunch-legal.integration.test.ts` (2): bundle coverage plus lifecycle (join, material change pause, re-acceptance, points retained, leave). Fixed a harness artefact: one rollback-only transaction freezes `now()`, so the material revision is made effective before it.
- Script run against a disposable copy: refused without confirmation, published, second run `unchanged`.

## MASTER-03 content revision
The provisional bundle was expanded (version label `master-03-preview-1`). Its Community terms body hash changed, so a publish run creates a new `internal-cg01-<hash>` publication; use `material_change` to require fresh member acceptance. Nothing is republished until the governed workflow is run.
