-- Same four production invariants, scoped to the old/new records' Jobs.
-- Forward only; no quantity rule, permission, identity or history change.
begin;
set local lock_timeout='10s';
lock table garments_erp.production,garments_erp.job,garments_erp.variant_item_per_job,
 garments_erp.stage_pieces,garments_erp.variant_item,garments_erp.item_part,
 garments_erp.item_size_list,garments_erp.stage,garments_erp.challan_job_item,
 garments_erp.challan_job_item_pieces in share row exclusive mode;

-- Fail on pre-existing invalid data; never hide it by narrowing validation.
do $$ begin
 if exists(select 1 from garments_erp.variant_item_per_job l join garments_erp.job j on j.id=l.job_id
  join garments_erp.production pr on pr.id=j.production_id join garments_erp.variant_item vi on vi.id=l.variant_item_id
  where pr.item_part_id<>vi.item_part_id)
 or exists(select 1 from garments_erp.stage_pieces p join garments_erp.variant_item_per_job l on l.id=p.variant_item_per_job_id
  join garments_erp.variant_item vi on vi.id=l.variant_item_id join garments_erp.item_part ip on ip.id=vi.item_part_id
  join garments_erp.item_size_list sz on sz.id=p.item_size_list_id where ip.item_id<>sz.item_id)
 or exists(select 1 from garments_erp.stage_pieces p join garments_erp.variant_item_per_job l on l.id=p.variant_item_per_job_id
  join garments_erp.job j on j.id=l.job_id join garments_erp.stage s on s.id=j.stage_id where s.pp_stage or not s.track_pieces)
 or exists(select 1 from garments_erp.challan_job_item_pieces p join garments_erp.challan_job_item c on c.id=p.challan_job_item_id
  join garments_erp.variant_item_per_job l on l.id=c.variant_item_per_job_id join garments_erp.variant_item vi on vi.id=l.variant_item_id
  join garments_erp.item_part ip on ip.id=vi.item_part_id join garments_erp.item_size_list sz on sz.id=p.item_size_list_id
  where ip.item_id<>sz.item_id)
 then raise exception 'Resolve invalid production relationships before scoped validation';end if;
end $$;

-- Existing unique keys cover the forward Job -> assignment -> quantity path.
-- These reverse indexes bound the existing Size/Variant mutation trigger paths.
create index stage_pieces_size_validation_idx on garments_erp.stage_pieces(item_size_list_id);
create index assignment_variant_validation_idx on garments_erp.variant_item_per_job(variant_item_id,job_id);
create index challan_piece_size_validation_idx on garments_erp.challan_job_item_pieces(item_size_list_id);

create or replace function garments_erp.check_production_variant_links() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
 o jsonb; n jsonb; ids bigint[]; jobs bigint[];
begin
 if tg_op<>'INSERT' then o:=to_jsonb(old);end if;
 if tg_op<>'DELETE' then n:=to_jsonb(new);end if;
 select array_agg(distinct (r->>'id')::bigint) into ids from (values(o),(n)) rows(r) where r->>'id' is not null;
 case tg_table_name
 when 'production' then
  select array_agg(j.id) into jobs from garments_erp.job j where j.production_id=any(ids);
 when 'job' then jobs:=ids;
 when 'variant_item_per_job' then
  select array_agg(distinct (r->>'job_id')::bigint) into jobs from (values(o),(n)) rows(r) where r->>'job_id' is not null;
 when 'variant_item' then
  select array_agg(distinct l.job_id) into jobs from garments_erp.variant_item_per_job l where l.variant_item_id=any(ids);
 when 'item_part' then
  select array_agg(j.id) into jobs from garments_erp.production pr join garments_erp.job j on j.production_id=pr.id where pr.item_part_id=any(ids);
 when 'stage' then
  select array_agg(j.id) into jobs from garments_erp.job j where j.stage_id=any(ids);
 when 'item_size_list' then
  select array_agg(distinct job_id) into jobs from (
   select l.job_id from garments_erp.stage_pieces p join garments_erp.variant_item_per_job l on l.id=p.variant_item_per_job_id where p.item_size_list_id=any(ids)
   union all
   select l.job_id from garments_erp.challan_job_item_pieces p join garments_erp.challan_job_item c on c.id=p.challan_job_item_id
    join garments_erp.variant_item_per_job l on l.id=c.variant_item_per_job_id where p.item_size_list_id=any(ids)
  ) affected;
 when 'stage_pieces' then
  select array_agg(distinct l.job_id) into jobs from garments_erp.variant_item_per_job l
   where l.id in ((o->>'variant_item_per_job_id')::bigint,(n->>'variant_item_per_job_id')::bigint);
 when 'challan_job_item' then
  select array_agg(distinct l.job_id) into jobs from garments_erp.variant_item_per_job l
   where l.id in ((o->>'variant_item_per_job_id')::bigint,(n->>'variant_item_per_job_id')::bigint);
 when 'challan_job_item_pieces' then
  select array_agg(distinct l.job_id) into jobs from garments_erp.challan_job_item c
   join garments_erp.variant_item_per_job l on l.id=c.variant_item_per_job_id
   where c.id in ((o->>'challan_job_item_id')::bigint,(n->>'challan_job_item_id')::bigint);
 else raise exception 'Unreviewed production relationship trigger source';
 end case;
 if coalesce(cardinality(jobs),0)=0 then return null;end if;
 if exists(select 1 from garments_erp.variant_item_per_job l join garments_erp.job j on j.id=l.job_id
   join garments_erp.production pr on pr.id=j.production_id join garments_erp.variant_item vi on vi.id=l.variant_item_id
   where l.job_id=any(jobs) and pr.item_part_id<>vi.item_part_id)
 then raise exception 'Job variants must belong to the production item part';end if;
 if exists(select 1 from garments_erp.variant_item_per_job l join garments_erp.stage_pieces p on p.variant_item_per_job_id=l.id
   join garments_erp.variant_item vi on vi.id=l.variant_item_id join garments_erp.item_part ip on ip.id=vi.item_part_id
   join garments_erp.item_size_list sz on sz.id=p.item_size_list_id where l.job_id=any(jobs) and ip.item_id<>sz.item_id)
 then raise exception 'Stage size must belong to the job item';end if;
 if exists(select 1 from garments_erp.variant_item_per_job l join garments_erp.stage_pieces p on p.variant_item_per_job_id=l.id
   join garments_erp.job j on j.id=l.job_id join garments_erp.stage s on s.id=j.stage_id
   where l.job_id=any(jobs) and (s.pp_stage or not s.track_pieces))
 then raise exception 'This stage does not track production pieces';end if;
 if exists(select 1 from garments_erp.variant_item_per_job l join garments_erp.challan_job_item c on c.variant_item_per_job_id=l.id
   join garments_erp.challan_job_item_pieces p on p.challan_job_item_id=c.id
   join garments_erp.variant_item vi on vi.id=l.variant_item_id join garments_erp.item_part ip on ip.id=vi.item_part_id
   join garments_erp.item_size_list sz on sz.id=p.item_size_list_id where l.job_id=any(jobs) and ip.item_id<>sz.item_id)
 then raise exception 'Challan size must belong to the line item';end if;
 return null;
end $$;
-- Production read latency is CPU dominated: compute each immutable snapshot
-- document once, then reuse that identical JSON for the established revision.
CREATE OR REPLACE FUNCTION garments_erp.production_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if not garments_access.has_screen_permission('productionJobs','view') then raise exception 'Production access required' using errcode='42501';end if;
 return jsonb_build_object('records',(with documents as materialized (select p.id,garments_erp.production_document(p.id) document from garments_erp.production p) select coalesce(jsonb_agg(document||jsonb_build_object('revision',md5(document::text)) order by id),'[]') from documents),
 'stages',(select coalesce(jsonb_agg(garments_erp.fabric_json('stage',to_jsonb(s)) order by sort_order),'[]') from garments_erp.stage s),
 'statuses',(select coalesce(jsonb_agg(garments_erp.fabric_json('item_status_list',to_jsonb(s)) order by id),'[]') from garments_erp.item_status_list s),
 'flags',(select coalesce(jsonb_agg(garments_erp.fabric_json('flags_list',to_jsonb(f)) order by id),'[]') from garments_erp.flags_list f),
 'employees',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id::text,'name',c.company_name,'code',e.employee_code) order by e.id),'[]')
   from garments_erp.employee_with_status e join garments_erp.contacts c on c.id=e.contacts_id where e.is_active),
 'verifiers',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id::text,'name',c.company_name,'email',a.email) order by e.id),'[]')
   from garments_erp.employee_with_status e join garments_erp.contacts c on c.id=e.contacts_id
   join garments_access.app_user u on u.employee_id=e.id join auth.users a on a.id=u.user_id
   where garments_access.production_user_allowed(u.user_id,'edit')));
end $function$;

-- Stable caller permission is constant throughout this statement, not per Contact.
CREATE OR REPLACE FUNCTION garments_erp.production_workspace()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb:='{}';t text;rows jsonb;casts text;keys text[]:=array(select jsonb_object_keys(garments_erp.production_setup_contract())); jobs boolean:=garments_access.has_screen_permission('productionJobs','view'); workers boolean:=garments_access.has_screen_permission('productionWorkers','view');
begin
 if not jobs and not exists(select 1 from unnest(keys) k where garments_access.has_screen_permission(k,'view')) then raise exception 'Production access required' using errcode='42501';end if;
 -- Closed table allowlist plus current per-screen permission. No HR/contact documents or storage paths.
 for t in select distinct d.table_name from garments_access.app_db_table d
 join garments_access.app_resource_table m on m.app_db_table_id=d.id
 join garments_access.app_resource r on r.id=m.app_resource_id
 where d.schema_name='garments_erp' and r.key=any(keys) and m.can_view and garments_access.has_screen_permission(r.key,'view')
 and d.table_name=any(array['item','item_part','item_size_list','item_cut_ratio','variant','variant_item','production_checklist','part_list','size_list','stage','stage_type','product_type_list','gender','flags_list','job_worker','item_status_list','brand_list','contact_purpose','lab_dip','lab_dip_version','lab_dip_version_status','color_map','color_map_by_brand'])
 union select unnest(case when jobs then array['item','item_part','item_size_list','item_cut_ratio','variant','variant_item','production_checklist','part_list','size_list','stage','stage_type','item_status_list','flags_list','brand_list','job_worker','job','job_item_status_list','variant_item_per_job','stage_pieces','production','task_board_data','job_assignees','task_board_data_flag','job_transition_log'] else array[]::text[] end)
 loop
  if t='lab_dip_version' then
   -- This table has additional current-version fields; preserve its reviewed helper.
   execute format('select coalesce(jsonb_agg(garments_erp.fabric_json(%L,to_jsonb(x)) order by x.id),''[]''::jsonb) from garments_erp.%I x',t,t) into rows;
  else
   -- Other allowlisted workspace tables only stringify bigint columns. Resolve
   -- their metadata once per table, not once for every row/column.
   select string_agg(format('%L,x.%I::text',a.attname,a.attname),',' order by a.attnum) into casts
   from pg_catalog.pg_attribute a where a.attrelid=pg_catalog.to_regclass('garments_erp.'||t)
    and a.atttypid='pg_catalog.int8'::pg_catalog.regtype and a.attnum>0 and not a.attisdropped;
   execute format('select coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object(%s) order by x.id),''[]''::jsonb) from garments_erp.%I x',coalesce(casts,''),t) into rows;
  end if;
  result:=result||jsonb_build_object(t,rows);
 end loop;
 -- Contacts only supply linked labels, never contact children or financial details.
 if jobs or workers then
 result:=result||jsonb_build_object('contacts',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id::text,'company_name',c.company_name)),'[]') from garments_erp.contacts c where workers or exists(select 1 from garments_erp.job_worker w where w.contacts_id=c.id)));
 end if;
 if jobs then
 result:=result||jsonb_build_object('employee',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id::text,'name',c.company_name,'employee_code',e.employee_code,'is_active',true) order by e.id),'[]') from garments_erp.employee_with_status e join garments_erp.contacts c on c.id=e.contacts_id where e.is_active),
 'production_records',(garments_erp.production_snapshot()->'records'));
 end if;
 if jobs or garments_access.has_screen_permission('productionItems','view') then
 result:=result||jsonb_build_object('production_job_counts',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select p.item_part_id::text,item_count.jobs from garments_erp.production p cross join lateral (select count(*)::integer jobs from garments_erp.job j where j.production_id=p.id) item_count) x));
 end if;
 if jobs or workers then
 result:=result||jsonb_build_object('production_worker_counts',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select job_worker_id::text,count(*)::integer jobs from garments_erp.job where job_worker_id is not null group by job_worker_id) x));
 end if;
 result:=result||jsonb_build_object('attachments',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id::text,'filename',a.filename,'mime_type',a.mime_type)),'[]') from garments_erp.attachments a where a.id::text in(select x->>'image_attachment' from jsonb_array_elements(coalesce(result->'item','[]')) x)),'_live',true);

 if garments_access.has_screen_permission('productionItems','view') then
  result:=result||jsonb_build_object(
   'item_part_fabric',(select coalesce(jsonb_agg(garments_erp.fabric_json('item_part_fabric',to_jsonb(f)) order by f.id),'[]') from garments_erp.item_part_fabric f),
   'fabric_type',(select coalesce(jsonb_agg(garments_erp.fabric_json('fabric_type',to_jsonb(f)) order by f.id),'[]') from garments_erp.fabric_type f),
   'sub_part_list',(select coalesce(jsonb_agg(garments_erp.fabric_json('sub_part_list',to_jsonb(f)) order by f.id),'[]') from garments_erp.sub_part_list f),
   'item_part_fabric_status',(select jsonb_agg(garments_erp.fabric_json('item_part_fabric_status',to_jsonb(f)) order by f.id) from garments_erp.item_part_fabric_status f),
   'fabric_requirement_statuses',(select coalesce(jsonb_agg(jsonb_build_object('id',f.id::text,'status_id',f.item_part_fabric_status_id::text)),'[]') from garments_erp.fabric_plan_estimates f));
 end if;
 return result;
end $function$;
commit;
