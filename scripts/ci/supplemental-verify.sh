#!/usr/bin/env bash
# Federation-02: hosted verification only; never deploy or attach runtime credentials.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
provider="${1:-}"
case "$provider" in
  circleci)
    [[ "${CIRCLECI:-}" == true ]] || { echo "CircleCI hosted environment required" >&2; exit 1; }
    expected_sha="${CIRCLE_SHA1:-}" ;;
  azure)
    [[ ( "${TF_BUILD:-}" == true || "${TF_BUILD:-}" == True ) && "${BUILD_REASON:-}" == Manual ]] || { echo "Manual Azure hosted environment required" >&2; exit 1; }
    expected_sha="${BUILD_SOURCEVERSION:-}" ;;
  *) echo "Usage: $0 circleci|azure" >&2; exit 64 ;;
esac
actual_sha="$(git rev-parse HEAD)"
[[ "$expected_sha" =~ ^[0-9a-f]{40}$ && "$actual_sha" == "$expected_sha" ]] || { echo "Checkout SHA mismatch or missing provider SHA" >&2; exit 1; }
printf 'Tentaship supplemental provider=%s commit=%s\n' "$provider" "$actual_sha"

# Fail closed before installing dependencies, setting fixture values or touching a database.
# Reject remote targets, provider credential variables, PostgreSQL connection overrides,
# and inherited fixture acknowledgements. Never print values.
for name in DATABASE_URL PARTNER_AWARD_TEST_DATABASE_URL CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE CLOUDFLARE_API_TOKEN CLOUDFLARE_API_KEY CLOUDFLARE_API_EMAIL NEON_API_KEY STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET JWT_ACCESS_SECRET JWT_REFRESH_SECRET CUSTOMER_JWT_SECRET CUSTOMER_SESSION_SIGNING_SECRET CUSTOMER_EMAIL_AUTH_HMAC_SECRET RESEND_API_KEY TWILIO_AUTH_TOKEN ANTHROPIC_API_KEY E2E_BASE_URL BLOCK14_ALLOW_REMOTE_DATABASE PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGOPTIONS PGSSLMODE PGSSLCERT PGSSLKEY PGSSLROOTCERT GITHUB_ACTIONS SPLIT07_DISPOSABLE_DB TENTASHIP_SUPPLEMENTAL_PROVIDER TENTASHIP_SUPPLEMENTAL_SHA TENTASHIP_DISPOSABLE_CI; do
  if [[ -n "${!name:-}" ]]; then printf 'Refusing verification: unexpected runtime variable %s is set.\n' "$name" >&2; exit 1; fi
done

node -e 'if (process.versions.node.split(".")[0] !== "22") throw new Error("Expected Node 22, matching GitHub CI")'
pnpm_version="$(node -e 'const p = require("./package.json").packageManager; if (!/^pnpm@\d+\.\d+\.\d+$/.test(p)) throw new Error("Expected a pinned pnpm version"); process.stdout.write(p.slice(5))')"
tool_dir="$(mktemp -d)"
created_dev_vars=false
cleanup() {
  local rc=$?
  set +e
  # Keep synthetic browser evidence on both success and failure, if present.
  mkdir -p .artifacts/ci-federation/browser
  for report in apps/web/playwright-report apps/web/test-results; do
    if [[ -d "$report" ]]; then cp -a -- "$report" .artifacts/ci-federation/browser/; fi
  done
  rm -rf -- "$tool_dir"
  if [[ "$created_dev_vars" == true ]]; then rm -f -- apps/api/.dev.vars; fi
  return "$rc"
}
trap cleanup EXIT
npm install --global --prefix "$tool_dir" --no-audit --no-fund "pnpm@$pnpm_version"
export PATH="$tool_dir/bin:$PATH"
export CI=true
# CircleCI can allocate a terminal; psql must never block on its interactive pager.
export PSQL_PAGER=cat PAGER=cat
# Existing evidence writers read GITHUB_SHA as commit metadata. Do not set GITHUB_ACTIONS.
export GITHUB_SHA="$actual_sha" BLOCK18_GIT_COMMIT="$actual_sha"
[[ "$(pnpm --version)" == "$pnpm_version" ]]
pnpm install --frozen-lockfile

# The authoritative workflow uses PostgreSQL 16, with a new CI-only database.
# Only its literal fixture URL is allowed; no service connection, credential or volume is supplied.
export DATABASE_URL=postgresql://echogrid:echogrid@localhost:5432/echogrid_test
export CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE="$DATABASE_URL"
for ((attempt=1; attempt<=60; attempt++)); do
  if pg_isready -h localhost -p 5432 -U echogrid -d echogrid_test >/dev/null 2>&1; then break; fi
  if ((attempt==60)); then echo "Disposable PostgreSQL service unavailable" >&2; exit 1; fi
  sleep 2
done
[[ "$(psql -XAt -v ON_ERROR_STOP=1 "$DATABASE_URL" -c "SELECT current_database()='echogrid_test' AND current_user='echogrid' AND current_setting('server_version_num')::int BETWEEN 160000 AND 169999 AND NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public') AND to_regclass('drizzle.__drizzle_migrations') IS NULL AND NOT EXISTS (SELECT 1 FROM pg_database WHERE datname='echogrid_partner_award_test')")" == t ]] || { echo "Refusing: service is not the expected fresh PostgreSQL 16 fixture" >&2; exit 1; }
export TENTASHIP_SUPPLEMENTAL_PROVIDER="$provider" TENTASHIP_SUPPLEMENTAL_SHA="$actual_sha" TENTASHIP_DISPOSABLE_CI=I_ACKNOWLEDGE

# Match every substantive verification command in .github/workflows/ci-cd.yml,
# in equivalent order. Nothing in this script deploys or calls a live API/database.
pnpm --filter @echo-grid-feedback/api db:check
pnpm lint
pnpm block15:security
pnpm block16:env:audit
pnpm block16:manifest
pnpm block17:verify:static
pnpm block18:verify:static
pnpm --filter @echo-grid-feedback/api typecheck
pnpm --filter @echo-grid-feedback/web typecheck
pnpm --filter @echo-grid-feedback/mail-receiver typecheck
pnpm --filter @echo-grid-feedback/api test
test -f apps/api/scripts/gate2-r15-actor-request-binding.test.mjs
if grep -Eq 'process\.env\.(DATABASE_URL|HYPERDRIVE|STRIPE_SECRET_KEY|JWT_ACCESS_SECRET)' apps/api/scripts/gate2-r15-actor-request-binding.test.mjs; then
  echo "Refusing R15 test: external runtime dependency detected." >&2; exit 1
fi
node --test apps/api/scripts/gate2-r15-actor-request-binding.test.mjs
pnpm --filter @echo-grid-feedback/web test
pnpm --filter @echo-grid-feedback/mail-receiver test
pnpm --filter @echo-grid-feedback/mail-receiver test:workers
pnpm --filter @echo-grid-feedback/secure-file build:native

# The sequential migration rehearsal changes the tracked journal temporarily
# and restores it in its finally block. Only the dedicated ephemeral database is touched.
(cd apps/api && python3 scripts/b2b-rel-04-upgrade.py)
pnpm --filter @echo-grid-feedback/api db:migrate
printf 'Rehearsing RBAC permission repair with paging disabled\n'
psql -X -P pager=off -v ON_ERROR_STOP=1 "$DATABASE_URL" -f apps/api/scripts/b2b-rel-04-rbac.sql </dev/null
printf 'RBAC permission repair and repeat-execution assertions passed\n'
(cd apps/api && SPLIT07_DISPOSABLE_DB=I_ACKNOWLEDGE node scripts/verify-heta-evidence-schema.mjs)
pnpm --filter @echo-grid-feedback/api db:seed
pnpm --filter @echo-grid-feedback/api test:integration

PGPASSWORD=echogrid psql -h localhost -p 5432 -U echogrid -d echogrid_test -v ON_ERROR_STOP=1 -c 'CREATE DATABASE echogrid_partner_award_test'
DATABASE_URL=postgresql://echogrid:echogrid@localhost:5432/echogrid_partner_award_test pnpm --filter @echo-grid-feedback/api db:migrate
PARTNER_AWARD_TEST_DATABASE_URL=postgresql://echogrid:echogrid@localhost:5432/echogrid_partner_award_test pnpm --filter @echo-grid-feedback/api exec vitest run --config vitest.integration.config.ts test/integration/partner-provisional-award-concurrency.integration.test.ts

pnpm --filter @echo-grid-feedback/api build
pnpm --filter @echo-grid-feedback/mail-receiver build
pnpm --filter @echo-grid-feedback/web build
[[ ! -e apps/api/.dev.vars && ! -L apps/api/.dev.vars ]]
cp apps/api/.dev.vars.example apps/api/.dev.vars
created_dev_vars=true
pnpm --filter @echo-grid-feedback/web exec playwright install --with-deps chromium
pnpm --filter @echo-grid-feedback/web test:components
pnpm block14:e2e

# Preserve source provenance and require evidence files just as GitHub's artifact steps do.
for artifact in .artifacts/block15/security.json .artifacts/block14/e2e.json; do
  [[ -s "$artifact" ]] || { echo "Missing verification evidence: $artifact" >&2; exit 1; }
done
for directory in .artifacts/block16 .artifacts/block17 .artifacts/block18; do
  [[ -n "$(find "$directory" -type f -print -quit)" ]] || { echo "Missing verification evidence: $directory" >&2; exit 1; }
done
git diff --exit-code -- apps/api/drizzle/meta/_journal.json
mkdir -p .artifacts/ci-federation
printf '{"provider":"%s","commit":"%s","status":"passed","scope":"github-ci-cd-verify"}\n' "$provider" "$actual_sha" > .artifacts/ci-federation/acceptance.json
printf 'Supplemental verification PASS (%s, %s)\n' "$provider" "$actual_sha"
