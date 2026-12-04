begin;
-- Schema is absent from canonical fresh replay. Abort rather than testing real records.
do $$ begin
  if exists(select 1 from pg_namespace where nspname='erp_sandbox') then
    raise exception 'Sandbox fixture requires an absent schema';
  end if;
end $$;
create schema erp_sandbox;
create table erp_sandbox.item(id bigint generated always as identity primary key, name text not null);
create table erp_sandbox.item_part(id bigint primary key, item_id bigint references erp_sandbox.item);
insert into erp_sandbox.item(name) values('synthetic retained item');
insert into erp_sandbox.item_part values(1,1);
create function erp_sandbox.test_lookup() returns bigint language sql security definer
set search_path='' as $$ select id from erp_sandbox.item limit 1 $$;
grant usage on schema erp_sandbox to anon,authenticated;
grant all on all tables in schema erp_sandbox to anon,authenticated;
grant all on all sequences in schema erp_sandbox to anon,authenticated;
grant execute on all functions in schema erp_sandbox to anon,authenticated;
alter default privileges for role postgres in schema erp_sandbox grant all on tables to anon,authenticated;
alter default privileges for role postgres in schema erp_sandbox grant all on sequences to anon,authenticated;
alter default privileges for role postgres in schema erp_sandbox grant execute on functions to anon,authenticated;
grant usage on schema erp_sandbox to service_role;
grant select on erp_sandbox.item to service_role;
-- Prove the pre-migration access problem at the role boundary.
set local role authenticated;
select * from erp_sandbox.item;
update erp_sandbox.item set name='synthetic retained item' where id=1;
reset role;
