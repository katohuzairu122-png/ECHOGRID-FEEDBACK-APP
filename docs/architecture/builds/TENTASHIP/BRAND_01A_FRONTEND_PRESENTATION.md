# BRAND-01A: Tentaship presentation

Authorized by the Owner on 2026-12-06. Parent BRAND-01 is reserved. No other BRAND-01A identifier was registered on the inspected main baseline. This block makes no release, activation, migration, provider, or legal version change.

## Presentation inventory

- Public and signed-in shells: the existing Tentaship wordmark, its exact tagline and INFINICUS attribution, social image lettering, public preview, metadata, localized invitation and account copy, and shared accessibility labels. Existing components and routes serve public, business, customer and platform users.
- Business and customer: account and install copy, Community, Business Network title, existing branded Badges/Shuffle/Drops, and billing's translation of the legacy Free plan description. No loyalty points are renamed or converted into badges.
- Cashier: login copy and accessibility name, page and session interstitial metadata, installed name and short name. Existing scope, ID, start URL, host guard, credential handling and icon URLs are unchanged.
- Communications: staff reset, password-change and verification emails, staff invitations, customer sign-up and existing-account verification, recovery email/SMS, verification SMS and generic notification wrapper. Existing mail addresses, providers, delivery triggers, signed URLs and templates' business-owned text are unchanged. No new reward or redemption notification event is introduced by BRAND-01A.
- QR and loyalty: existing localized “Powered by Tentaship” labels are already correct. No QR SVG generators, payloads, origins, public links, card generators, programme identities or assets are replaced.
- PWA: public and cashier names, offline page and last-resort copy. Same worker URL, cache key, manifest identities, start URLs, scope, shell URL, and icons. Updating the worker uses its existing install lifecycle to refresh the shell; no reinstallation is intended.
- Localization: en, es, fr and ar are the published catalogue directories. The product name stays Tentaship; surrounding descriptions remain localized. Unpublished locales are not enabled.

## Protected and exempt

| Class | Deliberately unchanged |
| --- | --- |
| Graphical identity | LogoMark SVG geometry, icon routes, favicons, public photos, brand colours, typography, design tokens and workspace CSS. Social/email wordmark lettering only is changed. |
| Infrastructure and routes | echo-grid.uk and existing support and verified sender addresses, hosts, domain names, package/queue/worker/database/bucket names, DNS, Stripe IDs, env, endpoint paths, and manifests' identity fields. |
| Compatibility | SVG gradient ID namespace, session & issuer strings, recovery digests, storage keys, local QR scan key, worker cache key and original Free catalog description used to detect known seed copy. No persisted rows are edited. |
| Historical | Archive screenshots, provenance and rollout docs, migration history, past notifications, audit/consent records, invoices, and fixtures for technical compatibility or user-provided names. |
| Legal | INFINICUS LLC remains the operator. Current public Terms of Service and Privacy Policy already use Tentaship. Partner Program PC-ECON/1 is versioned legal text and not silently rewritten. B2B/Community terms served from approved stored versions and existing acceptances are not rewritten. |
| Provider-managed | External payment descriptors, provider-controlled sender display names, and merchant-hosted pages are not changed. Follow up on any remaining display name without changing the verified sender address or provider configuration in this block. |

## Proposed versioned legal amendment (not approved or active)

For the next separately approved Partner Program terms version, replace the product label “Echo Grid Partner Program” with “Tentaship Partner Program,” leaving substantive text and INFINICUS LLC unchanged. Preserve PC-ECON/1 and its acceptances verbatim. Before activating any successor, review the in-force stored Community/B2B versions for legacy references, publish separate versions only where needed, and obtain Owner/legal approval for effective dates and any acceptance policy. No registry or effective terms change is included here.

## Release prerequisites

Exact-head hosted CI, visual and operational acceptance on authorized synthetic identities, and separate Owner merge and release authorization. Release the web/cashier presentation together with API notice text if the Owner wants one coordinated transition. No migration or DNS change is expected from this diff.
