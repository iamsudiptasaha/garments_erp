begin;
set local lock_timeout='10s';
-- Existing transporter master only. No business schema or role grants.
insert into garments_access.app_resource(key,name,resource_type,parent_resource_id,route,sort_order,admin_only)
select 'billingTransporters','Transporters','screen',id,'/fabric.html#billingTransporters',69,false
from garments_access.app_resource where key='section:billing'
on conflict(key) do update set name=excluded.name,parent_resource_id=excluded.parent_resource_id,route=excluded.route;
insert into garments_access.app_resource_table(app_resource_id,app_db_table_id,relation_type,can_view,can_create,can_edit,can_delete)
select r.id,t.id,case when t.table_name='transporter' then 'primary' else 'lookup' end,true,t.table_name='transporter',t.table_name='transporter',false
from garments_access.app_resource r join garments_access.app_db_table t on t.schema_name='garments_erp' and t.table_name in ('transporter','contacts','contact_purpose')
where r.key='billingTransporters'
on conflict(app_resource_id,app_db_table_id) do update set relation_type=excluded.relation_type,can_view=excluded.can_view,can_create=excluded.can_create,can_edit=excluded.can_edit,can_delete=false;
create or replace function garments_erp.production_setup_contract() returns jsonb
language sql immutable security invoker set search_path='' as $$
 select '{"productionItems":{"item":["style_code","brand_id","story","season","product_type_list_id","product_description","base_price","batch_number"],"variant":["item_id","variant_name","share_weight"],"item_part":["item_id","part_list_id"],"item_size_list":["item_id","size_list_id"],"item_cut_ratio":["item_size_list_id","pieces"],"variant_item":["item_part_id","variant_id"],"item_part_fabric":["variant_item_id","fabric_type_id","sub_part_list_id","sub_part_name","lab_dip_id","consumption_per_piece_kg","item_part_fabric_status_id"],"production_checklist":["item_id","fpt_gpt_status_id","photoshoot_sample_status_id","shipment_sample_status_id","techpack_aqcuired_status_id","ordersheet_acquired_status_id"]},"billingTransporters":{"transporter":["contacts_id","contact_purpose_id"]},"productionWorkers":{"job_worker":["contacts_id","contact_purpose_id"]},"productionDesigns":{"variant":["item_id","variant_name","share_weight"]},"productionStages":{"stage":["name","abbr","sort_order","stage_type_id","track_pieces","pp_stage"]},"productionStageTypes":{"stage_type":["name"]},"productionPartTypes":{"part_list":["part"]},"productionSizes":{"size_list":["size","sort_order"]},"productionProductTypes":{"product_type_list":["product_type","gender_id"]},"productionStatuses":{"item_status_list":["status"]},"productionFlags":{"flags_list":["name"]},"productionGenders":{"gender":["name"]}}'::jsonb
$$;
create or replace function public.erp_production_setup_page(p_screen text,p_search text default '',p_offset integer default 0,p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare t text;result jsonb;rows jsonb;ids bigint[];total bigint;labels text:='';
begin
 if not garments_erp.production_setup_contract()?p_screen or not garments_access.has_screen_permission(p_screen,'view') then raise exception 'Production setup access required' using errcode='42501';end if;
 if p_search is null or length(p_search)>200 or p_offset is null or p_offset<0 or p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid setup page';end if;
 t:=case when p_screen='productionItems' then 'item' else (select jsonb_object_keys(garments_erp.production_setup_contract()->p_screen) limit 1) end;
 if t='transporter' then
  labels:=$labels$ or exists(select 1 from garments_erp.contacts c where c.id=x.contacts_id and strpos(lower(coalesce(c.company_name,'')),lower(btrim($1)))>0) or exists(select 1 from garments_erp.contact_purpose c where c.id=x.contact_purpose_id and strpos(lower(coalesce(c.type,'')),lower(btrim($1)))>0)$labels$;
 end if;
 execute format($query$with matched as materialized(select x.id,garments_erp.fabric_json(%L,to_jsonb(x)) row from garments_erp.%I x where btrim($1)='' or strpos(lower(to_jsonb(x)::text),lower(btrim($1)))>0 %s),page as(select * from matched order by id limit $2 offset $3)
 select (select count(*) from matched),coalesce(jsonb_agg(row order by id),'[]'),coalesce(array_agg(id order by id),'{}') from page$query$,t,t,labels) into total,rows,ids using p_search,p_limit,p_offset;
 if p_screen='billingTransporters' then
  result:=jsonb_build_object('_live',true,
   'contacts',(select coalesce(jsonb_agg(jsonb_build_object('id',id::text,'company_name',company_name) order by company_name,id),'[]') from garments_erp.contacts),
   'contact_purpose',(select coalesce(jsonb_agg(jsonb_build_object('id',id::text,'type',type) order by type,id),'[]') from garments_erp.contact_purpose));
 else
  result:=garments_erp.production_workspace_scope('{}');
 end if;
 result:=result||jsonb_build_object(t,rows,'_setup_page',jsonb_build_object('screen',p_screen,'offset',p_offset,'total',total,'hasNext',p_offset+cardinality(ids)<total));
 if t='item' then
  result:=result||jsonb_build_object('item_part',(select coalesce(jsonb_agg(garments_erp.fabric_json('item_part',to_jsonb(ip)) order by ip.id),'[]') from garments_erp.item_part ip where ip.item_id=any(ids)),
   'production_job_counts',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from(select ip.id::text item_part_id,count(j.id)::integer jobs from garments_erp.item_part ip left join garments_erp.production p on p.item_part_id=ip.id left join garments_erp.job j on j.production_id=p.id where ip.item_id=any(ids) group by ip.id)x));
 end if;
 return result;
end $$;
create or replace function garments_erp.production_setup_record(p_screen text,p_id text,p_changes jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; t text;rows jsonb;begin
 if not garments_access.has_screen_permission(p_screen,'view') then return jsonb_build_object('_live',true,'_record',true,'_saved_id',p_id);end if;
 if p_screen='productionItems' then result:=garments_erp.item_qr_workspace(p_id::bigint);
 else
  t:=(select jsonb_object_keys(garments_erp.production_setup_contract()->p_screen) limit 1);
  if p_screen='billingTransporters' then
  result:=jsonb_build_object('_live',true,
   'contacts',(select coalesce(jsonb_agg(jsonb_build_object('id',id::text,'company_name',company_name) order by company_name,id),'[]') from garments_erp.contacts),
   'contact_purpose',(select coalesce(jsonb_agg(jsonb_build_object('id',id::text,'type',type) order by type,id),'[]') from garments_erp.contact_purpose));
 else
  result:=garments_erp.production_workspace_scope('{}');
 end if;
  execute format('select coalesce(jsonb_agg(garments_erp.fabric_json(%L,to_jsonb(x))),''[]'') from garments_erp.%I x where id=$1::bigint',t,t) into rows using p_id;
  result:=result||jsonb_build_object(t,rows);
 end if;
 return result||jsonb_build_object('_live',true,'_record',true,'_saved_id',p_id,'_removed',(select coalesce(jsonb_agg(jsonb_build_object('table',c->>'table','id',c->>'id')),'[]') from jsonb_array_elements(p_changes)c where c->'values'='null'::jsonb));
end $$;
notify pgrst,'reload schema';
commit;
