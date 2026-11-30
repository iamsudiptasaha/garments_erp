-- Synthetic, rollback-only local benchmark. Never run on hosted data.
\set ON_ERROR_STOP on
begin;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000001"}',true);
do $$declare i bigint;v bigint;p bigint;t bigint;sz bigint;s bigint;n integer;k integer;started timestamptz;sample_item bigint;begin
 insert into garments_erp.part_list(part) values('BENCH catalogue part') returning id into t;
 insert into garments_erp.size_list(size) values('BENCH size') returning id into sz;
 started:=clock_timestamp();
 for n in 1..500 loop
  insert into garments_erp.item(style_code) values('BENCH-'||n) returning id into i;
  sample_item:=i;
  insert into garments_erp.item_size_list(item_id,size_list_id) values(i,sz) returning id into s;
  insert into garments_erp.item_cut_ratio(item_size_list_id,pieces) values(s,100);
  for k in 1..2 loop
   insert into garments_erp.variant(item_id,variant_name) values(i,'Variant '||k) returning id into v;
   insert into garments_erp.item_part(item_id,part_list_id) values(i,t) returning id into p;
   insert into garments_erp.variant_item(item_part_id,variant_id) values(p,v);
  end loop;
 end loop;
 set constraints all immediate;
 raise notice '500 Items / 1000 Variants / 1000 parts, including deferred validation: % ms',round(extract(epoch from clock_timestamp()-started)*1000,2);
 started:=clock_timestamp();
 for n in 1..1000 loop perform * from garments_erp.item_completed_matrix(sample_item);end loop;
 raise notice '1000 per-Item completion calculations: % ms',round(extract(epoch from clock_timestamp()-started)*1000,2);
 started:=clock_timestamp();perform garments_erp.production_workspace();
 raise notice 'Task Board workspace load, 1000 unstarted parts: % ms',round(extract(epoch from clock_timestamp()-started)*1000,2);
 started:=clock_timestamp();perform public.erp_finished_goods_catalogue();
 raise notice 'Finished Goods catalogue: % ms',round(extract(epoch from clock_timestamp()-started)*1000,2);
end $$;
rollback;
