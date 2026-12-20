#!/usr/bin/env bash
# Supplemental verification; no database, deployment, release or cloud credentials.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
provider="${1:-}"
case "$provider" in
  circleci) expected_sha="${CIRCLE_SHA1:-}" ;;
  azure) expected_sha="${BUILD_SOURCEVERSION:-}" ;;
  *) echo "Usage: $0 circleci|azure" >&2; exit 64 ;;
esac

actual_sha="$(git rev-parse HEAD)"
if [[ -z "$expected_sha" || "$actual_sha" != "$expected_sha" ]]; then
  echo "Refusing verification: checkout SHA does not match provider source SHA." >&2
  exit 1
fi
printf 'Tentaship supplemental provider=%s commit=%s\n' "$provider" "$actual_sha"

# Deny accidental reuse of shared runtime credentials. Never print their values.
for name in DATABASE_URL PARTNER_AWARD_TEST_DATABASE_URL CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE CLOUDFLARE_API_TOKEN CLOUDFLARE_API_KEY NEON_API_KEY STRIPE_SECRET_KEY JWT_ACCESS_SECRET; do
  if [[ -n "${!name:-}" ]]; then
    printf 'Refusing verification: unexpected runtime variable %s is set.\n' "$name" >&2
    exit 1
  fi
done

node -e 'if (process.versions.node.split(".")[0] !== "22") throw new Error("Expected Node 22, matching GitHub CI")'
pnpm_version="$(node -e 'const p = require("./package.json").packageManager; if (!/^pnpm@\d+\.\d+\.\d+$/.test(p)) throw new Error("Expected a pinned pnpm version"); process.stdout.write(p.slice(5))')"
tool_dir="$(mktemp -d)"
trap 'rm -rf -- "$tool_dir"' EXIT
npm install --global --prefix "$tool_dir" --no-audit --no-fund "pnpm@$pnpm_version"
export PATH="$tool_dir/bin:$PATH"
export CI=true
[[ "$(pnpm --version)" == "$pnpm_version" ]]
pnpm install --frozen-lockfile

case "$provider" in
  circleci)
    pnpm --filter @echo-grid-feedback/api db:check
    pnpm --filter @echo-grid-feedback/api typecheck
    pnpm --filter @echo-grid-feedback/api test
    # Identical offline contract and guard used in the authoritative GitHub CI.
    test -f apps/api/scripts/gate2-r15-actor-request-binding.test.mjs
    if grep -Eq 'process\.env\.(DATABASE_URL|HYPERDRIVE|STRIPE_SECRET_KEY|JWT_ACCESS_SECRET)' apps/api/scripts/gate2-r15-actor-request-binding.test.mjs; then
      echo "Refusing R15 test: external runtime dependency detected." >&2
      exit 1
    fi
    node --test apps/api/scripts/gate2-r15-actor-request-binding.test.mjs
    ;;
  azure)
    pnpm lint
    pnpm --filter @echo-grid-feedback/web typecheck
    pnpm --filter @echo-grid-feedback/web test
    ;;
esac
printf 'Supplemental verification PASS (%s, %s)\n' "$provider" "$actual_sha"
