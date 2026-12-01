#!/usr/bin/env bash
# Replay the actual four pending files against a populated pre-Item database.
# Every command targets a disposable clone in the fixed local CI container.
set -euo pipefail
cd "$(dirname "$0")/../.."
node scripts/ci/assert-test-db.mjs
container=${ITEM_HIERARCHY_TEST_CONTAINER:-supabase_db_garments-erp-ci}
source_database=$(node -p "new URL(process.env.TEST_DATABASE_URL).pathname.slice(1)")
database=erp_ci_item_release
work=$(mktemp -d)
cleanup() {
  result=$?
  if [[ "$result" != 0 ]]; then tail -c 8000 "$work"/*.log; fi
  docker exec "$container" dropdb -U postgres --if-exists "$database" >/dev/null
  rm -rf "$work"
  exit "$result"
}
trap cleanup EXIT
query() { docker exec -i "$container" psql -XAt -v ON_ERROR_STOP=1 -U postgres -d "$database" "$@"; }
cli() { npx --yes supabase@2.122.0 "$@" --workdir "$work" --db-url "${TEST_DATABASE_URL%/*}/$database?sslmode=disable"; }
docker exec "$container" pg_dump -U postgres -d "$source_database" -Fc -n auth -n storage -n garments_erp -n garments_access >"$work/before.dump"
docker exec "$container" createdb -U postgres --template=template0 "$database"
query -c 'create schema extensions; create extension if not exists pgcrypto with schema extensions; create extension if not exists "uuid-ossp" with schema extensions;' >"$work/extensions.log" 2>&1
docker exec -i "$container" pg_restore -U supabase_admin -d "$database" --exit-on-error <"$work/before.dump" >"$work/restore.log" 2>&1
mkdir -p "$work/supabase/migrations"
# Keep this historical release fixture bounded to its four Item migrations.
# Newer files are applied by test-database.sh in the full schema replay.
for file in supabase/migrations/*.sql; do
  version=${file##*/}; version=${version%%_*}
  if [[ "$version" > 20261130060205 ]]; then continue; fi
  cp "$file" "$work/supabase/migrations/"
done
{
  echo 'create schema if not exists supabase_migrations;'
  echo 'create table if not exists supabase_migrations.schema_migrations(version text primary key,name text,statements text[]);'
  for file in supabase/migrations/*.sql; do
    version=${file##*/}; version=${version%%_*}
    if [[ "$version" < 20261129143925 ]]; then
      printf "insert into supabase_migrations.schema_migrations(version) values ('%s') on conflict do nothing;\n" "$version"
    fi
  done
  echo "insert into garments_access.app_role(key,name) values ('ci_item_catalogue','Populated migration permission');"
  echo "insert into garments_access.app_role_resource_permission(app_role_id,app_resource_id,can_view,can_create,can_edit) select role.id,r.id,true,true,true from garments_access.app_role role,garments_access.app_resource r where role.key='ci_item_catalogue' and r.key='productionDesigns';"
  echo "insert into garments_erp.item(id,style_code) values(984501,'Populated Item migration');"
  echo "insert into garments_erp.part_list(id,part) values(984501,'Populated migration Part');"
  echo "insert into garments_erp.item_part(id,item_id,part_list_id) values(984501,984501,984501);"
  echo "insert into garments_erp.variant(id,variant_name) values(984501,'Populated migration Variant');"
  echo "insert into garments_erp.variant_item(id,item_part_id,variant_id) values(984501,984501,984501);"
  echo 'create table public.ci_variant_before as select to_jsonb(v) row from garments_erp.variant v;'
  echo 'create table public.ci_catalogue_before as select to_jsonb(m) row from garments_access.app_resource_table m;'
  echo 'create table public.ci_permissions_before as select to_jsonb(p) row from garments_access.app_role_resource_permission p;'
} | query >"$work/setup.log" 2>&1
[[ "$(query -c "select count(*) from garments_access.app_resource_table m join garments_access.app_resource r on r.id=m.app_resource_id join garments_access.app_db_table t on t.id=m.app_db_table_id where t.table_name='variant' and t.schema_name='garments_erp' and ((r.key='productionItems' and m.relation_type='lookup' and m.can_view and not(m.can_create or m.can_edit or m.can_delete)) or (r.key='productionDesigns' and m.relation_type='primary' and m.can_view and m.can_create and m.can_edit and not m.can_delete))")" == 2 ]]
# Reproduce the exact incident at the late UPDATE, after transactional DDL/DML.
first=20261129143925_item_exclusive_hierarchy.sql
sed "s/relation_type='detail'/relation_type='owned'/" "supabase/migrations/$first" >"$work/supabase/migrations/$first"
if cli db push --yes >"$work/failure.log" 2>&1; then
  echo 'FAIL: unsupported owned relation type was accepted' >&2; exit 1
fi
grep -q app_resource_table_relation_type_check "$work/failure.log"
[[ "$(query -c "select count(*) from supabase_migrations.schema_migrations where version>='20261129143925'")" == 0 ]]
[[ "$(query -c "select count(*) from information_schema.columns where table_schema='garments_erp' and table_name='variant' and column_name='item_id'")" == 0 ]]
[[ "$(query -c "select count(*) from ((select row from public.ci_catalogue_before except select to_jsonb(m) from garments_access.app_resource_table m) union all (select to_jsonb(m) from garments_access.app_resource_table m except select row from public.ci_catalogue_before)) changes")" == 0 ]]
[[ "$(query -c "select count(*) from ((select row from public.ci_variant_before except select to_jsonb(v) from garments_erp.variant v) union all (select to_jsonb(v) from garments_erp.variant v except select row from public.ci_variant_before)) changes")" == 0 ]]
cp "supabase/migrations/$first" "$work/supabase/migrations/$first"
cli db push --yes >"$work/retry.log" 2>&1
[[ "$(query -c "select string_agg(version,',' order by version) from supabase_migrations.schema_migrations where version>='20261129143925'")" == '20261129143925,20261129143926,20261129143927,20261130060205' ]]
[[ "$(query -c "select count(*) from garments_erp.variant v join garments_erp.variant_item vi on vi.variant_id=v.id join garments_erp.item_part p on p.id=vi.item_part_id where v.id=984501 and v.item_id=984501 and vi.id=984501 and p.id=984501 and v.variant_name='Populated migration Variant'")" == 1 ]]
query < database/tests/item-access-catalogue-after.sql >"$work/after.log" 2>&1
# Only the two intentional mappings may change; roles and all other mappings survive.
[[ "$(query -c "select count(*) from ((select row-'updated_at' from public.ci_catalogue_before where (row->>'id')::bigint not in (select m.id from garments_access.app_resource_table m join garments_access.app_resource r on r.id=m.app_resource_id join garments_access.app_db_table t on t.id=m.app_db_table_id where r.key in ('productionItems','productionDesigns') and t.schema_name='garments_erp' and t.table_name='variant') except select to_jsonb(m)-'updated_at' from garments_access.app_resource_table m) union all (select to_jsonb(m)-'updated_at' from garments_access.app_resource_table m where m.id not in (select m.id from garments_access.app_resource_table m join garments_access.app_resource r on r.id=m.app_resource_id join garments_access.app_db_table t on t.id=m.app_db_table_id where r.key in ('productionItems','productionDesigns') and t.schema_name='garments_erp' and t.table_name='variant') except select row-'updated_at' from public.ci_catalogue_before)) changes")" == 0 ]]
[[ "$(query -c "select count(*) from ((select row from public.ci_permissions_before except select to_jsonb(p) from garments_access.app_role_resource_permission p) union all (select to_jsonb(p) from garments_access.app_role_resource_permission p except select row from public.ci_permissions_before)) changes")" == 0 ]]
query -c 'create table public.ci_catalogue_after as select to_jsonb(m) row from garments_access.app_resource_table m;' >/dev/null
cli db push --yes >"$work/repeated.log" 2>&1
[[ "$(query -c "select count(*) from ((select row from public.ci_catalogue_after except select to_jsonb(m) from garments_access.app_resource_table m) union all (select to_jsonb(m) from garments_access.app_resource_table m except select row from public.ci_catalogue_after)) changes")" == 0 ]]
echo 'PASS populated Item migration CLI order, exact owned failure, rollback, detail/lookup mappings, unchanged grants and repeat no-op'
