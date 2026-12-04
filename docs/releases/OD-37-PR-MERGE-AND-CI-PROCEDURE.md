# OD-37 / OD-34 stack: merge, retargeting and hosted-CI verification procedure

Status: PREPARED, NOT EXECUTED. The Owner merges pull requests (CLAUDE.md). Nothing here has been merged, retargeted or force-pushed.

## 1. Why the stacked PRs show no hosted CI

`.github/workflows/ci-cd.yml` triggers on `push` to `main` and on `pull_request` with **base `main`** (plus `workflow_call`). A pull request whose base is another feature branch therefore receives **no check runs** (verified: 0 check runs on #760, #762–#765). This is a property of the workflow, not a failure. Required checks cannot be satisfied by local runs; local results are reported separately and are never presented as hosted CI.

Optional proposal (NOT applied, needs Owner approval because it changes CI governance): drop the `branches: [main]` filter on `pull_request` so stacked PRs also run the same jobs. Retargeting to `main` (below) achieves the same without touching the workflow.

## 2. Baseline (verified 2026-12-04)

| PR | State | Base | Head |
|---|---|---|---|
| #759 OD-33 | merged (squash) | main | 41f35d4 |
| #761 OD-35 | merged (squash) | main | 7d1db69 |
| #760 OD-34 | open, draft | `claude/od33-business-verification-…` | b8cfe62 |
| #762 OD-37 block 1–2 | open, draft | #760 branch | 22b8d9b |
| #763 OD-37 block 3 | open, draft | #762 branch | 745b777 |
| #764 OD-37 block 4 | open, draft | #763 branch | a295b3c |
| #765 OD-37 block 5 | open, draft | #764 branch | df31124 |
| final (this work) | open, draft | #765 branch | see PR |

`main` = 48aa4d6 (contains the squashed #759 and #761).

## 3. Verified merge rehearsal (scratch worktree, nothing pushed)

Because #759 was squash-merged, the bottom of the stack (#760) still carries the original OD-33 commits, so merging `main` into it reports `add/add` conflicts in three files:
`apps/api/drizzle/meta/_journal.json`, `apps/api/src/business-verification/business-verification.routes.ts`, `…/business-verification.service.ts`.

Finding: main's OD-33 files are **byte-identical** to the #759 head (`git diff 41f35d4 origin/main -- apps/api/src/business-verification apps/api/drizzle` is empty), so the conflicts are history-only. Rehearsed result of `git merge -X ours origin/main` on the #760 branch: clean; the journal is valid JSON; the only differences from main in `business-verification/` are the OD-34 evidence additions (+167 lines in 4 files); merging the #765 head on top of that produces no conflicts.

## 4. Procedure for the Owner (sequential, each step waits for green hosted CI)

For each PR in order **#760 → #762 → #763 → #764 → #765 → final**:

1. For #760 only: on its branch run `git merge -X ours origin/main` (verified above), re-run the API unit + business-verification tests locally, push (a normal push; no force).
2. Retarget the PR base to `main` (GitHub: Edit → base branch `main`). Because the PR's branch contains all earlier commits, the diff shown after retargeting contains only commits not yet in main once the earlier PR has merged.
3. Wait for the hosted CI run on the **exact head SHA** (`gh api repos/<owner>/<repo>/commits/<sha>/check-runs`); every required check must be `success`. Do not bypass.
4. Mark ready for review, Owner reviews and merges (squash or merge commit).
5. Merging a squash makes the next branch's history diverge from main in the same history-only way: before retargeting the next PR run `git merge -X ours origin/main` on its branch (rehearsed pattern; re-check `git diff origin/main` shows only that PR's own content), push, then continue.

Do not merge out of order: each PR builds on the previous one's types, migrations (0135 verification, 0136 media kinds) and components.

## 5. After each merge

- Confirm `main` CI is green on the merge commit.
- No deployment, shared-database migration or feature activation follows automatically; those need the Owner's explicit instruction (OD-38 plan).
