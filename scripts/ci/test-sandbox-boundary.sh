#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
export TEST_DATABASE_URL="${TEST_DATABASE_URL:-postgresql://postgres:postgres@127.0.0.1:55422/postgres}"
node scripts/ci/assert-test-db.mjs
container=${ITEM_HIERARCHY_TEST_CONTAINER:-supabase_db_garments-erp-ci}
database=$(node -p "new URL(process.env.TEST_DATABASE_URL).pathname.slice(1)")
# Entire fixture rolls back; never changes the seeded application or other test runs.
{
  cat database/tests/sandbox-boundary-before.sql
  cat supabase/migrations/20261204041830_retire_sandbox_browser_access.sql
  # Reapplication must also preserve rows and deny access.
  cat supabase/migrations/20261204041830_retire_sandbox_browser_access.sql
  cat database/tests/sandbox-boundary-after.sql
} | docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1
echo 'PASS retired sandbox: data/dependencies retained; browser roles denied; future grants denied'
