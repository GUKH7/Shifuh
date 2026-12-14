#!/usr/bin/env bash
# Only the ephemeral GitHub runner stack; no remote reset or health bypass.
set -euo pipefail
if [[ "${GITHUB_ACTIONS:-}" != true || "${CI:-}" != true || -f supabase/.temp/project-ref ]]; then
  echo "Refusing reset outside an unlinked GitHub Actions local stack." >&2
  exit 1
fi
log="$(mktemp)"
# Keep the first failure visible and retry only the specific storage restart
# health error. A fresh reset must succeed; SQL and other failures stay fatal.
if supabase db reset --local 2>&1 | tee "$log"; then
  :
elif grep -Eq 'supabase_storage_[^[:space:]]+ container is not ready: unhealthy' "$log" &&
     ! grep -Eiq 'SQLSTATE|ERROR:|failed to apply migration|error running container' "$log"; then
  echo "Storage restart health check failed; retrying local reset once."
  docker ps -a --format '{{.Names}} {{.Status}}' || true
  sleep 10
  supabase db reset --local
else
  exit 1
fi
# A successful reset and local migration ledger are required before E2E.
supabase migration list --local
