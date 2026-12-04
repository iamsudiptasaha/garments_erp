#!/usr/bin/env bash
# Populated replay on a disposable local clone; exact historical title mappings.
set -euo pipefail
exec 3>&1
cd "$(dirname "$0")/../.."
node scripts/ci/assert-test-db.mjs
container=${ITEM_HIERARCHY_TEST_CONTAINER:-supabase_db_garments-erp-ci}
source_database=$(node -p "new URL(process.env.TEST_DATABASE_URL).pathname.slice(1)")
database=erp_ci_employee_document_release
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
query >"$work/fixture.log" 2>&1 <<'SQL'
insert into garments_erp.contacts(id,company_name) values(987601,'Legacy employee migration'),(987602,'Duplicate title migration');
insert into garments_erp.contact_purpose(id,type) values(987601,'Legacy employee migration');
insert into garments_erp.attachments(id,filename) values(987601,'legacy-first.pdf'),(987602,'legacy-second.pdf');
insert into garments_erp.employee(id,contacts_id,contact_purpose_id,supporting_document_1_title,supporting_document_2_title,supporting_document_1_upload,supporting_document_2_upload)
 values(987601,987601,987601,'Unmapped legacy wording','Different historic title',987601,987602);
insert into garments_erp.employee(id,contacts_id,contact_purpose_id,supporting_document_1_title,supporting_document_2_title)
 values(987602,987602,987601,'Unmapped legacy wording','   ');
create table public.ci_employee_expected_types as
 select title from (select supporting_document_1_title as title from garments_erp.employee union select supporting_document_2_title from garments_erp.employee) titles
 where nullif(btrim(title),'') is not null;
update garments_erp.employee_status set is_archived=true,archived_at=now(),is_active=false where employee_id=987601;
create table public.ci_employee_before as select to_jsonb(e) as document from garments_erp.employee e where id=987601;
create table public.ci_employee_status_before as select to_jsonb(s) as document from garments_erp.employee_status s where employee_id=987601;
SQL
if [[ "${1:-}" == --correction ]]; then
  migration=supabase/migrations/20261203191924_employee_document_types_single_source.sql
else
  migration=supabase/migrations/20261203174759_employee_document_types.sql
fi
query <"$migration" >"$work/migration.log" 2>&1
query >"$work/assertions.log" 2>&1 <<'SQL'
do $$
begin
 if not exists(select 1 from garments_erp.employee e cross join public.ci_employee_before b
  where e.id=987601 and (to_jsonb(e)-array['supporting_document_type_id_1','supporting_document_type_id_2'])=(b.document-array['supporting_document_type_id_1','supporting_document_type_id_2'])
   and e.supporting_document_type_id_1=(select id from garments_erp.supporting_document_type where name=e.supporting_document_1_title)
   and e.supporting_document_type_id_2=(select id from garments_erp.supporting_document_type where name=e.supporting_document_2_title))
 then raise exception 'Migration changed legacy employee fields, titles, attachment slots or timestamps';end if;
 if not exists(select 1 from garments_erp.employee_status s cross join public.ci_employee_status_before b
   where s.employee_id=987601 and to_jsonb(s)=b.document)
 then raise exception 'Migration changed archived employee status';end if;
 if (select count(*) from garments_erp.attachments where id in (987601,987602))<>2
 or exists(select title from public.ci_employee_expected_types except select name from garments_erp.supporting_document_type)
 or not exists(select 1 from garments_erp.employee e where id=987602
   and supporting_document_type_id_1=(select id from garments_erp.supporting_document_type where name='Unmapped legacy wording')
   and supporting_document_type_id_2 is null and supporting_document_2_title='   ')
 then raise exception 'Migration deleted attachments or failed to seed distinct historical titles';end if;
 if has_table_privilege('authenticated','garments_erp.supporting_document_type','INSERT')
 or has_table_privilege('anon','garments_erp.supporting_document_type','SELECT')
 or not (select relrowsecurity from pg_class where oid='garments_erp.supporting_document_type'::regclass)
 then raise exception 'Document master exposed without guarded access';end if;
end $$;
SQL
echo 'PASS employee document migration preserves archived legacy titles, both attachment slots and timestamps with exact title mappings'
