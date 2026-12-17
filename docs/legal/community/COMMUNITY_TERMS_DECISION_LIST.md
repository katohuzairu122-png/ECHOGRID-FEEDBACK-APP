# Community terms: decision list for the Owner and counsel

Status: PREPARATION ONLY. This is not legal advice and not legal text. Nothing here approves, edits or publishes the terms. Options are choices for the Owner and counsel; none is a recommendation on the law. The engineering facts are read from the code on `main` and cite where to check them.

Why this list exists: customers cannot join the Community because no approved Community terms are published. The screen says "The Community terms have not been published for this language yet" (state `no_published_terms`). Joining stays closed until approved terms are published in the Community terms record. Source: `apps/api/src/legal/community-terms-bridge.service.ts`, `apps/api/src/community/community-terms-authority.ts`.

Draft being decided: `docs/legal/community/drafts/community-terms.en.md` (fr, es, ar and `BUNDLE.draft.json` alongside). The numbering below (D1 to D5) is the draft's own marker numbering, not the separate T1 architecture decisions D1 to D10.

## Part 1. The five open points in the draft

| # | Draft clause | The question for counsel and the Owner | What the system does today (fact, not a decision) | Options to choose from | Answer needed |
|---|---|---|---|---|---|
| D1 | C3: "you may contact support to ask for a review" | What is the dispute procedure: who reviews, within what time, with what escalation? | Nothing enforces a review process. Support and moderation tools exist, but no review deadline, no escalation route and no reviewer separation is coded for membership decisions. | (a) Keep it as an informal support review with no committed time. (b) A committed response time and a named second-level reviewer. (c) A formal procedure set by counsel for the jurisdictions served. | Chosen option, the time limits in days, who reviews, and the escalation step. |
| D2 | D4: "your Community Points account is closed" | What happens to the points balance after a member leaves, and is it restored on rejoin? | On leave the account is set to `closed` and the stored balance row is kept. On rejoin the same account is set back to `active`, so the stored balance would be available again. The ledger history is never deleted. The draft does not say this, so today the code and the draft text may disagree. (`community-membership.service.ts`, lines about 99 and 142.) | (a) Balance restored on rejoin. (b) Balance forfeited on leaving. (c) Balance held for a set period, then forfeited. | Chosen option and any period. If (b) or (c), the code must change; that is a separate, authorised block. |
| D3 | E1: consent evidence "cannot be edited" | How long is the consent evidence kept? | Consent evidence is append-only in the audit log (migration 0085). Customer shells without identity are kept (0086). No retention period is coded for the Community consent purpose. The architecture records say no period, lawful basis or erasure exemption has been invented. | (a) Fixed period set by counsel, in years. (b) Kept for the life of the account plus a stated period. (c) Another basis counsel names. | Period in years, its starting point, and the lawful basis counsel states. |
| D4 | E4: some records "must be kept even after you leave or your data is deleted" | Which record categories are kept, for how long, and how does a legal hold work? | Audit history is append-only and is not rewritten on deletion. There is no automatic legal hold. The existing retention purge for other features is a manual migrator script. | (a) List the categories (consent evidence, points ledger, moderation actions, others) with a period each. (b) Name a legal-hold procedure: who can place and lift a hold, and how it is recorded. | The category list with periods, and the hold procedure. |
| D5 | F3: blank | When the terms change in a material way, what happens to existing active members? | F2 already requires a new agreement before joining, rejoining or restoring. For members who are already active, nothing is decided. The architecture notes say there must be no silent Feed block, no automatic suspension and no balance forfeiture; any re-acceptance would be a new explicit step that keeps the earlier evidence. | (a) Existing members continue until they next rejoin or restore. (b) Existing members are asked to accept the new version by a set date. (c) A different rule counsel states. | Chosen option, any deadline, and what happens to a member who does not accept. If (b), a new acceptance step must be built. |

## Part 2. Other gates the draft does not mark but that also block publishing

| Gate | Fact | Needed |
|---|---|---|
| Jurisdiction and notices | T1 decision D9 is recorded as UNRESOLVED: jurisdiction, notices, disputes and the applicable Privacy Policy. | Owner and counsel decide the jurisdiction and which Privacy Policy applies. |
| Brand name in legal text | The draft says "Echo Grid". Legal references are protected under the brand policy. | Owner and counsel approve either keeping "Echo Grid" or changing legal wording to Tentaship. |
| Language review | The system accepts only en, fr, es, ar for Community terms. The fr, es and ar drafts are not human-reviewed. | Native-language legal review of each language you want offered. A language with no published terms stays closed. |
| Version and effective date | The candidate version is `community-membership-v1.0`; approved version and effective date are NONE. | The Owner sets the effective date at approval. |
| Publication step | Terms must be published in the Legal Center and in the Community terms record. The Community record is written by a controlled step, not by a screen. | Owner authorises it; the migrator or Owner performs it. |
| Activation | T1 decision D10: merging code or green CI does not open joining. | Explicit Owner activation after the above. |

## Part 3. Suggested order

1. Answer D1 to D5 and the jurisdiction and brand-name questions (Owner with counsel).
2. Counsel edits the draft text; the Owner approves the English text.
3. Native-language review of fr, es and ar (or publish English only and keep the others closed).
4. I update the draft files and the bundle to match, when you authorise it, and implement any code the answers require (for example D2 forfeiture or D5 re-acceptance), as separate blocks.
5. Publication, then activation, each on your explicit instruction.

## What I have not done
I have not written, edited or published any terms text, changed the draft files, changed the gate, or checked the live database. If production already holds a published Community terms version, the screen would not have shown "not published"; the code path suggests it does not, but I did not verify.

## Part 4. Owner answers recorded (2026-12-17)

These are the Owner's product decisions, given in chat one question at a time. They are NOT legal approval and NOT terms text. Counsel must confirm each against the law of the home country before anything is published. No draft file, bundle, gate or code was changed.

| # | Owner's answer | Still needed from counsel or engineering |
|---|---|---|
| D1 | Informal support review, as the draft says (no committed time, no second-level reviewer). | Counsel confirms an informal review is acceptable in the home country. No code needed. |
| D2 | The balance is restored when the member rejoins. | Counsel words clause D4 to say so. This matches what the code does today (account closed on leaving, balance kept, same account reactivated on rejoin). No code change. |
| D3 | Consent evidence is kept for the life of the account plus a tail period. | Counsel sets the tail length in years and the legal basis. |
| D4 | Keep three record types after a member leaves or deletes their data: consent evidence, points ledger history, and moderation and suspension records. Everything else is deleted. Kept records are identity-free where the system allows. A legal hold is placed or lifted only by the Owner, with a recorded reason and date. | Counsel sets the years for each type and approves the hold procedure. Engineering confirms that identity-free retention is possible for each type (a separate check, not started). |
| D5 | Only material changes need fresh consent. A member who has not agreed to a new version has new Community activity paused (the Feed, for example) but keeps their membership and points, and can agree or leave at any time. | Counsel defines "material". Engineering must build a new explicit acceptance step that preserves earlier evidence; this is a separate authorised block and is not started. |

Counsel scope (Owner answer): home country first. Counsel covers the home country, and the Community opens only in countries counsel has confirmed; any other country stays closed until it has its own review. The home country itself is not named in the repository and was not asked; Part B of `SQL_REQUEST_PROMPT.md` still lists jurisdiction and notices as open.

Still open after these answers: the brand name in legal text, native-language legal review (fr, es, ar) or English-only publication, the approved version and effective date, counsel's wording and approval, the code block for the D5 acceptance step, publication, and activation.

### Part 4b. Further Owner answers (2026-12-17)

| Gate | Owner's answer | Still needed |
|---|---|---|
| Brand name in legal text | Tentaship now (the draft still says "Echo Grid"). | Counsel confirms the legal entity and existing contracts may be referred to as Tentaship. The draft text is changed only after that, in a separately authorised block. |
| Languages | All four together (en, fr, es, ar). | A native-language legal review of each language; publication waits for the slowest. The other 12 locales are not supported terms languages. |
| Version and effective date | Set by the Owner after counsel signs off on all four languages. | Nothing is dated beforehand. |

Still open: jurisdiction and applicable Privacy Policy and notices, counsel's wording and approval, the D5 acceptance step, publication, and activation (each needs the Owner's explicit instruction).

### Part 4c. Jurisdiction and privacy answers (2026-12-17)

| Gate | Owner's answer | Still needed |
|---|---|---|
| Governing law | The country where most members live. | The country is not named in the repository and was not asked; counsel must identify it from member data (the Owner supplies the figure, no SQL run here) and confirm the operating entity can be regulated or sued there. Counsel may advise a different choice. |
| Privacy Policy | Link to the existing published policy. | Counsel confirms it covers Community data and the D3/D4 retention; a Community section is added only if needed. |

Still open: counsel's wording and approval, the D5 acceptance step, publication, and activation (each needs the Owner's explicit instruction).

