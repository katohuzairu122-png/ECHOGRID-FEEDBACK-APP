# B2B-REL-02 — Production release preflight (2026-12-08)

Status: READ-ONLY VERIFIED; RELEASE BLOCKED. No migration, permission change, terms publication, verification, deployment or activation performed.

## Source and identity
- GitHub main observed at `7664475bdc7595344577b358bccda5f2730c2207`; CI/CD push workflow completed successfully. This is not evidence of production deployment.
- Neon project `echo-grid-production` (`divine-voice-54333763`), default protected branch `production` (`br-blue-paper-atrcoge1`).
- Root `CLAUDE.md` reserves merge to Owner and shared migrations, deployment, and activation to explicit environment-specific Owner instruction.

## Verified production observations
- `drizzle.__drizzle_migrations`: 150 rows; last id 150, created_at 1796491147652, hash `f8c7dd02cda6224f8db6cfc721f4dc97eaed35ebdc8d7535560c9cb2bf24c93c`.
- Repository journal entry idx 149 `0149_com_live_social_notifications` has matching timestamp 1796491147652; entries idx 150–152 (`0150_b2b_commercial_catalogue`, `0151_b2b_commercial_contacts`, `0152_b2b_inquiry_threads`) are not recorded as applied. No public tables matching B2B catalogue, inquiry, or commercial names were found.
- Active B2B terms versions: 0. Currently verified businesses (nonexpired): 0.
- Present permission keys: `b2b:view`, `b2b:manage`, `b2b:message`. Absent: `network:post`, `profile:edit`, `profile:submit`. Permission existence alone does not prove role-grant correctness; perform a separate grant audit.

## Required next gates
1. Validate exact-head hosted CI and release artifact hashes, migration ordering, runtime-role SQL, and backup/restore point.
2. Review RBAC-FIX-02 narrow permission repair, dry-run role-grant deltas, and check excluded staff/cashier/custom roles. Do not execute before authorization.
3. Obtain separate authorization naming the target environment for applying migrations 0150–0152; run one at a time with postconditions and stop on failure.
4. Reconcile runtime-role grants and retain feature controls OFF pending deployment and approval.
5. Publish approved B2B terms through the existing independent author/reviewer lifecycle; verify authorized synthetic businesses and accept exact active terms.
6. Run full B2B entitlement, consent, discovery, inquiry, messaging, moderation, downgrade, privacy, RTL/mobile/PWA acceptance before release certification.

## Release policy
Do not infer that Owner's instruction to continue development authorizes production changes. Do not modify financial rails, customer data, historical records, or unrelated Community functionality. Do not represent merged code as deployed or operational.
