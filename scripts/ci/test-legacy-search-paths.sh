#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
export TEST_DATABASE_URL="${TEST_DATABASE_URL:-postgresql://postgres:postgres@127.0.0.1:55422/postgres}"
node scripts/ci/assert-test-db.mjs
container=${ITEM_HIERARCHY_TEST_CONTAINER:-supabase_db_garments-erp-ci}
database=$(node -p "new URL(process.env.TEST_DATABASE_URL).pathname.slice(1)")
{
  cat database/tests/legacy-search-path-before.sql
  cat supabase/migrations/20261204085751_pin_legacy_trigger_search_paths.sql
  cat supabase/migrations/20261204085751_pin_legacy_trigger_search_paths.sql
  cat database/tests/legacy-search-path-after.sql
} | docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1
echo 'PASS legacy trigger search paths, invoker mode and actor/timestamp behavior'
