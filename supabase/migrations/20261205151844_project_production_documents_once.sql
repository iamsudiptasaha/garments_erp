-- Resolve reviewed bigint projections once at migration time, instead of metadata
-- introspection for every row in every list document. Function identity/ACLs stay intact.
begin;
do $migration$
declare definition text:=pg_get_functiondef('garments_erp.production_document(bigint)'::regprocedure);
 spec record; casts text; needle text; projection text;
begin
 for spec in select * from (values ('production','p'),('item_part','ip'),('item','it'),('task_board_data','b'),('job','j'),('job_item_status_list','s'),('job_transition_log','l')) x(table_name,alias) loop
  select string_agg(format('%L,%I.%I::text',a.attname,spec.alias,a.attname),',' order by a.attnum) into casts
  from pg_catalog.pg_attribute a where a.attrelid=pg_catalog.to_regclass('garments_erp.'||spec.table_name)
   and a.atttypid='pg_catalog.int8'::pg_catalog.regtype and a.attnum>0 and not a.attisdropped;
  needle:=format('garments_erp.fabric_json(%L,to_jsonb(%s))',spec.table_name,spec.alias);
  if position(needle in definition)=0 then raise exception 'Production document projection changed: %',spec.table_name;end if;
  projection:=format('(to_jsonb(%I)||jsonb_build_object(%s))',spec.alias,coalesce(casts,''));
  definition:=replace(definition,needle,projection);
 end loop;
 execute definition;
end $migration$;
-- Future columns on these seven relations must retain projection/reference parity.
commit;
