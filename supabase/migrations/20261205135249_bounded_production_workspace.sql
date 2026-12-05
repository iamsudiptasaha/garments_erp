-- Bounded Production transport. Existing ownership, revisions and write transactions remain authoritative.
begin;
set local lock_timeout='10s';
CREATE OR REPLACE FUNCTION garments_erp.production_workspace_scope(p_parts bigint[],p_details boolean default true)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare item_ids bigint[]; production_ids bigint[]; job_ids bigint[]; link_ids bigint[]; size_ids bigint[]; association_ids bigint[]; predicate text; result jsonb:='{}';t text;rows jsonb;casts text;keys text[]:=array(select jsonb_object_keys(garments_erp.production_setup_contract())); readable text[]:=array(select k from unnest(keys)k where garments_access.has_screen_permission(k,'view')); jobs boolean:=garments_access.has_screen_permission('productionJobs','view'); workers boolean:='productionWorkers'=any(readable);
begin
 if p_parts is null or cardinality(p_parts)>100 then raise exception 'Invalid Production page';end if;
 select coalesce(array_agg(distinct item_id),'{}') into item_ids from garments_erp.item_part where id=any(p_parts);
 select coalesce(array_agg(id),'{}') into production_ids from garments_erp.production where item_part_id=any(p_parts);
 select coalesce(array_agg(id),'{}') into job_ids from garments_erp.job where production_id=any(production_ids) and (p_details or latest);
 select coalesce(array_agg(id),'{}') into link_ids from garments_erp.variant_item_per_job where job_id=any(job_ids);
 select coalesce(array_agg(id),'{}') into size_ids from garments_erp.item_size_list where item_id=any(item_ids);
 select coalesce(array_agg(id),'{}') into association_ids from garments_erp.variant_item where item_part_id=any(p_parts);
 if not jobs and cardinality(readable)=0 then raise exception 'Production access required' using errcode='42501';end if;
 -- Closed table allowlist plus current per-screen permission. No HR/contact documents or storage paths.
 for t in select distinct d.table_name from garments_access.app_db_table d
 join garments_access.app_resource_table m on m.app_db_table_id=d.id
 join garments_access.app_resource r on r.id=m.app_resource_id
 where d.schema_name='garments_erp' and r.key=any(readable) and m.can_view
 and d.table_name=any(array['item','item_part','item_size_list','item_cut_ratio','variant','variant_item','production_checklist','part_list','size_list','stage','stage_type','product_type_list','gender','flags_list','job_worker','item_status_list','brand_list','contact_purpose','lab_dip','lab_dip_version','lab_dip_version_status','color_map','color_map_by_brand'])
 union select unnest(case when jobs then array['item','item_part','item_size_list','item_cut_ratio','variant','variant_item','production_checklist','part_list','size_list','stage','stage_type','item_status_list','flags_list','brand_list','job_worker','job','job_item_status_list','variant_item_per_job','stage_pieces','production','task_board_data','job_assignees','task_board_data_flag','job_transition_log'] else array[]::text[] end)
 loop
  predicate:=case
   when t='item' then 'x.id=any($1)'
   when t='item_part' then 'x.id=any($2)'
   when t in ('variant','production_checklist','item_size_list') then 'x.item_id=any($1)'
   when t='variant_item' then 'x.item_part_id=any($2)'
   when t='item_cut_ratio' then 'x.item_size_list_id=any($7)'
   when t='production' then 'x.id=any($3)'
   when t='job' then 'x.id=any($4)'
   when t in ('job_item_status_list','variant_item_per_job') then 'x.job_id=any($4)'
   when t='stage_pieces' then 'x.variant_item_per_job_id=any($5)'
   when t in ('task_board_data','job_assignees') then 'x.production_id=any($3)'
   when t='job_transition_log' then case when p_details then 'x.production_id=any($3)' else 'x.id in(select max(id) from garments_erp.job_transition_log where production_id=any($3) group by production_id)' end
   when t='task_board_data_flag' then 'x.task_board_data_id in(select id from garments_erp.task_board_data where production_id=any($3))'
   when t='lab_dip' then 'x.id in(select lab_dip_id from garments_erp.item_part_fabric where variant_item_id=any($8))'
   when t='lab_dip_version' then 'x.lab_dip_id in(select lab_dip_id from garments_erp.item_part_fabric where variant_item_id=any($8))'
   when t='color_map_by_brand' then 'x.id in(select color_map_by_brand_id from garments_erp.lab_dip where id in(select lab_dip_id from garments_erp.item_part_fabric where variant_item_id=any($8)))'
   when t='color_map' then 'x.id in(select color_map_id from garments_erp.color_map_by_brand where id in(select color_map_by_brand_id from garments_erp.lab_dip where id in(select lab_dip_id from garments_erp.item_part_fabric where variant_item_id=any($8))))'
   else 'true' end;
  if not p_details and t in ('variant_item_per_job','stage_pieces','lab_dip','lab_dip_version','color_map','color_map_by_brand') then
   result:=result||jsonb_build_object(t,'[]'::jsonb);
   continue;
  end if;
  if t='lab_dip_version' then
   -- This table has additional current-version fields; preserve its reviewed helper.
   execute format('select coalesce(jsonb_agg(garments_erp.fabric_json(%L,to_jsonb(x)) order by x.id),''[]''::jsonb) from garments_erp.%I x where %s',t,t,predicate) into rows using item_ids,p_parts,production_ids,job_ids,link_ids,null::bigint[],size_ids,association_ids;
  else
   -- Other allowlisted workspace tables only stringify bigint columns. Resolve
   -- their metadata once per table, not once for every row/column.
   select string_agg(format('%L,x.%I::text',a.attname,a.attname),',' order by a.attnum) into casts
   from pg_catalog.pg_attribute a where a.attrelid=pg_catalog.to_regclass('garments_erp.'||t)
    and a.atttypid='pg_catalog.int8'::pg_catalog.regtype and a.attnum>0 and not a.attisdropped;
   execute format('select coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object(%s) order by x.id),''[]''::jsonb) from garments_erp.%I x where %s',coalesce(casts,''),t,predicate) into rows using item_ids,p_parts,production_ids,job_ids,link_ids,null::bigint[],size_ids,association_ids;
  end if;
  result:=result||jsonb_build_object(t,rows);
 end loop;
 -- Contacts only supply linked labels, never contact children or financial details.
 if jobs or workers then
 result:=result||jsonb_build_object('contacts',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id::text,'company_name',c.company_name) order by c.id),'[]') from garments_erp.contacts c where workers or exists(select 1 from garments_erp.job_worker w where w.contacts_id=c.id)));
 end if;
 if jobs then
 result:=result||jsonb_build_object('employee',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id::text,'name',c.company_name,'employee_code',e.employee_code,'is_active',true) order by e.id),'[]') from garments_erp.employee_with_status e join garments_erp.contacts c on c.id=e.contacts_id where e.is_active),
 'production_records',(with documents as materialized(select p.id,garments_erp.production_document(p.id) document from garments_erp.production p where p.id=any(production_ids)) select coalesce(jsonb_agg(document||case when p_details then '{}'::jsonb else jsonb_build_object('jobs',(select coalesce(jsonb_agg(j),'[]') from jsonb_array_elements(document->'jobs') j where (j->>'latest')::boolean),'movements',case when jsonb_array_length(document->'movements')>0 then jsonb_build_array(document->'movements'->-1) else '[]'::jsonb end) end||jsonb_build_object('revision',md5(document::text)) order by id),'[]') from documents));
 end if;
 if jobs or 'productionItems'=any(readable) then
 result:=result||jsonb_build_object('production_job_counts',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select p.item_part_id::text,item_count.jobs from garments_erp.production p cross join lateral (select count(*)::integer jobs from garments_erp.job j where j.production_id=p.id) item_count where p.id=any(production_ids)) x));
 end if;
 if jobs or workers then
 result:=result||jsonb_build_object('production_worker_counts',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select job_worker_id::text,count(*)::integer jobs from garments_erp.job where job_worker_id is not null group by job_worker_id) x));
 end if;
 result:=result||jsonb_build_object('attachments',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id::text,'filename',a.filename,'mime_type',a.mime_type)),'[]') from garments_erp.attachments a where a.id::text in(select x->>'image_attachment' from jsonb_array_elements(coalesce(result->'item','[]')) x)),'_live',true);

 if p_details and 'productionItems'=any(readable) then
  result:=result||jsonb_build_object(
   'item_part_fabric',(select coalesce(jsonb_agg(garments_erp.fabric_json('item_part_fabric',to_jsonb(f)) order by f.id),'[]') from garments_erp.item_part_fabric f where f.variant_item_id=any(association_ids)),
   'fabric_type',(select coalesce(jsonb_agg(garments_erp.fabric_json('fabric_type',to_jsonb(f)) order by f.id),'[]') from garments_erp.fabric_type f),
   'sub_part_list',(select coalesce(jsonb_agg(garments_erp.fabric_json('sub_part_list',to_jsonb(f)) order by f.id),'[]') from garments_erp.sub_part_list f),
   'item_part_fabric_status',(select jsonb_agg(garments_erp.fabric_json('item_part_fabric_status',to_jsonb(f)) order by f.id) from garments_erp.item_part_fabric_status f),
   'fabric_requirement_statuses',(select coalesce(jsonb_agg(jsonb_build_object('id',f.id::text,'status_id',f.item_part_fabric_status_id::text) order by f.id),'[]') from garments_erp.fabric_plan_estimates f where f.id in(select id from garments_erp.item_part_fabric where variant_item_id=any(association_ids))));
 end if;
 return result;
end $function$;

revoke all on function garments_erp.production_workspace_scope(bigint[],boolean) from public,anon,authenticated;

-- List predicates operate on labels/IDs before constructing any production document.
create function public.erp_production_page(p_search text default '',p_filters jsonb default '[]',p_sort jsonb default '[]',p_offset integer default 0,p_limit integer default 50,p_part bigint default null,p_production bigint default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare selected bigint[]; total bigint; result jsonb; stats jsonb; ordering text:=''; rule jsonb;
begin
 if not garments_access.has_screen_permission('productionJobs','view') then raise exception 'Production access required' using errcode='42501';end if;
 if p_limit is null or p_offset is null or p_search is null or p_filters is null or p_sort is null or p_limit not between 1 and 100 or p_offset<0 or length(p_search)>200 or jsonb_typeof(p_filters)<>'array' or jsonb_array_length(p_filters)>20 or jsonb_typeof(p_sort)<>'array' or jsonb_array_length(p_sort)>10
 or exists(select 1 from jsonb_array_elements(p_filters) f where (f->>'field' is null or not(f->>'field'=any(array['stage','stageType','status','brand','assignee','part','due','priority']))) or f->>'operator' is null or not(f->>'operator'=any(array['is','is not','contains'])) or f->>'value' is null)
 or exists(select 1 from jsonb_array_elements(p_sort) s where s->>'id' is null or not(s->>'id'=any(array['name','style','brand','part','stage','stageType','status','assignee','due','pieces','worker','progress','flags','image','priority'])))
 then raise exception 'Invalid Production query';end if;
 for rule in select value from jsonb_array_elements(p_sort) loop
  ordering:=ordering||case when ordering='' then '' else ',' end||
   format('%I %s nulls last',rule->>'id',case when coalesce((rule->>'desc')::boolean,false) then 'desc' else 'asc' end);
 end loop;
 if ordering='' then ordering:='style asc';end if;
 execute format($query$ with plans as materialized(select sz.item_id,sum(cr.pieces) pieces from garments_erp.item_size_list sz join garments_erp.item_cut_ratio cr on cr.item_size_list_id=sz.id group by sz.item_id),
 assigned as materialized(select a.production_id,string_agg(ec.company_name||' ('||e.employee_code||')',' ' order by a.assigned_employees_id) labels,(array_agg(ec.company_name||' ('||e.employee_code||')' order by a.assigned_employees_id))[1] lead from garments_erp.job_assignees a join garments_erp.employee e on e.id=a.assigned_employees_id join garments_erp.contacts ec on ec.id=e.contacts_id group by a.production_id),
 flagged as materialized(select td.production_id,string_agg(f.name,' ' order by f.id) labels from garments_erp.task_board_data td join garments_erp.task_board_data_flag tf on tf.task_board_data_id=td.id join garments_erp.flags_list f on f.id=tf.task_board_data_flag_id group by td.production_id),
 stage_progress as materialized(select st.id,case when count(*) over()>1 then round(100.0*(select count(*) from garments_erp.stage so where so.sort_order<st.sort_order)/(count(*) over()-1)) else 0 end progress from garments_erp.stage st),
 candidates as materialized (
 select ip.id, i.style_code style,coalesce(i.product_description,i.style_code)||' · '||pl.part name,
 coalesce(b.brand,'Unassigned') brand,pl.part,coalesce(s.name,'Not started') stage,
 coalesce(st.name,'Unassigned') "stageType",coalesce(status.status,'Yet to start') status,
 coalesce(assignees.lead,'Unassigned') assignee,coalesce(assignees.labels,'') search_assignees,coalesce(j.due_date::text,'') due,
 coalesce(c.company_name,case when p.id is null then 'Not assigned' else 'In-house' end) worker,
 coalesce(flags.labels,'') flags,'Normal'::text priority,''::text image,
 coalesce(plans.pieces,0) pieces,
 coalesce(stage_progress.progress,0) progress
 from garments_erp.item_part ip join garments_erp.item i on i.id=ip.item_id left join plans on plans.item_id=i.id
 join garments_erp.part_list pl on pl.id=ip.part_list_id left join garments_erp.brand_list b on b.id=i.brand_id
 left join garments_erp.production p on p.item_part_id=ip.id
 left join garments_erp.job j on j.production_id=p.id and j.latest
 left join garments_erp.stage s on s.id=j.stage_id left join stage_progress on stage_progress.id=s.id left join garments_erp.stage_type st on st.id=s.stage_type_id
 left join garments_erp.job_item_status_list js on js.job_id=j.id left join garments_erp.item_status_list status on status.id=js.item_status_list_id
 left join garments_erp.job_worker w on w.id=j.job_worker_id left join garments_erp.contacts c on c.id=w.contacts_id
 left join assigned assignees on assignees.production_id=p.id
 left join flagged flags on flags.production_id=p.id
 where ($1::bigint is null or ip.id=$1) and ($6::bigint is null or p.id=$6)
 ), matched as materialized(
 select x.* from candidates x where
 (btrim($2)='' or strpos(lower(concat_ws(' ',x.name,x.style,x.brand,x.worker,x.flags,x.search_assignees)),lower(btrim($2)))>0)
 and not exists(select 1 from jsonb_array_elements($3) f where not(case f->>'operator'
 when 'is' then lower(coalesce(to_jsonb(x)->>(f->>'field'),''))=lower(f->>'value')
 when 'is not' then lower(coalesce(to_jsonb(x)->>(f->>'field'),''))<>lower(f->>'value')
 else strpos(lower(coalesce(to_jsonb(x)->>(f->>'field'),'')),lower(f->>'value'))>0 end))
 ), page as (select id from matched order by %s,id limit $4 offset $5)
 select (select count(*) from matched),coalesce(array_agg(id),'{}'),
 (select jsonb_build_object('pieces',coalesce(sum(pieces),0),'progress',coalesce(round(avg(progress)),0),'attention',count(*) filter(where status in ('Disputed','Redo')),'styles',count(distinct style),'parts',count(distinct part)) from matched) from page
$query$,ordering) into total,selected,stats using p_part,p_search,p_filters,p_limit,p_offset,p_production;
 result:=garments_erp.production_workspace_scope(selected,false);
 return result||jsonb_build_object('_page',jsonb_build_object('total',total,'offset',p_offset,'limit',p_limit,'partIds',to_jsonb(selected::text[]),'hasNext',p_offset+cardinality(selected)<total,'stats',stats));
end $$;
revoke all on function public.erp_production_page(text,jsonb,jsonb,integer,integer,bigint,bigint) from public,anon;
grant execute on function public.erp_production_page(text,jsonb,jsonb,integer,integer,bigint,bigint) to authenticated;

-- Only response construction changes; existing locks, validation and atomic writes stay in place.
do $$declare definition text;begin
 definition:=pg_get_functiondef('garments_erp.save_production_board(bigint,text,bigint[],bigint[])'::regprocedure);
 if position('return garments_erp.production_snapshot();' in definition)=0 then raise exception 'Board response insertion point changed';end if;
 definition:=replace(definition,'return garments_erp.production_snapshot();','return garments_erp.production_workspace_scope(array[(select item_part_id from garments_erp.production where id=p_id)]);');
 execute definition;
 definition:=pg_get_functiondef('garments_erp.edit_production_task(bigint,text,bigint,bigint,date,bigint[],bigint[],jsonb,jsonb)'::regprocedure);
 if position('return garments_erp.production_workspace();' in definition)=0 then raise exception 'Task response insertion point changed';end if;
 execute replace(definition,'return garments_erp.production_workspace();','return garments_erp.production_workspace_scope(array[(select item_part_id from garments_erp.production where id=p_id)]);');
end $$;
notify pgrst,'reload schema';
commit;
