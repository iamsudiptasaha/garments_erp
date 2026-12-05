-- Preserve the Fabric command and its transaction; serialize only the saved aggregate.
begin;
create function garments_erp.fabric_record_response(p_resource text,p_table text,p_id text,p_changes jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb:='{}';t text;predicate text;rows jsonb;contract jsonb:=garments_erp.fabric_contract();
begin
 if not garments_access.has_screen_permission(p_resource,'view') then return jsonb_build_object('_record',true,'_live',true,'_saved_id',p_id);end if;
 if not contract?p_resource or not (contract->p_resource)?p_table then raise exception 'Invalid Fabric response scope';end if;
 for t in select jsonb_object_keys(contract->p_resource) loop
  predicate:=case
   when t=p_table then 'x.id=$1::bigint'
   when p_table='lab_dip' and t='lab_dip_version' then 'x.lab_dip_id=$1::bigint'
   when p_table='yarn_purchase_order' and t='yarn_purchase_order_item' then 'x.purchase_order_number_id=$1::bigint'
   when p_table='yarn_bill' and t='yarn_bill_item' then 'x.yarn_bill_id=$1::bigint'
   when p_table='knitting_bill' and t='knitting_bill_item' then 'x.knitting_bill_id=$1::bigint'
   when p_table='dyeing_program' and t in ('dyeing_program_lab_dip','dyeing_program_item') then 'x.dyeing_program_id=$1::bigint'
   when p_table='dyed_fabric_bill' and t='dyed_fabric_item' then 'x.dyed_fabric_bill_id=$1::bigint'
   when p_table='dyed_fabric_bill' and t='batch_no_lab_dip_version_map' then 'x.dyed_fabric_item_id in(select id from garments_erp.dyed_fabric_item where dyed_fabric_bill_id=$1::bigint)'
   when p_table in ('yarn_supplier','knitter','dyer') and t='contacts' then format('x.id in(select contacts_id from garments_erp.%I where id=$1::bigint)',p_table)
   else 'false' end;
  execute format('select coalesce(jsonb_agg(garments_erp.fabric_json(%L,to_jsonb(x)) order by x.id),''[]''::jsonb) from garments_erp.%I x where %s',t,t,predicate) into rows using p_id;
  result:=result||jsonb_build_object(t,rows);
 end loop;
 if p_table='lab_dip' then
  result:=result||jsonb_build_object('lab_dip_version_item',(select coalesce(jsonb_agg(garments_erp.fabric_json('lab_dip_version_item',to_jsonb(x)) order by x.id),'[]') from garments_erp.lab_dip_version_item x join garments_erp.lab_dip_version v on v.id=x.lab_dip_version_id where v.lab_dip_id=p_id::bigint));
 end if;
 if p_table='dyeing_program' then
  result:=result||jsonb_build_object('fabric_plan_dyeing_link',(select coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object('item_part_fabric_id',x.item_part_fabric_id::text,'dyeing_program_item_id',x.dyeing_program_item_id::text)),'[]') from garments_erp.fabric_plan_dyeing_link x join garments_erp.dyeing_program_item i on i.id=x.dyeing_program_item_id where i.dyeing_program_id=p_id::bigint));
 end if;
 return result||jsonb_build_object('_live',true,'_record',true,'_saved_id',p_id,'_removed',(select coalesce(jsonb_agg(jsonb_build_object('table',c->>'table','id',c->>'id')),'[]') from jsonb_array_elements(p_changes) c where c->'values'='null'::jsonb));
end $$;
revoke all on function garments_erp.fabric_record_response(text,text,text,jsonb) from public,anon,authenticated;
do $$declare definition text;needle text:=$needle$return garments_erp.fabric_snapshot() || jsonb_build_object('_saved_id', root_id);$needle$;begin
 definition:=pg_get_functiondef('garments_erp.save_fabric_document_core(text,jsonb,text,jsonb,bigint)'::regprocedure);
 if position(needle in definition)=0 then raise exception 'Fabric response insertion point changed';end if;
 execute replace(definition,needle,'return garments_erp.fabric_record_response(p_resource,root_table,root_id,p_changes);');
end $$;
do $$declare definition text;needle text:='return garments_erp.fabric_snapshot();';begin
 definition:=pg_get_functiondef('garments_erp.add_lab_dip_review(bigint,bigint,date,text,bigint)'::regprocedure);
 if position(needle in definition)=0 then raise exception 'Lab Dip response insertion point changed';end if;
 execute replace(definition,needle,$replacement$return garments_erp.fabric_record_response('labDips','lab_dip',(select lab_dip_id::text from garments_erp.lab_dip_version where id=p_version),'[]'::jsonb);$replacement$);
end $$;
commit;
