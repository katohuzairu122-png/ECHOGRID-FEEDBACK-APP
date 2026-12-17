# SQL request prompt (standing template)

Status: PREPARATION ONLY. This is a template for how an assistant asks the Owner for permission to run SQL. It does not authorise any SQL by itself. The authority stays with `docs/MIGRATION-GOVERNANCE.md`, the Owner's explicit instruction naming the environment, and the GitHub environment approvals (`staging`, `production`), which belong to the Owner.

## How to use
The assistant pastes Part A, filled in, every time it asks to run SQL against any shared database, and waits. Part B is added whenever the SQL touches the Community terms. No SQL runs until the Owner replies with an instruction that names the environment.

Never put a connection string, password or token in the request, the logs or the report.

## Part A. Request for permission to run SQL (fill in every field)

```text
SQL REQUEST — NOT YET AUTHORISED

1. Environment: [local disposable | staging | production]   (name it; never "the database")
2. Purpose: [one sentence: what changes for users or the platform]
3. Kind: [read-only query | data change | schema migration | restore]
4. Exact statement(s): [paste the full SQL, or the migration file path and its SHA-256]
5. Where it will run: [tool and identity, e.g. the governed migration workflow with its pinned commit, or a read-only console]
6. Tables touched and expected effect: [table, rows read or changed, expected count, how I will verify the count]
7. Before state (read first): [the read-only query I ran, and its result]
8. Safety: [restore point or snapshot taken and its identifier | why none is needed because the request is read-only]
9. Rollback: [exact steps, and what cannot be undone]
10. Dependencies and order: [migrations already applied, code that must be deployed first, controls that must stay off]
11. Risks: [data loss, locks and duration, user impact, legal or consent records touched]
12. What I will not do: [no deletion of consent, moderation, audit or legal records; no change to live commercial entitlements; no secret in output]
13. After state (how I will prove it): [the read-only query and the result I expect]
14. Who must approve: [Owner instruction naming the environment; GitHub environment approval where a workflow is used]

Reply needed: "Approved for [environment]" or "Do not proceed".
```

Rules the assistant follows with it:
- A read-only query is still named, but needs no restore point.
- A data change or migration on staging or production is run only through the governed workflow, never by hand, unless the Owner says otherwise in the reply.
- One approval covers one request. A new statement or a new environment is a new request.
- Report the actual result afterwards, including a failure, with the verification query output.

## Part B. Added when the SQL touches the Community terms

The request may not be sent until every row below is answered in writing by the Owner and counsel. Source: `docs/legal/community/COMMUNITY_TERMS_DECISION_LIST.md`.

```text
COMMUNITY TERMS PRECONDITIONS (all must be "decided")

D1 Dispute procedure, timelines and escalation (clause C3): [decided: ___ | open]
D2 Points balance after leaving, and on rejoin (clause D4): [decided: ___ | open]
   Note: today the points account is closed on leave and the same account, with its stored balance, is reactivated on rejoin.
D3 Retention period for consent evidence (clause E1): [decided: ___ | open]
D4 Retained categories, durations and legal-hold procedure (clause E4): [decided: ___ | open]
D5 Existing members when the terms change materially (clause F3): [decided: ___ | open]

Other gates:
- Jurisdiction, notices and the applicable Privacy Policy: [decided | open]
- Brand name in legal text ("Echo Grid" or "Tentaship"): [decided | open]
- Native-language legal review for each language to be published (the system accepts en, fr, es, ar): [done per language | open]
- Approved version identifier and effective date: [set | open]
- Counsel-approved text matches the stored artifact hashes: [verified | open]
- Owner's explicit publication instruction naming the environment: [received | not received]
- Joining stays closed until the Owner separately activates it: [confirmed]

If any line is "open", the assistant answers "BLOCKED" and does not request the SQL.
```

Publishing is a controlled step by the Owner or migrator. The assistant never writes, edits or approves terms text.
