-- Real deferred relationship enforcement; all fixtures roll back.
begin;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000001"}',true);
insert into garments_erp.stage_type(id,name) overriding system value values(8877001,'Scoped validation');
insert into garments_erp.stage(id,name,abbr,sort_order,stage_type_id,track_pieces) overriding system value
values(8877001,'Scoped tracked','SCV',-10000,8877001,true),(8877002,'Scoped untracked','SCU',-9999,8877001,false);
insert into garments_erp.part_list(id,part) overriding system value values(8877001,'Scoped Body');
insert into garments_erp.size_list(id,size) overriding system value values(8877001,'Scoped M');
insert into garments_erp.item(id,style_code) overriding system value
values(8877001,'SCOPE-A'),(8877002,'SCOPE-B'),(8877003,'SCOPE-C'),(8877004,'SCOPE-D');
insert into garments_erp.variant(id,item_id,variant_name) overriding system value
select id,id,'Scoped variant' from garments_erp.item where id between 8877001 and 8877003;
insert into garments_erp.item_part(id,item_id,part_list_id) overriding system value
select id,id,8877001 from garments_erp.item where id between 8877001 and 8877003;
insert into garments_erp.variant_item(id,item_part_id,variant_id) overriding system value
select id,id,id from garments_erp.item where id between 8877001 and 8877003;
insert into garments_erp.item_size_list(id,item_id,size_list_id) overriding system value
select id,id,8877001 from garments_erp.item where id between 8877001 and 8877003;
insert into garments_erp.production(id,item_part_id) overriding system value
select id,id from garments_erp.item where id between 8877001 and 8877003;
insert into garments_erp.task_board_data(production_id)
select id from garments_erp.production where id between 8877001 and 8877003;
insert into garments_erp.job(id,production_id,stage_id,job_code,latest) overriding system value
select id,id,case when id=8877003 then 8877002 else 8877001 end,'SCOPE-'||id,true
from garments_erp.production where id between 8877001 and 8877003;
insert into garments_erp.job_item_status_list(job_id)
select id from garments_erp.job where id between 8877001 and 8877003;
insert into garments_erp.variant_item_per_job(id,job_id,variant_item_id) overriding system value
select id,id,id from garments_erp.job where id between 8877001 and 8877003;
set constraints all immediate;
set constraints all deferred;

create function pg_temp.reject_related(command text, expected text) returns void language plpgsql as $$
begin
 begin
  execute command;
  set constraints all immediate;
  raise exception 'TEST: invalid relationship was accepted' using errcode='XX000';
 exception when raise_exception then
  if sqlerrm<>expected then raise;end if;
 end;
end $$;
select pg_temp.reject_related(
 'insert into garments_erp.variant_item_per_job(job_id,variant_item_id) values(8877001,8877002)',
 'Job variants must belong to the production item part');
select pg_temp.reject_related(
 'insert into garments_erp.stage_pieces(variant_item_per_job_id,item_size_list_id,pieces_stock_in,pieces_stock_out) values(8877001,8877002,1,0)',
 'Stage size must belong to the job item');
select pg_temp.reject_related(
 'insert into garments_erp.stage_pieces(variant_item_per_job_id,item_size_list_id,pieces_stock_in,pieces_stock_out) values(8877003,8877003,1,0)',
 'This stage does not track production pieces');
insert into garments_erp.stage_pieces(variant_item_per_job_id,item_size_list_id,pieces_stock_in,pieces_stock_out)
values(8877001,8877001,10,0),(8877002,8877002,12,0);
set constraints all immediate;
set constraints all deferred;
select pg_temp.reject_related(
 'update garments_erp.stage_pieces set item_size_list_id=8877002 where variant_item_per_job_id=8877001',
 'Stage size must belong to the job item');
select pg_temp.reject_related(
 'update garments_erp.item_size_list set item_id=8877004 where id=8877001',
 'Stage size must belong to the job item');
-- The optimized snapshot keeps the exact document/revision contract.
do $$ declare record jsonb; expected jsonb;begin
 for record in select value from jsonb_array_elements(public.erp_production_snapshot()->'records') loop
  expected:=garments_erp.production_document((record->'production'->>'id')::bigint);
  if record-'revision' is distinct from expected or record->>'revision' is distinct from md5(expected::text)
  then raise exception 'TEST: Production snapshot document/revision changed';end if;
 end loop;
end $$;
-- Bulk workspace casts preserve exact reference JSON (including nulls and
-- non-ID bigint values), while the special lab-dip projection stays intact.
do $$ declare snapshot jsonb; table_name text; expected jsonb;begin
 snapshot:=public.erp_production_workspace();
 for table_name in select key from jsonb_each(snapshot) entry
  where jsonb_typeof(value)='array' and key not in ('contacts','employee','attachments')
   and exists(select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where n.nspname='garments_erp' and c.relname=entry.key and c.relkind='r') loop
  execute format('select coalesce(jsonb_agg(garments_erp.fabric_json(%L,to_jsonb(x)) order by x.id),''[]''::jsonb) from garments_erp.%I x',table_name,table_name) into expected;
  if snapshot->table_name is distinct from expected
  then raise exception 'TEST: Workspace JSON changed for %',table_name;end if;
 end loop;
end $$;
delete from garments_erp.stage_pieces where variant_item_per_job_id=8877001;
set constraints all immediate;
rollback;
