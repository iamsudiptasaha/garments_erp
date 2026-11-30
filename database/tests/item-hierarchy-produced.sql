-- Synthetic local fixtures only. All changes roll back.
\set ON_ERROR_STOP on
begin;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000001"}',true);
create function pg_temp.ok(v boolean,msg text) returns void language plpgsql as $$begin if v is distinct from true then raise exception 'TEST: %',msg;end if;end $$;
do $$begin
 if has_table_privilege('authenticated','garments_erp.item_produced_variant','select,insert,update,delete')
 or has_table_privilege('authenticated','garments_erp.sellable_product_price_costing','select,insert,update,delete')
 or has_function_privilege('authenticated','garments_erp.item_completed_matrix(bigint)','execute')
 or has_function_privilege('anon','public.erp_create_finished_catalogue_entry(text,jsonb)','execute')
 then raise exception 'TEST: private receipt/pricing boundary exposed';end if;
end $$;
insert into garments_erp.item(id,style_code) values(982001,'Hierarchy set'),(982002,'Unrelated Item');
insert into garments_erp.variant(id,item_id,variant_name) values(982001,982001,'Red'),(982002,982001,'Black'),(982003,982002,'Red');
insert into garments_erp.part_list(id,part) values(982001,'Top'),(982002,'Pant'),(982003,'Lining');
insert into garments_erp.item_part(id,item_id,part_list_id) values(982001,982001,982001),(982002,982001,982001),(982003,982001,982002),(982004,982001,982002);
insert into garments_erp.variant_item(id,item_part_id,variant_id) values(982001,982001,982001),(982002,982002,982002),(982003,982003,982001),(982004,982004,982002);
insert into garments_erp.size_list(id,size) values(982001,'Hierarchy M'),(982002,'Hierarchy L');
insert into garments_erp.item_size_list(id,item_id,size_list_id) values(982001,982001,982001),(982002,982001,982002);
insert into garments_erp.item_cut_ratio(item_size_list_id,pieces) values(982001,100),(982002,60);
insert into garments_erp.fabric_type(id,name) values(982001,'Hierarchy jersey');
insert into garments_erp.item_part_fabric(variant_item_id,fabric_type_id,consumption_per_piece_kg)
select id,982001,0.2 from garments_erp.variant_item where id between 982001 and 982004;
select pg_temp.ok((select count(*)=4 and min(planned_pieces)=160 and max(planned_pieces)=160 and sum(required_kg)=128 from garments_erp.fabric_plan_requirements where item_id=982001),'Planner uses full per-size Item plan for only the four required combinations');
set constraints all immediate;
set constraints all deferred;
do $$begin
 begin insert into garments_erp.variant(item_id,variant_name) values(982001,'Red');raise exception 'TEST: duplicate Item name';exception when unique_violation then null;end;
 begin update garments_erp.variant_item set variant_id=982003 where id=982001;set constraints all immediate;raise exception 'TEST: foreign Item accepted';exception when raise_exception then if sqlerrm like 'TEST:%' then raise;end if;end;
 begin insert into garments_erp.item_part(item_id,part_list_id) values(982001,982001);set constraints all immediate;raise exception 'TEST: orphan part accepted';exception when raise_exception then if sqlerrm like 'TEST:%' then raise;end if;end;
end $$;
-- Start and hand over each required combination independently; unrelated Item has no parts.
do $$declare part bigint;r jsonb;j text;pid text;q jsonb;begin
 for part in select id from garments_erp.item_part where item_id=982001 order by id loop
  r:=public.erp_move_production(jsonb_build_object('action','start','item_part_id',part::text,'to_stage_id',(select id::text from garments_erp.stage order by sort_order limit 1),'verified_by','900002'),null);
  pid:=r->>'production_id';j:=r->>'job_id';
  r:=public.erp_move_production(jsonb_build_object('action','advance','production_id',pid,'from_job_id',j,'to_stage_id',(select id::text from garments_erp.stage where abbr='RFP'),'verified_by','900002','expected_transition_id','0','pieces','[]'::jsonb),null);
  perform pg_temp.ok((select count(*)=2 and min(sp.pieces_stock_in)=60 and max(sp.pieces_stock_in)=100 from garments_erp.stage_pieces sp join garments_erp.variant_item_per_job vj on vj.id=sp.variant_item_per_job_id where vj.job_id=(r->>'job_id')::bigint),'full planned quantity per required combination and size');
  select jsonb_agg(jsonb_build_object('variant_item_id',vi.id::text,'item_size_list_id',sz.id::text,'pieces_stock_out',case sz.id when 982001 then 100+(part-982001) else 60+(part-982001) end)) into q from garments_erp.variant_item vi cross join garments_erp.item_size_list sz where vi.item_part_id=part and sz.item_id=982001;
  perform public.erp_move_production(jsonb_build_object('action','advance','production_id',pid,'from_job_id',r->>'job_id','to_stage_id',(select id::text from garments_erp.stage where abbr='RTD'),'verified_by','900002','expected_transition_id',r->>'transition_id','pieces',q),null);
 end loop;
end $$;
select pg_temp.ok((select count(*)=8 and min(eligible_pieces)=60 and max(eligible_pieces)=100 from garments_erp.item_completed_matrix(982001)),'matrix uses minimum, never sum');
do $$begin
 begin update garments_erp.variant_item set variant_id=982002 where id=982001;raise exception 'TEST: production variant reassigned';exception when raise_exception then if sqlerrm not like 'A used variant-part association%' then raise;end if;end;
 begin update garments_erp.item_part set part_list_id=982002 where id=982001;raise exception 'TEST: production part reclassified';exception when raise_exception then if sqlerrm not like 'A production Item Part cannot%' then raise;end if;end;
end $$;
-- A required part without a Job contributes zero; it never invents a completion.
do $$declare part bigint;begin
 begin
  set constraints all deferred;
  insert into garments_erp.item_part(item_id,part_list_id) values(982001,982003) returning id into part;
  insert into garments_erp.variant_item(item_part_id,variant_id) values(part,982001);
  perform pg_temp.ok((select max(eligible_pieces)=0 from garments_erp.item_completed_matrix(982001)),'unstarted required combination blocks eligibility');
  raise exception using errcode='ZX001',message='rollback unstarted fixture';
 exception when sqlstate 'ZX001' then null;end;
end $$;
-- An editable empty Variant must block eligibility, new drafts and receipts.
do $$declare v bigint;begin
 begin
  insert into garments_erp.variant(item_id,variant_name) values(982001,'Empty editable') returning id into v;
  perform pg_temp.ok((select max(eligible_pieces)=0 from garments_erp.item_completed_matrix(982001)),'empty variant blocks all size eligibility');
  begin perform public.erp_item_costing_start(982001);raise exception 'TEST: empty variant costed';
  exception when raise_exception then if sqlerrm not like 'Every item part must have a current job%' and sqlerrm not like 'No accepted production pieces%' then raise;end if;end;
  raise exception using errcode='ZX001',message='rollback empty fixture';
 exception when sqlstate 'ZX001' then null;end;
end $$;
-- Duplicate part types are rejected by a real deferred unique constraint.
do $$declare p bigint;begin
 begin
  set constraints all deferred;
  insert into garments_erp.item_part(item_id,part_list_id) values(982001,982001) returning id into p;
  insert into garments_erp.variant_item(item_part_id,variant_id) values(p,982001);
  set constraints all immediate;
  raise exception 'TEST: duplicate variant-part type accepted';
 exception when unique_violation then null;end;
end $$;
-- Missing a completed cell cannot disappear from the denominator.
do $$begin
 delete from garments_erp.stage_pieces where id=(select sp.id from garments_erp.stage_pieces sp join garments_erp.variant_item_per_job vj on vj.id=sp.variant_item_per_job_id join garments_erp.job j on j.id=vj.job_id where j.latest and vj.variant_item_id=982004 and sp.item_size_list_id=982001);
 perform pg_temp.ok((select max(eligible_pieces)=0 from garments_erp.item_completed_matrix(982001) where item_size_list_id=982001),'missing completion cell contributes zero');
 insert into garments_erp.stage_pieces(variant_item_per_job_id,item_size_list_id,pieces_stock_in,pieces_stock_out) select vj.id,982001,103,0 from garments_erp.variant_item_per_job vj join garments_erp.job j on j.id=vj.job_id where j.latest and vj.variant_item_id=982004;
end $$;
set local role authenticated;
do $$declare draft text;cost jsonb;lines jsonb;receipt text;job bigint;choices jsonb;begin
 draft:=public.erp_item_costing_start(982001);
 perform pg_temp.ok(draft=public.erp_item_costing_start(982001),'draft retry preserves identity');
 cost:=public.erp_item_costing_read(982001)->0;
 perform pg_temp.ok((cost->>'completed_units')::numeric=160,'new draft denominator is per-size minimum sum');
 select jsonb_agg(jsonb_build_object('id',l->>'id','approved_quantity',case when l->>'peripheral_type' is null then 160 else null end,'approved_rate',case when l->>'peripheral_type' is null then 10 else 0 end)) into lines from jsonb_array_elements(cost->'lines') l;
 -- Simulate authorized rectification after draft creation; retain manual lines.
 reset role;
 update garments_erp.stage_pieces set pieces_stock_in=99 where id=(select sp.id from garments_erp.stage_pieces sp join garments_erp.variant_item_per_job vj on vj.id=sp.variant_item_per_job_id join garments_erp.job j on j.id=vj.job_id where j.latest and vj.variant_item_id=982001 and sp.item_size_list_id=982001);
 set local role authenticated;
 begin perform public.erp_item_costing_save(draft::bigint,(cost->>'updated_at')::timestamptz,lines,true);raise exception 'TEST: stale draft finalized';
 exception when raise_exception then if sqlerrm not like 'Completion changed.%' then raise;end if;end;
 reset role;
 begin update garments_erp.item_costing set item_costing_status_id=(select id from garments_erp.item_costing_status where name='finalized') where id=draft::bigint;raise exception 'TEST: direct stale finalization accepted';
 exception when raise_exception then if sqlerrm not like 'Completion changed.%' then raise;end if;end;
 set local role authenticated;
 perform public.erp_item_costing_save(draft::bigint,(cost->>'updated_at')::timestamptz,lines,false);
 cost:=public.erp_item_costing_read(982001)->0;
 perform pg_temp.ok((cost->>'completed_units')::numeric=159,'save refreshes stale denominator for operator review');
 perform pg_temp.ok(cost->>'id'=draft and exists(select 1 from jsonb_array_elements(cost->'lines') l where (l->>'approved_quantity')::numeric=160),'refresh preserves draft and manual input');
 -- Restore evidence, save again and review before normal finalization.
 reset role;
 update garments_erp.stage_pieces set pieces_stock_in=100 where id=(select sp.id from garments_erp.stage_pieces sp join garments_erp.variant_item_per_job vj on vj.id=sp.variant_item_per_job_id join garments_erp.job j on j.id=vj.job_id where j.latest and vj.variant_item_id=982001 and sp.item_size_list_id=982001);
 set local role authenticated;
 perform public.erp_item_costing_save(draft::bigint,(cost->>'updated_at')::timestamptz,lines,false);
 cost:=public.erp_item_costing_read(982001)->0;
 perform public.erp_item_costing_save(draft::bigint,(cost->>'updated_at')::timestamptz,lines,true);
 -- An empty Variant added after final costing also blocks the receipt.
 reset role;
 begin
  insert into garments_erp.variant(item_id,variant_name) values(982001,'Empty at receipt');
  begin perform public.erp_create_finished_production(982001,(select j.id from garments_erp.job j join garments_erp.production p on p.id=j.production_id join garments_erp.item_part ip on ip.id=p.item_part_id where ip.item_id=982001 and j.latest limit 1),900002,'{"982001":1}','98200000-0000-4000-8000-000000000099');raise exception 'TEST: empty variant receipt accepted';
  exception when raise_exception then if sqlerrm not like '%exceed completed eligibility%' then raise;end if;end;
  raise exception using errcode='ZX001',message='rollback empty receipt fixture';
 exception when sqlstate 'ZX001' then null;end;
 set local role authenticated;
 choices:=public.erp_finished_goods_choices(false);
 perform pg_temp.ok(exists(select 1 from jsonb_array_elements(choices->'items') i where i->>'id'='982001' and jsonb_array_length(i->'completion_matrix')=8),'choices expose shared completion matrix');
 select (i->'jobs'->0->>'id')::bigint into job from jsonb_array_elements(choices->'items') i where i->>'id'='982001';
 begin perform public.erp_create_finished_production(982001,job,900002,'{"982001":101}','98200000-0000-4000-8000-000000000001');raise exception 'TEST: excess accepted';exception when raise_exception then if sqlerrm not like '%exceed completed eligibility%' then raise;end if;end;
 begin perform public.erp_create_finished_production(982001,job,900002,'{"982001":-1}','98200000-0000-4000-8000-000000000001');raise exception 'TEST: negative accepted';exception when raise_exception then if sqlerrm not like 'Enter valid whole%' then raise;end if;end;
 receipt:=public.erp_create_finished_production(982001,job,900002,'{"982001":90,"982002":50}','98200000-0000-4000-8000-000000000001');
 perform pg_temp.ok(receipt=public.erp_create_finished_production(982001,job,900002,'{"982001":90,"982002":50}','98200000-0000-4000-8000-000000000001'),'receipt retry');
 begin perform public.erp_create_finished_production(982001,job,900002,'{"982001":10}','98200000-0000-4000-8000-000000000002');raise exception 'TEST: repeated receipt';exception when raise_exception then if sqlerrm not like 'Production is already finalized%' then raise;end if;end;
 perform pg_temp.ok((public.erp_item_costing_read(982001)->0->>'completed_units')::numeric=160,'lower declaration leaves finalized denominator unchanged');
 perform public.erp_adjust_finished_stock(982001,982001,2,'Authorized count correction',900002,'98200000-0000-4000-8000-000000000003');
end $$;
reset role;
select pg_temp.ok((select count(*)=2 from garments_erp.item_produced_variant s join garments_erp.item_produced r on r.id=s.item_produced_id where r.item_id=982001),'automatic variant snapshots');
update garments_erp.variant set variant_name='Renamed Red' where id=982001;
select pg_temp.ok((select bool_and(variant_name_snapshot='Red') from garments_erp.item_produced_variant where variant_id=982001),'snapshot survives rename');
do $$begin
 begin insert into garments_erp.item_produced_variant(item_produced_id,variant_id,variant_name_snapshot,share_weight_snapshot) select id,982003,'Red',1 from garments_erp.item_produced where item_id=982001;raise exception 'TEST: foreign Item snapshot accepted';exception when raise_exception then if sqlerrm not like 'Snapshot must identify%' then raise;end if;end;
 begin update garments_erp.item_produced_variant set variant_name_snapshot='Edited' where variant_id=982001;raise exception 'TEST: snapshot mutable';exception when raise_exception then if sqlerrm not like 'Verified finished stock records%' then raise;end if;end;
end $$;
-- Costing history and historical selling-price selections are independent of future defaults.
do $$declare c1 bigint;c2 bigint;draft text;cost jsonb;lines jsonb;prod1 bigint;prod2 bigint;u1 bigint;u2 bigint;foreign_unit bigint;ptype bigint;price1 bigint;price2 bigint;price3 bigint;before_count bigint;old_cost jsonb;begin
 select c.id,to_jsonb(c) into c1,old_cost from garments_erp.item_costing c where c.item_id=982001 order by version limit 1;
 draft:=public.erp_item_costing_start(982001);cost:=public.erp_item_costing_read(982001)->0;
 select jsonb_agg(jsonb_build_object('id',l->>'id','approved_quantity',case when l->>'peripheral_type' is null then 160 else null end,'approved_rate',case when l->>'peripheral_type' is null then 20 else 0 end)) into lines from jsonb_array_elements(cost->'lines') l;
 -- Simulate authorized rectification after draft creation; retain manual lines.
 reset role;
 update garments_erp.stage_pieces set pieces_stock_in=99 where id=(select sp.id from garments_erp.stage_pieces sp join garments_erp.variant_item_per_job vj on vj.id=sp.variant_item_per_job_id join garments_erp.job j on j.id=vj.job_id where j.latest and vj.variant_item_id=982001 and sp.item_size_list_id=982001);
 set local role authenticated;
 begin perform public.erp_item_costing_save(draft::bigint,(cost->>'updated_at')::timestamptz,lines,true);raise exception 'TEST: stale draft finalized';
 exception when raise_exception then if sqlerrm not like 'Completion changed.%' then raise;end if;end;
 perform public.erp_item_costing_save(draft::bigint,(cost->>'updated_at')::timestamptz,lines,false);
 cost:=public.erp_item_costing_read(982001)->0;
 perform pg_temp.ok((cost->>'completed_units')::numeric=159,'save refreshes stale denominator for operator review');
 perform pg_temp.ok(cost->>'id'=draft and exists(select 1 from jsonb_array_elements(cost->'lines') l where (l->>'approved_quantity')::numeric=160),'refresh preserves draft and manual input');
 -- Restore evidence, save again and review before normal finalization.
 reset role;
 update garments_erp.stage_pieces set pieces_stock_in=100 where id=(select sp.id from garments_erp.stage_pieces sp join garments_erp.variant_item_per_job vj on vj.id=sp.variant_item_per_job_id join garments_erp.job j on j.id=vj.job_id where j.latest and vj.variant_item_id=982001 and sp.item_size_list_id=982001);
 set local role authenticated;
 perform public.erp_item_costing_save(draft::bigint,(cost->>'updated_at')::timestamptz,lines,false);
 cost:=public.erp_item_costing_read(982001)->0;
 perform public.erp_item_costing_save(draft::bigint,(cost->>'updated_at')::timestamptz,lines,true);c2:=draft::bigint;
 reset role;
 perform pg_temp.ok((select to_jsonb(c)=old_cost from garments_erp.item_costing c where c.id=c1),'new version preserves finalized historical record');
 prod1:=public.erp_create_finished_catalogue_entry('products','{"sku":"HIERARCHY-PRICE-X","name":"Set X","employee_id":"900002","components":[{"size_id":"982001","pieces":1},{"size_id":"982002","pieces":2}]}')::bigint;
 prod2:=public.erp_create_finished_catalogue_entry('products','{"sku":"HIERARCHY-PRICE-Y","name":"Set Y","employee_id":"900002","components":[{"size_id":"982001","pieces":1}]}')::bigint;
 ptype:=public.erp_create_finished_catalogue_entry('priceTypes','{"name":"Hierarchy wholesale"}')::bigint;
 select min(id) into u1 from garments_erp.sellable_unit where sellable_product_id=prod1;
 select min(id) into u2 from garments_erp.sellable_unit where sellable_product_id=prod2;
 select count(*) into before_count from garments_erp.item_in_store_price;
 begin
  perform public.erp_create_finished_catalogue_entry('prices',jsonb_build_object('product_id',prod1,'type_id',ptype,'version','missing','price_per_piece',99,'date',current_date,'costings',jsonb_build_array(jsonb_build_object('sellable_unit_id',u1,'item_costing_id',c1))));
  raise exception 'TEST: partial price accepted';
 exception when raise_exception then if sqlerrm not like 'A new price requires%' then raise;end if;end;
 perform pg_temp.ok((select count(*)=before_count from garments_erp.item_in_store_price),'incomplete price rolls back header and associations');
 begin
  perform public.erp_create_finished_catalogue_entry('prices',jsonb_build_object('product_id',prod1,'type_id',ptype,'version','cross-product','price_per_piece',99,'date',current_date,'costings',jsonb_build_array(jsonb_build_object('sellable_unit_id',u2,'item_costing_id',c1))));
  raise exception 'TEST: cross-product accepted';
 exception when raise_exception then if sqlerrm not like 'Select a finalized receipt-linked%' then raise;end if;end;
 price1:=public.erp_create_finished_catalogue_entry('prices',jsonb_build_object('product_id',prod1,'type_id',ptype,'version','v1','price_per_piece',100,'date',current_date,'costings',(select jsonb_agg(jsonb_build_object('sellable_unit_id',id,'item_costing_id',c1)) from garments_erp.sellable_unit where sellable_product_id=prod1)))::bigint;
 price2:=public.erp_create_finished_catalogue_entry('prices',jsonb_build_object('product_id',prod2,'type_id',ptype,'version','v1','price_per_piece',200,'date',current_date,'costings',jsonb_build_array(jsonb_build_object('sellable_unit_id',u2,'item_costing_id',c2))))::bigint;
 price3:=public.erp_create_finished_catalogue_entry('prices',jsonb_build_object('product_id',prod1,'type_id',ptype,'version','v2','price_per_piece',300,'date',current_date,'costings',(select jsonb_agg(jsonb_build_object('sellable_unit_id',id,'item_costing_id',c2)) from garments_erp.sellable_unit where sellable_product_id=prod1)))::bigint;
 perform pg_temp.ok((select count(*)=5 from garments_erp.sellable_product_price_costing where item_in_store_price_id in(price1,price2,price3)),'complete per-unit references across products and versions');
 perform pg_temp.ok((select bool_and(item_costing_id=c1) from garments_erp.sellable_product_price_costing where item_in_store_price_id=price1),'old price keeps old costing');
 begin update garments_erp.sellable_product_price_costing set item_costing_id=c2 where item_in_store_price_id=price1;raise exception 'TEST: price history mutable';exception when raise_exception then if sqlerrm not like 'Verified finished stock records%' then raise;end if;end;
 begin update garments_erp.item_in_store_price set price_per_piece=price_per_piece+1 where id=price1;raise exception 'TEST: price amount mutable';exception when raise_exception then if sqlerrm not like 'Verified finished stock records%' then raise;end if;end;
 begin update garments_erp.item_in_store_price set version='changed',date=current_date where id=price1;raise exception 'TEST: price identity mutable';exception when raise_exception then if sqlerrm not like 'Verified finished stock records%' then raise;end if;end;
 begin delete from garments_erp.item_in_store_price where id=price1;raise exception 'TEST: price deleted';exception when raise_exception then if sqlerrm not like 'Verified finished stock records%' then raise;end if;end;
 begin delete from garments_erp.sellable_product_price_costing where item_in_store_price_id=price1;raise exception 'TEST: price history deleted';exception when raise_exception then if sqlerrm not like 'Verified finished stock records%' then raise;end if;end;
 -- Wrong-Item references are rejected independently of the public create command.
 insert into garments_erp.sellable_product(sku,name) values('HIERARCHY-FOREIGN','Unverified fixture') returning id into prod2;
 insert into garments_erp.item_size_list(item_id,size_list_id) values(982002,982001) returning id into foreign_unit;
 insert into garments_erp.sellable_unit(sellable_product_id,item_id,item_size_list_id,share_weight) values(prod2,982002,foreign_unit,1) returning id into foreign_unit;
 begin insert into garments_erp.sellable_product_price_costing(sellable_unit_id,item_costing_id,item_in_store_price_id) values(foreign_unit,c1,price1);raise exception 'TEST: wrong Item reference';exception when raise_exception then if sqlerrm not like 'Select a finalized receipt-linked%' then raise;end if;end;
 perform pg_temp.ok(exists(select 1 from jsonb_array_elements(public.erp_finished_goods_catalogue()->'prices') p where p->>'id'=price1::text and jsonb_array_length(p->'costing_references')=2),'catalogue returns saved historical references');
end $$;
set constraints all immediate;
rollback;
