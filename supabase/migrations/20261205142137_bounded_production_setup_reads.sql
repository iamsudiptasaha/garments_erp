begin;
-- Setup references never require the workspace's complete Job/quantity history.
create function public.erp_production_setup_page(p_screen text,p_search text default '',p_offset integer default 0,p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare t text;result jsonb;rows jsonb;ids bigint[];total bigint;
begin
 if not garments_erp.production_setup_contract()?p_screen or not garments_access.has_screen_permission(p_screen,'view') then raise exception 'Production setup access required' using errcode='42501';end if;
 if p_search is null or length(p_search)>200 or p_offset is null or p_offset<0 or p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid setup page';end if;
 t:=case when p_screen='productionItems' then 'item' else (select jsonb_object_keys(garments_erp.production_setup_contract()->p_screen) limit 1) end;
 execute format($query$with matched as materialized(select x.id,garments_erp.fabric_json(%L,to_jsonb(x)) row from garments_erp.%I x where btrim($1)='' or strpos(lower(to_jsonb(x)::text),lower(btrim($1)))>0),page as(select * from matched order by id limit $2 offset $3)
 select (select count(*) from matched),coalesce(jsonb_agg(row order by id),'[]'),coalesce(array_agg(id order by id),'{}') from page$query$,t,t) into total,rows,ids using p_search,p_limit,p_offset;
 result:=garments_erp.production_workspace_scope('{}');
 result:=result||jsonb_build_object(t,rows,'_setup_page',jsonb_build_object('screen',p_screen,'offset',p_offset,'total',total,'hasNext',p_offset+cardinality(ids)<total));
 if t='item' then
  result:=result||jsonb_build_object('item_part',(select coalesce(jsonb_agg(garments_erp.fabric_json('item_part',to_jsonb(ip)) order by ip.id),'[]') from garments_erp.item_part ip where ip.item_id=any(ids)),
   'production_job_counts',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from(select ip.id::text item_part_id,count(j.id)::integer jobs from garments_erp.item_part ip left join garments_erp.production p on p.item_part_id=ip.id left join garments_erp.job j on j.production_id=p.id where ip.item_id=any(ids) group by ip.id)x));
 end if;
 return result;
end $$;
create function public.erp_production_item_choices() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb:='{}';t text;rows jsonb;begin
 if not garments_access.has_screen_permission('productionItems','view') then raise exception 'Item access required' using errcode='42501';end if;
 -- Existing FK catalogue only, fetched when entering the Item editor. No production graph.
 foreach t in array array['lab_dip','lab_dip_version','lab_dip_version_status','color_map','color_map_by_brand'] loop
  execute format('select coalesce(jsonb_agg(garments_erp.fabric_json(%L,to_jsonb(x)) order by x.id),''[]'') from garments_erp.%I x',t,t) into rows;
  result:=result||jsonb_build_object(t,rows);
 end loop;
 return result;
end $$;
create function garments_erp.production_setup_record(p_screen text,p_id text,p_changes jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; t text;rows jsonb;begin
 if not garments_access.has_screen_permission(p_screen,'view') then return jsonb_build_object('_live',true,'_record',true,'_saved_id',p_id);end if;
 if p_screen='productionItems' then result:=garments_erp.item_qr_workspace(p_id::bigint);
 else
  t:=(select jsonb_object_keys(garments_erp.production_setup_contract()->p_screen) limit 1);
  result:=garments_erp.production_workspace_scope('{}');
  execute format('select coalesce(jsonb_agg(garments_erp.fabric_json(%L,to_jsonb(x))),''[]'') from garments_erp.%I x where id=$1::bigint',t,t) into rows using p_id;
  result:=result||jsonb_build_object(t,rows);
 end if;
 return result||jsonb_build_object('_live',true,'_record',true,'_saved_id',p_id,'_removed',(select coalesce(jsonb_agg(jsonb_build_object('table',c->>'table','id',c->>'id')),'[]') from jsonb_array_elements(p_changes)c where c->'values'='null'::jsonb));
end $$;
revoke all on function garments_erp.production_setup_record(text,text,jsonb) from public,anon,authenticated;
do $$declare definition text;needle text:=$needle$return garments_erp.production_workspace() || jsonb_build_object('_saved_id', root_id);$needle$;begin
 definition:=pg_get_functiondef('garments_erp.save_production_setup(text,jsonb,text,jsonb)'::regprocedure);
 if position(needle in definition)=0 then raise exception 'Setup response insertion point changed';end if;
 execute replace(definition,needle,'return garments_erp.production_setup_record(p_resource,root_id,p_changes);');
end $$;
revoke all on function public.erp_production_setup_page(text,text,integer,integer),public.erp_production_item_choices() from public,anon;
grant execute on function public.erp_production_setup_page(text,text,integer,integer),public.erp_production_item_choices() to authenticated;
notify pgrst,'reload schema';
commit;
