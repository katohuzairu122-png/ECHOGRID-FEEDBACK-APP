# TENTASHIP-CI-FEDERATION-01 — supplemental CI pilot

Owner directive (2026-12-20): integrate CircleCI and Azure DevOps with Tentaship without moving from GitHub.

## Authority and boundaries

- GitHub repository `katohuzairu122-png/ECHOGRID-FEEDBACK-APP` remains authoritative for source, PRs, merge policy, release CI, artifacts and deployment approval.
- Existing GitHub workflows and required checks are unchanged. Supplemental checks are initially advisory and do NOT replace the full CI/CD gate or authorize a release.
- No Neon, Cloudflare, Stripe, staging, production, signing, migration or deployment credentials are to be supplied to either new provider. Use no shared contexts, variable groups, service connections (except scoped GitHub checkout), self-hosted agents, real database or real customer data.
- Use only the current free allowances. No paid plans, automatic top-ups or extra parallel jobs without Owner approval. Private Azure project; select only this repository for both GitHub App installations. Do not enable automatic fork, push, PR, schedule or comment triggers. The GitHub repository's visibility is not changed.

## Workload division

| Provider | Pilot checks | Trigger |
| --- | --- | --- |
| GitHub Actions | Existing complete release verification and protected release workflows | Existing, unchanged |
| CircleCI | API migration consistency (static), API typecheck and unit tests, offline Gate 2 R15 contract | Manual, run_supplemental_ci=true |
| Azure Pipelines | ESLint, web typecheck and web unit tests | Manual only |

Both supplemental providers run the same tracked script using Node 22 and the exact pnpm version in the root package.json; install uses the frozen lockfile. The script verifies the provider source SHA against the actual checkout and refuses known shared-runtime environment variables. These checks intentionally do not include the full GitHub database/browser/build/release gates.

## Provider setup (account owner or authorized administrator)

### CircleCI

1. Sign in at https://app.circleci.com and use the GitHub App integration. Install/authorize only `ECHOGRID-FEEDBACK-APP`, not all repositories. Do not attach contexts, SSH keys or account credentials.
2. Create a project/pipeline with the same GitHub repository as both config source and checkout source; use `.circleci/config.yml`. Select the free plan. Leave automated triggers disabled (remove any default one if created).
3. From Trigger Pipeline, select the pilot PR branch as both config source and checkout branch; set the Boolean parameter `run_supplemental_ci=true`. Confirm exact head SHA in the checkout log. A default parameter value of false runs no job.
4. Confirm the API job completes and review credits charged; capture the hosted job link and exact SHA in the development register.

### Azure DevOps

1. Sign in at https://dev.azure.com; select or create the INFINICUS organization and a **private** Tentaship project. Do not import/mirror code to Azure Repos. Use Microsoft-hosted agents only; confirm the free grant and avoid paid parallelism.
2. Pipelines > New pipeline > GitHub (GitHub App). Authorize only `ECHOGRID-FEEDBACK-APP`. Choose Existing Azure Pipelines YAML file and select the pilot PR branch, path `/azure-pipelines.yml`. Save (do not generate a replacement YAML or commit to main).
3. Ensure no trigger overrides, schedules, service connections to runtime environments or secret variable groups are attached. For the first authorized run choose the pilot PR branch manually. Build.Reason must be Manual.
4. Confirm exact head SHA, web/static job success and usage; capture the hosted run link and exact SHA.

Official setup references:
- https://circleci.com/docs/guides/orchestrate/pipelines/
- https://circleci.com/docs/guides/orchestrate/triggers-overview/
- https://learn.microsoft.com/en-us/azure/devops/pipelines/repos/github?view=azure-devops

## Acceptance and later activation

- Confirm both provider connections are restricted to the single GitHub repository.
- Verify default push/PR events execute no supplemental jobs, and each authorized manual run reports the same pilot head SHA.
- Verify a controlled failed test propagates a failed job/check (no skipped check is counted as passed).
- Record actual time, credits, result URLs and exact SHA. Confirm no paid usage, no runtime secrets and no environment mutation.
- Inspect whether each provider publishes GitHub check results; record the actual check names. Keep them advisory until Owner approves after green hosted evidence; never remove existing required checks.
- A later workload migration or opt-in PR trigger policy requires separate review of coverage, credit budget and GitHub release gates. Disable/disconnect the provider to stop supplementary runs; no code migration or rollback of the GitHub release workflow is needed.

Status: repository configuration implemented in the pilot PR; account connection, actual hosted executions, credit measurement and acceptance remain pending until evidenced.
