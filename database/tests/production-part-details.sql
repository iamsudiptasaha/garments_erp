-- Synthetic local fixtures; all changes rolled back.
\set ON_ERROR_STOP on
begin;
-- Frozen pre-optimization oracle verifies exact JSON text/revision and bigint safety.
CREATE OR REPLACE FUNCTION pg_temp.production_document_reference(p_id bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select jsonb_build_object('production',garments_erp.fabric_json('production',to_jsonb(p)),
 'item_part',garments_erp.fabric_json('item_part',to_jsonb(ip)),
 'item',garments_erp.fabric_json('item',to_jsonb(it)),
 'board',garments_erp.fabric_json('task_board_data',to_jsonb(b)),
 'jobs',(select coalesce(jsonb_agg(garments_erp.fabric_json('job',to_jsonb(j)) order by j.id),'[]') from garments_erp.job j where j.production_id=p.id),
 'statuses',(select coalesce(jsonb_agg(garments_erp.fabric_json('job_item_status_list',to_jsonb(s)) order by s.id),'[]')
   from garments_erp.job_item_status_list s join garments_erp.job j on j.id=s.job_id where j.production_id=p.id),
 'assignees',(select coalesce(jsonb_agg(a.assigned_employees_id::text order by a.assigned_employees_id),'[]') from garments_erp.job_assignees a where a.production_id=p.id),
 'flags',(select coalesce(jsonb_agg(f.task_board_data_flag_id::text order by f.task_board_data_flag_id),'[]') from garments_erp.task_board_data_flag f where f.task_board_data_id=b.id),
 'movements',(select coalesce(jsonb_agg(garments_erp.fabric_json('job_transition_log',to_jsonb(l)) order by l.id),'[]') from garments_erp.job_transition_log l where l.production_id=p.id),
 'current_path',(select coalesce(jsonb_agg(x::text order by n),'[]') from unnest(garments_erp.production_path(p.id)) with ordinality a(x,n)))
 from garments_erp.production p join garments_erp.item_part ip on ip.id=p.item_part_id
 join garments_erp.item it on it.id=ip.item_id join garments_erp.task_board_data b on b.production_id=p.id where p.id=p_id;
$function$;


select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000001"}',true);
insert into garments_erp.item(id,style_code) values(976100,'DETAIL-TEST');
insert into garments_erp.part_list(id,part) values(976100,'Body'),(976101,'Sleeve');
insert into garments_erp.item_part(id,item_id,part_list_id) values(976100,976100,976100),(976101,976100,976101);
insert into garments_erp.variant(id,item_id,variant_name) values(976100,976100,'Navy');
insert into garments_erp.variant_item(id,item_part_id,variant_id) values(9007199254740997,976100,976100),(976101,976101,976100);
insert into garments_erp.size_list(id,size,sort_order) values(976100,'Detail M',976100);
insert into garments_erp.item_size_list(id,item_id,size_list_id) values(976100,976100,976100);
insert into garments_erp.item_cut_ratio(item_size_list_id,pieces) values(976100,100);
insert into garments_erp.stage_type(id,name) values(976100,'Detail type');
insert into garments_erp.stage(id,name,abbr,sort_order,track_pieces,pp_stage,stage_type_id) values
(976100,'Detail Cutting','DCT',-2147483500,true,false,976100),(976101,'Detail Stitching','DST',-2147483499,true,false,976100);
do $$
declare b bigint;c bigint;m bigint;dy bigint;lab bigint;empty_lab bigint;missing_lab bigint;v bigint;failed bigint;pending bigint;
begin
 insert into garments_erp.lab_dip_version_status(status,sort_order) values('At Dyer',1),('Failed',3) on conflict(sort_order) do nothing;
 select id into failed from garments_erp.lab_dip_version_status where sort_order=3;
 select id into pending from garments_erp.lab_dip_version_status where sort_order=1;
 insert into garments_erp.brand_list(brand,contacts_id,contact_purpose_id) values('Detail brand',900001,900001) returning id into b;
 update garments_erp.item set brand_id=b where id=976100;
 insert into garments_erp.color_map(name) values('Detail colour') returning id into c;
 insert into garments_erp.color_map_by_brand(color_map_id,brand_list_id) values(c,b) returning id into m;
 insert into garments_erp.dyer(contacts_id,contact_purpose_id) values(900001,900001) returning id into dy;
 insert into garments_erp.lab_dip(color_map_by_brand_id,dyer_id,edition) values(m,dy,1) returning id into lab;
 insert into garments_erp.lab_dip(color_map_by_brand_id,dyer_id,edition) values(m,dy,2) returning id into empty_lab;
 insert into garments_erp.lab_dip(color_map_by_brand_id,dyer_id,edition) values(m,dy,3) returning id into missing_lab;
 insert into garments_erp.lab_dip_version(lab_dip_id,version) values(missing_lab,1);
 insert into garments_erp.lab_dip_version(lab_dip_id,version) values(lab,1) returning id into v;
 insert into garments_erp.lab_dip_version_item(lab_dip_version_id,lab_dip_status_id) values(v,failed);
 insert into garments_erp.lab_dip_version(lab_dip_id,version) values(lab,2) returning id into v;
 insert into garments_erp.lab_dip_version_item(lab_dip_version_id,lab_dip_status_id) values(v,pending);
 insert into garments_erp.fabric_type(id,name,series) values(976100,'Detail fabric',8);
 insert into garments_erp.item_part_fabric(variant_item_id,fabric_type_id,sub_part_name,lab_dip_id,consumption_per_piece_kg) values
 (9007199254740997,976100,'Unselected',null,0.1),(9007199254740997,976100,'No version',empty_lab,0.1),
 (9007199254740997,976100,'No review',missing_lab,0.1),(9007199254740997,976100,'Redo body',lab,0.2),(9007199254740997,976100,'Redo trim',lab,0.05);
end $$;
set constraints all immediate;
set local role authenticated;
do $$
declare started jsonb; moved jsonb; detail jsonb; pid bigint; jid bigint; revision text; after_revision text; page_one jsonb;page_two jsonb;args jsonb;receipt jsonb;replayed jsonb;request_id uuid:=gen_random_uuid();
begin
 if has_function_privilege('anon','public.erp_production_part_details(bigint)','execute')
 or has_table_privilege('authenticated','garments_erp.view_item_part_fabric_labdip_status','select')
 or has_table_privilege('authenticated','garments_erp.job_transition_log','insert') then raise exception 'TEST: direct or anonymous access widened';end if;
 detail:=public.erp_production_part_details(976100);
 if jsonb_array_length(detail->'details'->'fabrics')<>5
 or not exists(select 1 from jsonb_array_elements(detail->'details'->'fabrics') f where f->>'status'='Lab dip not selected')
 or not exists(select 1 from jsonb_array_elements(detail->'details'->'fabrics') f where f->>'status'='No versions yet')
 or not exists(select 1 from jsonb_array_elements(detail->'details'->'fabrics') f where f->>'status'='Status not recorded')
 or (select count(*) from jsonb_array_elements(detail->'details'->'fabrics') f where f->>'status' like 'Redo 2 · %')<>2
 then raise exception 'TEST: requirement-level Lab Dip identities or derived semantics changed';end if;
 if jsonb_array_length(detail->'details'->'hierarchy'->0->'parts')<>2 or detail->'details'->'sizes'->0->>'planned'<>'100' then raise exception 'TEST: complete Item hierarchy or plan missing';end if;
 started:=public.erp_move_production('{"action":"start","item_part_id":"976100","to_stage_id":"976100","verified_by":"900001"}',null);
 pid:=(started->>'production_id')::bigint;jid:=(started->>'job_id')::bigint;
 detail:=public.erp_production_part_details(976100);
 if detail->'details'->'visits'->0->'incoming'->0->>'pieces_stock_in'<>'100' or detail->'details'->'visits'->0->'outgoing'<>'null'::jsonb then raise exception 'TEST: current input or uncleared output incorrect';end if;
 revision:=detail->'production_records'->0->>'revision';
 perform public.erp_save_production_board(pid,revision,array[900001::bigint],array[]::bigint[]);
 detail:=public.erp_production_part_details(976100);
 after_revision:=detail->'production_records'->0->>'revision';
 if after_revision=revision then raise exception 'TEST: assignment did not change revision';end if;
 page_one:=public.erp_production_page('DETAIL-TEST','[]','[{"id":"part","desc":false}]',0,1,null);
 page_two:=public.erp_production_page('DETAIL-TEST','[]','[{"id":"part","desc":false}]',1,1,null);
 if jsonb_array_length(page_one->'stage_pieces')<>0 or jsonb_array_length(page_one->'variant_item_per_job')<>0 then raise exception 'TEST: list serialized detail-only quantity cells';end if;
 if page_one->'_page'->>'total'<>'2' or page_one->'_page'->'stats'->>'pieces'<>'200'
 or page_one->'_page'->>'hasNext'<>'true' or page_two->'_page'->>'hasNext'<>'false'
 or jsonb_array_length(page_one->'item_part')<>1 or page_one->'item_part'->0->>'id'=page_two->'item_part'->0->>'id'
 then raise exception 'TEST: bounded pages lost identity, total or complete-scope planned quantities';end if;
 if public.erp_production_page('DETAIL-TEST','[]','[{"id":"image"},{"id":"priority"}]')->'_page'->>'total'<>'2' then raise exception 'TEST: display-only column sorting rejected';end if;
 if public.erp_production_page('DETAIL-TEST','[{"field":"part","operator":"is","value":"Sleeve"}]')->'_page'->>'total'<>'1'
 then raise exception 'TEST: server label filtering failed';end if;
 begin perform public.erp_production_page(p_limit=>101);raise exception 'TEST: oversized page accepted';exception when raise_exception then if sqlerrm='TEST: oversized page accepted' then raise;end if;end;
 args:=jsonb_build_object('p_id',pid::text,'p_expected',after_revision,'p_assignees',jsonb_build_array('900001'),'p_flags','[]'::jsonb);
 receipt:=public.erp_production_command(request_id,'board',args);
 if jsonb_array_length(receipt->'production_records')<>1 or jsonb_array_length(receipt->'item_part')<>1 then raise exception 'TEST: receipt response is not record-scoped';end if;
 replayed:=public.erp_production_command(request_id,'board',args);
 if replayed is distinct from receipt then raise exception 'TEST: receipt replay differs in keys %',(select array_agg(key) from jsonb_each(receipt)e where replayed->key is distinct from e.value);end if;
 if public.erp_production_request_status(request_id)->>'status'<>'committed' then raise exception 'TEST: committed request status missing';end if;
 if public.erp_production_request_status(gen_random_uuid())->>'status'<>'unknown' then raise exception 'TEST: absent request status is not unknown';end if;
 begin perform public.erp_production_command(request_id,'board',args||'{"p_flags":["-1"]}');raise exception 'TEST: request identity reused for changed payload';exception when invalid_parameter_value then null;end;

 begin perform public.erp_save_production_board(pid,revision,array[]::bigint[],array[]::bigint[]);raise exception 'TEST: stale assignment accepted';exception when serialization_failure then null;end;
 begin perform public.erp_save_production_board(pid,after_revision,array[]::bigint[],array[-1::bigint]);raise exception 'TEST: invalid flag accepted';exception when foreign_key_violation then null;end;
 detail:=public.erp_production_part_details(976100);
 if detail->'production_records'->0->'assignees'<>'["900001"]'::jsonb then raise exception 'TEST: failed flag save lost assignments';end if;
 moved:=public.erp_move_production(jsonb_build_object('action','advance','production_id',pid::text,'from_job_id',jid::text,'to_stage_id','976101','verified_by','900001','expected_transition_id','0','pieces',jsonb_build_array(jsonb_build_object('variant_item_id',9007199254740997::bigint,'item_size_list_id',976100,'pieces_stock_out',0))),null);
 detail:=public.erp_production_part_details(976100);
 if detail->'details'->'visits'->0->'incoming'->0->>'pieces_stock_in'<>'100' or detail->'details'->'visits'->0->'outgoing'->0->>'pieces_stock_out'<>'0' then raise exception 'TEST: immutable input/output snapshots incorrect';end if;
 if jsonb_typeof(detail->'details'->'visits'->0->'outgoing'->0->'variant_item_id')<>'string' or detail->'details'->'visits'->0->'outgoing'->0->>'variant_item_id'<>'9007199254740997' then raise exception 'TEST: historical JSON identity lost bigint precision';end if;
 begin perform public.erp_move_production(jsonb_build_object('action','advance','production_id',pid::text,'from_job_id',jid::text,'to_stage_id','976101','verified_by','900001','expected_transition_id','0','pieces','[]'::jsonb),null);raise exception 'TEST: replayed handover accepted';exception when serialization_failure then null;end;
 -- Original Job reopened; transition identity retains separate closed visits.
 perform public.erp_move_production(jsonb_build_object('action','rectify','production_id',pid::text,'from_job_id',moved->>'job_id','to_job_id',jid::text,'verified_by','900001','expected_transition_id',moved->>'transition_id','reason','Detail regression','pieces',jsonb_build_array(jsonb_build_object('variant_item_id',9007199254740997::bigint,'item_size_list_id',976100,'pieces_stock_out',0))),null);
 detail:=public.erp_production_part_details(976100);
 if jsonb_array_length(detail->'details'->'visits')<>3 or detail->'details'->'visits'->0->>'jobId'<>detail->'details'->'visits'->2->>'jobId' or detail->'details'->'visits'->0->>'id'=detail->'details'->'visits'->2->>'id' then raise exception 'TEST: rectification visits combined or identity lost';end if;
end $$;
reset role;
do $$begin
 if exists(select 1 from garments_erp.production p join garments_erp.item_part ip on ip.id=p.item_part_id
 where ip.id=976100 and garments_erp.production_document(p.id)::text is distinct from pg_temp.production_document_reference(p.id)::text)
 then raise exception 'TEST: optimized Production JSON/revision differs from original projection';end if;
end $$;
-- Read-only Production viewer can read the scoped projection, never assign/edit.
insert into garments_access.app_role_resource_permission(app_role_id,app_resource_id,can_view)
select role.id,r.id,true from garments_access.app_role role,garments_access.app_resource r where role.key='ci_viewer' and r.key='productionJobs' on conflict do nothing;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000002"}',true);
set local role authenticated;
do $$
declare detail jsonb;pid bigint;
begin
 detail:=public.erp_production_part_details(976100);pid:=(detail->'production_records'->0->'production'->>'id')::bigint;
 begin perform public.erp_save_production_board(pid,detail->'production_records'->0->>'revision',array[]::bigint[],array[]::bigint[]);raise exception 'TEST: viewer edit accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
update garments_access.app_role_resource_permission set can_view=false where app_role_id=(select id from garments_access.app_role where key='ci_viewer') and app_resource_id=(select id from garments_access.app_resource where key='productionJobs');
set local role authenticated;
do $$begin begin perform public.erp_production_part_details(976100);raise exception 'TEST: unauthorized detail read';exception when insufficient_privilege then null;end;end $$;
reset role;
rollback;
