# TENTASHIP-CI-FEDERATION-04 — self-hosted verification pilot

Owner direction (2026-12-21): prepare the repository now; the Owner will select the permanent machine later. GitHub remains the authoritative repository and approval gate. CircleCI remains available. No shared database, release workflow, policy, environment, secret or billing change is authorized here.

## State and boundaries

- **Prepared:** a manual, main-only verification workflow, with a unique Linux x64 runner label, read-only repository token, no release environment and no runtime secrets.
- **Blocked:** permanent host selection, registration, online status, successful hosted smoke run, and comparison against existing required checks.
- **Not changed:** existing GitHub Actions jobs, CircleCI federation, required-check rules, staging/production migration and deployment approval, release confirmations, or any activation control.
- A passing smoke is readiness evidence only, not a replacement required check or authorization for release.

## Owner setup when a host is available

1. Use a dedicated Linux x64 VM (Ubuntu 24.04 LTS recommended), not a daily-use host. A Windows machine can host that VM. Start with 4+ vCPU, 16 GB RAM, 100 GB SSD and stable outbound HTTPS; size up after measuring full CI. Disable automatic sleep during execution. Treat this as a dedicated, disposable security boundary, with no personal files, cloud credentials or shared service access. Block unsolicited inbound traffic; Docker access is effectively privileged inside the VM.
2. Install Git, curl, CA certificates, Docker Engine and its service, PostgreSQL client, and Playwright system dependencies (Chromium, Firefox and WebKit) using the OS/vendor documentation. Use a dedicated unprivileged runner account, with Docker permissions only inside the VM. Verify Docker works without interactive sudo. Use official GitHub runner dependencies script from the downloaded runner if required.
3. On GitHub, confirm the repository is private and go to Settings > Actions > Runners > New self-hosted runner. Select Linux x64. Use GitHub's generated download, checksum verification and configuration instructions on the chosen host. Do not send the short-lived registration token to an assistant, commit it, or put it in logs. Register the runner under a recognizable name e.g. tentaship-ci-01 with additional label `tentaship-ci` (default self-hosted, Linux, X64 labels stay enabled). Install and start the runner service using GitHub's Linux service instructions.
4. Confirm online/idle and exact labels in GitHub. After Owner merges the reviewed pilot PR, select Actions > Tentaship self-hosted runner smoke > Run workflow on main. Do not dispatch until the runner is ready. The job requires a real self-hosted Linux x64 runner, starts a disposable PostgreSQL 16 service with no published ports, checks SQL, installs locked dependencies, runs real navigation tests and launches Chromium offline against an in-memory page. No releases, network targets or production/staging credentials are involved.
5. Capture runner ID/name (do not publish tokens), exact commit, workflow run URL, each step result and duration. Confirm clean service teardown. Repeat from clean VM state. If a job fails, diagnose; do not mark it as passed or lower gates.

## Follow-up cutover (separate review after smoke)

- Existing required checks and their names must remain authoritative. Do not change a `runs-on` label to a machine that is not online. Do not rely on a skipped job, fake status, or weaker CircleCI check to unblock a merge.
- Compare a full real PR verification run and all PostgreSQL/Playwright jobs on the isolated host against hosted CI; verify cache isolation, local ports, synthetic database isolation, process cleanup, timeouts and resource capacity. Review all PR-code trust. Prefer fresh/reimaged VMs per job before PR execution; persistent runners can retain hostile state. Never use a persistent PR runner to execute secret-bearing release jobs or allow untrusted fork PR execution.
- Review and approve the exact subset of verification jobs to route to the self-hosted host. Preserve workflow names, required checks, triggers and test coverage; keep CircleCI independent. Any environment-secret-bearing workflow stays on its existing runner and approval gates unless separately approved and isolated. No automatic main pushes, PR merges, shared migrations or deployments from this runner.
- Rollback: keep existing jobs on GitHub-hosted runners; restore original labels on any future reviewed cutover PR if needed. Stop and remove the runner using GitHub's removal instructions; destroy/reimage the VM if compromised. No database restore is needed for the pilot.

Official setup references:
- https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/add-runners
- https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/configure-the-application
- https://docs.github.com/en/actions/reference/security/secure-use

## Acceptance status

Repository preparation only. Until an Owner-selected durable host is registered and a run ID with passing evidence exists, self-hosted execution is **NOT VERIFIED**. Existing release policy remains unchanged.
