#!/usr/bin/env bash
# Replay only on disposable local clones. Never repair ambiguous history implicitly.
set -euo pipefail
cd "$(dirname "$0")/../.."
node scripts/ci/assert-test-db.mjs
container=${ITEM_HIERARCHY_TEST_CONTAINER:-supabase_db_garments-erp-ci}
source_database=$(node -p "new URL(process.env.TEST_DATABASE_URL).pathname.slice(1)")
database=erp_ci_shared_part_release
migration=supabase/migrations/20261202183445_shared_item_structure_lock.sql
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
docker exec "$container" pg_dump -U postgres -d "$source_database" -Fc -n auth -n storage -n garments_erp -n garments_access >"$work/before.dump"
clone() {
 docker exec "$container" dropdb -U postgres --if-exists "$database" >"$work/reset.log" 2>&1
 docker exec "$container" createdb -U postgres --template=template0 "$database"
 query -c 'create schema extensions; create extension if not exists pgcrypto with schema extensions; create extension if not exists "uuid-ossp" with schema extensions;' >"$work/extensions.log" 2>&1
 docker exec -i "$container" pg_restore -U supabase_admin -d "$database" --exit-on-error <"$work/before.dump" >"$work/restore.log" 2>&1
}
clone
query >"$work/safe-fixture.log" 2>&1 <<'SQL'
begin;
insert into garments_erp.item(id,style_code) values(987501,'Shared migration draft'),(987502,'Shared migration historical');
insert into garments_erp.variant(id,item_id,variant_name) values(987501,987501,'Blue'),(987502,987501,'Red'),(987503,987502,'Historical');
insert into garments_erp.part_list(id,part) values(987501,'Shared migration body'),(987502,'Historical body');
insert into garments_erp.item_part(id,item_id,part_list_id) values(987501,987501,987501),(987502,987502,987502);
insert into garments_erp.variant_item(id,item_part_id,variant_id) values(987501,987501,987501),(987502,987502,987503);
insert into garments_erp.size_list(id,size) values(987501,'Migration size');
insert into garments_erp.item_size_list(id,item_id,size_list_id) values(987502,987502,987501);
insert into garments_erp.item_cut_ratio(item_size_list_id,pieces) values(987502,7);
insert into garments_erp.production(id,item_part_id) overriding system value values(987502,987502);
insert into garments_erp.job(id,production_id,stage_id,job_code,latest) values(987502,987502,(select id from garments_erp.stage where abbr='RFP'),'MIGRATION-RFP',true);
insert into garments_erp.variant_item_per_job(id,variant_item_id,job_id) values(987502,987502,987502);
insert into garments_erp.stage_pieces(variant_item_per_job_id,item_size_list_id,pieces_stock_in,pieces_stock_out) values(987502,987502,7,3);
insert into garments_erp.task_board_data(production_id) values(987502);
insert into garments_erp.job_item_status_list(job_id) values(987502);
commit;
create table public.ci_shared_history as select to_jsonb(j) row from garments_erp.job j where id=987502;
SQL
query <"$migration" >"$work/migrate.log" 2>&1
[[ "$(query -c 'select count(*) from garments_erp.variant_item where item_part_id=987501')" == 2 ]]
[[ "$(query -c 'select count(*) from garments_erp.variant_item where id in (987501,987502)')" == 2 ]]
[[ "$(query -c 'select is_locked from garments_erp.item where id=987502')" == t ]]
[[ "$(query -c 'select is_locked from garments_erp.item where id=987501')" == f ]]
[[ "$(query -c 'select count(*) from public.ci_shared_history h join garments_erp.job j on j.id=987502 and h.row=to_jsonb(j)')" == 1 ]]
[[ "$(query -c 'select pieces_stock_in||'"'"'/'"'"'||pieces_stock_out from garments_erp.stage_pieces where variant_item_per_job_id=987502')" == 7/3 ]]
clone
query >"$work/conflict-fixture.log" 2>&1 <<'SQL'
begin;
insert into garments_erp.item(id,style_code) values(987501,'Legacy exclusive duplicate');
insert into garments_erp.variant(id,item_id,variant_name) values(987501,987501,'Blue'),(987502,987501,'Red');
insert into garments_erp.part_list(id,part) values(987501,'Legacy body');
insert into garments_erp.item_part(id,item_id,part_list_id) values(987501,987501,987501),(987502,987501,987501);
insert into garments_erp.variant_item(id,item_part_id,variant_id) values(987501,987501,987501),(987502,987502,987502);
commit;
SQL
if query <"$migration" >"$work/conflict.log" 2>&1; then echo 'FAIL: conflicting historical identities were merged' >&2;exit 1;fi
grep -q 'requires explicit legacy Part reconciliation' "$work/conflict.log"
[[ "$(query -c "select count(*) from information_schema.columns where table_schema='garments_erp' and table_name='item' and column_name='structure_revision'")" == 0 ]]
[[ "$(query -c 'select count(*) from garments_erp.item_part where item_id=987501')" == 2 ]]
[[ "$(query -c 'select count(*) from garments_erp.variant_item where id in (987501,987502)')" == 2 ]]
echo 'PASS shared-Part migration draft expansion, historical lock, unchanged Job/stock identities and conflict rollback'
