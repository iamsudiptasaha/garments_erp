begin;
create function public.erp_fabric_reference_page(p_screen text,p_search text default '',p_filters jsonb default '[]',p_sort jsonb default '[]',p_offset integer default 0,p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare t text;projection text;ordering text:='';rule jsonb;rows jsonb;ids bigint[];total bigint;raw_rows jsonb;permitted text[];numeric_fields text[];
begin
 if not garments_access.has_screen_permission(p_screen,'view') then raise exception 'Fabric access required' using errcode='42501';end if;
 case p_screen
 when 'colours' then t:='color_map';permitted:=array['name','pantone','mappings'];numeric_fields:=array['mappings'];
 projection:=$q$jsonb_build_object('id',x.id::text,'documentId',x.id::text,'name',x.name,'pantone',coalesce(nullif(x.pantone_code,''),'—'),'mappings',case when $4 then (select count(*) from garments_erp.color_map_by_brand m where m.color_map_id=x.id) else 0 end)$q$;
 when 'yarnTypes' then t:='yarn_type';permitted:=array['name','count','uses'];numeric_fields:=array['uses'];
 projection:=$q$jsonb_build_object('id',x.id::text,'documentId',x.id::text,'name',x.name,'count',x.yarn_count,'uses',case when $4 then (select count(*) from garments_erp.yarn_purchase_order_item l where l.yarn_type_id=x.id) else 0 end)$q$;
 when 'fabricTypes' then t:='fabric_type';permitted:=array['name','series','knitting','programs'];numeric_fields:=array['series','knitting','programs'];
 projection:=$q$jsonb_build_object('id',x.id::text,'documentId',x.id::text,'name',x.name,'series',x.series,'knitting',case when $4 then (select count(*) from garments_erp.knitting_bill_item l where l.fabric_type_id=x.id) else 0 end,'programs',case when $5 then (select count(*) from garments_erp.dyeing_program_item l where l.fabric_type_id=x.id) else 0 end)$q$;
 else raise exception 'Unsupported Fabric page';end case;
 if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset<0 or p_search is null or length(p_search)>200 or jsonb_typeof(p_filters) is distinct from 'array' or jsonb_array_length(p_filters)>20 or jsonb_typeof(p_sort) is distinct from 'array' or jsonb_array_length(p_sort)>10
 or exists(select 1 from jsonb_array_elements(p_filters) f where f->>'id' is null or not(f->>'id'=any(permitted)) or f->>'operator' is null or not(f->>'operator'=any(array['contains','is','is not'])) or f->>'value' is null)
 or exists(select 1 from jsonb_array_elements(p_sort) s where s->>'id' is null or not(s->>'id'=any(permitted))) then raise exception 'Invalid Fabric page';end if;
 for rule in select value from jsonb_array_elements(p_sort) loop
 ordering:=ordering||case when ordering='' then '' else ',' end||format(case when rule->>'id'=any(numeric_fields) then '(row->>%L)::numeric %s nulls last' else 'row->>%L %s nulls last' end,rule->>'id',case when coalesce((rule->>'desc')::boolean,false) then 'desc' else 'asc' end);
 end loop;
 if ordering='' then ordering:='row->>''name'' asc';end if;
 execute format($query$
 with projected as materialized(select x.id,%s row from garments_erp.%I x),matched as materialized(
 select * from projected where (btrim($1)='' or exists(select 1 from jsonb_each_text(row) e where e.key not in ('id','documentId') and strpos(lower(e.value),lower(btrim($1)))>0))
 and not exists(select 1 from jsonb_array_elements($2) f where btrim(f->>'value')<>'' and not(case f->>'operator'
 when 'is' then lower(coalesce(row->>(f->>'id'),''))=lower(f->>'value')
 when 'is not' then lower(coalesce(row->>(f->>'id'),''))<>lower(f->>'value')
 else strpos(lower(coalesce(row->>(f->>'id'),'')),lower(f->>'value'))>0 end))
 ),page as(select * from matched order by %s,id limit $6 offset $3)
 select (select count(*) from matched),coalesce(jsonb_agg(row),'[]'),coalesce(array_agg(id),'{}') from page
 $query$,projection,t,ordering) into total,rows,ids using p_search,p_filters,p_offset,
 -- Match the old snapshot's table visibility; usage counts do not reveal denied records.
 exists(select 1 from garments_access.app_resource_table m join garments_access.app_db_table d on d.id=m.app_db_table_id join garments_access.app_resource r on r.id=m.app_resource_id where d.schema_name='garments_erp' and d.table_name=case p_screen when 'colours' then 'color_map_by_brand' when 'yarnTypes' then 'yarn_purchase_order_item' else 'knitting_bill_item' end and m.can_view and garments_access.has_screen_permission(r.key,'view')),
 exists(select 1 from garments_access.app_resource_table m join garments_access.app_db_table d on d.id=m.app_db_table_id join garments_access.app_resource r on r.id=m.app_resource_id where d.schema_name='garments_erp' and d.table_name='dyeing_program_item' and m.can_view and garments_access.has_screen_permission(r.key,'view')),p_limit;
 execute format('select coalesce(jsonb_agg(garments_erp.fabric_json(%L,to_jsonb(x)) order by x.id),''[]'') from garments_erp.%I x where id=any($1)',t,t) into raw_rows using ids;
 return jsonb_build_object('_live',true,t,raw_rows,'_reference_page',jsonb_build_object('screen',p_screen,'rows',rows,'total',total,'offset',p_offset,'hasNext',p_offset+cardinality(ids)<total));
end $$;
revoke all on function public.erp_fabric_reference_page(text,text,jsonb,jsonb,integer,integer) from public,anon;
grant execute on function public.erp_fabric_reference_page(text,text,jsonb,jsonb,integer,integer) to authenticated;
create function public.erp_fabric_reference_record(p_screen text,p_id bigint) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare t text;begin
 t:=case p_screen when 'colours' then 'color_map' when 'yarnTypes' then 'yarn_type' when 'fabricTypes' then 'fabric_type' else null end;
 if t is null or not garments_access.has_screen_permission(p_screen,'view') then raise exception 'Fabric access required' using errcode='42501';end if;
 return garments_erp.fabric_record_response(p_screen,t,p_id::text,'[]');
end $$;
revoke all on function public.erp_fabric_reference_record(text,bigint) from public,anon;
grant execute on function public.erp_fabric_reference_record(text,bigint) to authenticated;
notify pgrst,'reload schema';
commit;
