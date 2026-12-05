-- Owner confirmed erp_sandbox retired on 4 December 2026.
-- Preserve all objects, rows, constraints, service access and migration history.
-- Absent on fresh installations: do not create a retired schema.
do $retire$
declare
  relation record;
begin
  if not exists (select 1 from pg_namespace where nspname = 'erp_sandbox') then
    return;
  end if;
  revoke all privileges on schema erp_sandbox from public, anon, authenticated;
  revoke all privileges on all tables in schema erp_sandbox from public, anon, authenticated;
  revoke all privileges on all sequences in schema erp_sandbox from public, anon, authenticated;
  revoke all privileges on all functions in schema erp_sandbox from public, anon, authenticated;
  -- Current owner is postgres. Remove future browser grants for this owner only.
  alter default privileges for role postgres in schema erp_sandbox
    revoke all privileges on tables from public, anon, authenticated;
  alter default privileges for role postgres in schema erp_sandbox
    revoke all privileges on sequences from public, anon, authenticated;
  alter default privileges for role postgres in schema erp_sandbox
    revoke execute on functions from public, anon, authenticated;
  for relation in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'erp_sandbox' and c.relkind in ('r', 'p')
  loop
    execute format('alter table erp_sandbox.%I enable row level security', relation.relname);
  end loop;
end
$retire$;
