#!/usr/bin/env bash
# Both replay paths use disposable local databases; never target hosted Supabase.
set -euo pipefail
exec 3>&1
cd "$(dirname "$0")/../.."
node scripts/ci/assert-test-db.mjs
container=${ITEM_HIERARCHY_TEST_CONTAINER:-supabase_db_garments-erp-ci}
source_database=$(node -p "new URL(process.env.TEST_DATABASE_URL).pathname.slice(1)")
database=erp_ci_reporting_release
migration=supabase/migrations/20261203184107_reporting_gateway.sql
work=$(mktemp -d)
cleanup() {
 result=$?
 if [[ "$result" != 0 ]]; then tail -c 8000 "$work"/*.log >&3; fi
 docker exec "$container" dropdb -U postgres --if-exists "$database" >/dev/null
 rm -rf "$work"
 exit "$result"
}
trap cleanup EXIT
query() { docker exec -i "$container" psql -XAt -v ON_ERROR_STOP=1 -U postgres -d "$database" "$@"; }
docker exec "$container" pg_dump -U postgres -d "$source_database" -Fc -n auth -n storage -n garments_erp -n garments_access >"$work/before.dump"
docker exec "$container" createdb -U postgres --template=template0 "$database"
query -c 'create schema extensions; create extension if not exists pgcrypto with schema extensions; create extension if not exists "uuid-ossp" with schema extensions;' >"$work/extensions.log" 2>&1
docker exec -i "$container" pg_restore -U supabase_admin -d "$database" --exit-on-error <"$work/before.dump" >"$work/restore.log" 2>&1
# First install has no reporting function, even if the local source DB already did.
query -c 'drop function if exists public.get_lab_dip_report();' >"$work/reset.log" 2>&1
query <"$migration" >"$work/fresh.log" 2>&1
query -c 'drop function public.get_lab_dip_report();' >"$work/reset-manual.log" 2>&1
query <database/tests/reporting-manual.sql >"$work/manual.log" 2>&1
query -c "create table public.ci_reporting_identity as select 'public.get_lab_dip_report()'::regprocedure::oid id, pg_get_functiondef('public.get_lab_dip_report()'::regprocedure) definition;" >"$work/identity.log" 2>&1
# Existing manual installation with the deployed definition and exact grants.
query <"$migration" >"$work/existing.log" 2>&1
query >"$work/assertions.log" 2>&1 <<'SQL'
do $$ begin
 if not exists(select 1 from public.ci_reporting_identity where id='public.get_lab_dip_report()'::regprocedure::oid and definition=pg_get_functiondef(id)) then raise exception 'Reconciliation dropped or changed reporting RPC'; end if;
 if has_function_privilege('anon','public.get_lab_dip_report()','EXECUTE') or has_function_privilege('authenticated','public.get_lab_dip_report()','EXECUTE') or not has_function_privilege('service_role','public.get_lab_dip_report()','EXECUTE') then raise exception 'Reporting execution boundary mismatch'; end if;
 if not exists(select 1 from pg_proc where oid='public.get_lab_dip_report()'::regprocedure and provolatile='s' and not prosecdef and proconfig=array['search_path=""']) then raise exception 'Reporting RPC must be stable/invoker with empty search_path'; end if;
end $$;
SQL
query <database/tests/reporting.sql >"$work/semantics.log" 2>&1
# A real SET ROLE invocation must fail rather than relying only on ACL inspection.
for role in anon authenticated; do
 if query -c "set role $role; select public.get_lab_dip_report();" >"$work/denied-$role.log" 2>&1; then echo "FAIL: $role can execute reporting RPC" >&2; exit 1; fi
 grep -q 'permission denied for function get_lab_dip_report' "$work/denied-$role.log"
done
query -c 'set role service_role; select jsonb_typeof(public.get_lab_dip_report());' >"$work/service.log" 2>&1
echo 'PASS reporting fresh/manual reconciliation, stable function identity, query semantics, ordering, nulls and restricted execution'
