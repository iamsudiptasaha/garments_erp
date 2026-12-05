-- Synthetic transactional contracts. No hosted data or business formula changes.
begin;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000001"}',true);
insert into garments_erp.color_map(id,name) overriding system value select 886600000+n,'PAGE-COLOUR-'||lpad(n::text,2,'0') from generate_series(1,51)n;
insert into garments_erp.brand_list(id,brand,contacts_id,contact_purpose_id) overriding system value values(886600001,'Page brand',900001,900001);
insert into garments_erp.color_map_by_brand(color_map_id,brand_list_id) select 886600000+n,886600001 from generate_series(1,51)n;
insert into garments_erp.part_list(id,part) overriding system value values(886700000,'Bounded Part');
insert into garments_erp.item(id,style_code) overriding system value select 886700000+n,'LEGACYBOUND-'||n from generate_series(1,201)n;
insert into garments_erp.item_part(id,item_id,part_list_id) overriding system value select 886700000+n,886700000+n,886700000 from generate_series(1,201)n;
set local role authenticated;
do $$declare first_page jsonb;last_page jsonb;row jsonb;saved jsonb;begin
 if has_function_privilege('anon','public.erp_production_page(text,jsonb,jsonb,integer,integer,bigint,bigint)','execute')
 or has_function_privilege('authenticated','garments_erp.production_workspace_scope(bigint[],boolean)','execute')
 or has_function_privilege('authenticated','garments_erp.fabric_record_response(text,text,text,jsonb)','execute')
 or has_table_privilege('authenticated','garments_erp.production_command_receipt','select')
 then raise exception 'TEST: bounded transport exposed internal access';end if;
 first_page:=public.erp_fabric_reference_page('colours','PAGE-COLOUR-','[{"id":"mappings","operator":"is","value":"1"}]','[{"id":"name","desc":true}]',0,50);
 last_page:=public.erp_fabric_reference_page('colours','PAGE-COLOUR-','[]','[{"id":"name","desc":true}]',50,50);
 if first_page->'_reference_page'->>'total'<>'51' or jsonb_array_length(first_page->'color_map')<>50
 or first_page->'_reference_page'->'rows'->0->>'name'<>'PAGE-COLOUR-51'
 or last_page->'_reference_page'->'rows'->0->>'name'<>'PAGE-COLOUR-01'
 or last_page->'_reference_page'->>'hasNext'<>'false' then raise exception 'TEST: Fabric paging/filter/sort/count scope changed';end if;
 row:=public.erp_fabric_reference_record('colours',886600001)->'color_map'->0;
 saved:=public.erp_save_fabric_document('colours',jsonb_build_object('table','color_map','id',row->>'id','before',row),'edit',jsonb_build_array(jsonb_build_object('table','color_map','id',row->>'id','before',row,'values',jsonb_build_object('name','PAGE-COLOUR-EDIT','pantone_code',null))));
 if saved->>'_record'<>'true' or jsonb_array_length(saved->'color_map')<>1 or saved->'color_map'->0->>'name'<>'PAGE-COLOUR-EDIT'
 then raise exception 'TEST: Fabric write serialized unrelated records or lost its saved row';end if;
 begin perform public.erp_production_workspace();raise exception 'TEST: unsafe legacy graph accepted';exception when program_limit_exceeded then null;end;
 begin perform public.erp_production_snapshot();raise exception 'TEST: unsafe legacy document graph accepted';exception when program_limit_exceeded then null;end;
 saved:=public.erp_production_page('LEGACYBOUND-');
 if saved->'_page'->>'total'<>'201' or jsonb_array_length(saved->'item_part')<>50 then raise exception 'TEST: bounded transport stopped working above legacy limit';end if;
 saved:=public.erp_production_setup_page('productionItems');
 if jsonb_array_length(saved->'production_records')<>0 or jsonb_array_length(saved->'job')<>0 or jsonb_array_length(saved->'stage_pieces')<>0
 then raise exception 'TEST: setup read included transaction history';end if;
 begin perform public.erp_production_page(p_limit=>null);raise exception 'TEST: null limit accepted';exception when raise_exception then if sqlerrm='TEST: null limit accepted' then raise;end if;end;
 begin perform public.erp_fabric_reference_page('colours',p_sort=>'[{"id":"name;select 1"}]');raise exception 'TEST: arbitrary sort accepted';exception when raise_exception then if sqlerrm='TEST: arbitrary sort accepted' then raise;end if;end;
end $$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000099',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000099","aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000002"}',true);
set local role authenticated;
do $$begin
 begin perform public.erp_production_page();raise exception 'TEST: unauthorized Production page';exception when insufficient_privilege then null;end;
 begin perform public.erp_fabric_reference_page('colours');raise exception 'TEST: unauthorized Fabric page';exception when insufficient_privilege then null;end;
 begin perform public.erp_production_request_status(gen_random_uuid());raise exception 'TEST: unauthorized receipt';exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
