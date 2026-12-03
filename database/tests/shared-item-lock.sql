-- Synthetic, rollback-only acceptance of shared membership and permanent locking.
\set ON_ERROR_STOP on
begin;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000001"}',true);
create function pg_temp.ok(v boolean,msg text) returns void language plpgsql as $$begin if v is distinct from true then raise exception 'TEST: %',msg;end if;end $$;
create function pg_temp.denied(statement text,pattern text) returns void language plpgsql as $$
begin
 begin execute statement;exception when others then if sqlerrm~pattern then return;end if;raise;end;
 raise exception 'TEST: unexpected success: %',statement;
end $$;
insert into garments_erp.item(id,style_code) values(986001,'Shared-lock acceptance'),(986002,'Other Item');
insert into garments_erp.variant(id,item_id,variant_name) values(986001,986001,'Blue'),(986002,986001,'Red'),(986003,986002,'Other');
insert into garments_erp.part_list(id,part) values(986001,'Shared top'),(986002,'Shared bottom');
insert into garments_erp.item_part(id,item_id,part_list_id) values(986001,986001,986001),(986002,986001,986002);
insert into garments_erp.size_list(id,size) values(986001,'Shared M'),(986002,'Shared L');
insert into garments_erp.item_size_list(id,item_id,size_list_id) values(986001,986001,986001),(986002,986001,986002);
insert into garments_erp.item_cut_ratio(item_size_list_id,pieces) values(986001,100),(986002,80);
set constraints all immediate;
set constraints all deferred;
select pg_temp.ok((select count(*)=4 from garments_erp.variant_item vi join garments_erp.item_part p on p.id=vi.item_part_id where p.item_id=986001),'complete Cartesian membership generated without manual pairing');
select pg_temp.denied('insert into garments_erp.variant_item(item_part_id,variant_id) values(986001,986003);set constraints all immediate','same Item');
select pg_temp.denied('insert into garments_erp.item_part(item_id,part_list_id) values(986001,986001);set constraints all immediate','item_part_unique_type');
-- Files service commits as service_role: deferred membership must retain its
-- internal privileges without exposing either helper directly to that role.
set local role service_role;
update garments_erp.variant set variant_name='Other renamed' where id=986003;
set constraints all immediate;
reset role;
set constraints all deferred;
select pg_temp.ok(not has_function_privilege('service_role','garments_erp.item_structure_owners(text,jsonb,jsonb)','execute'),'ownership helper remains private to service role');
select pg_temp.ok(not has_function_privilege('service_role','garments_erp.sync_item_variant_membership(bigint)','execute'),'membership helper remains private to service role');
insert into garments_erp.fabric_type(id,name) values(986001,'Shared cotton');
insert into garments_erp.sub_part_list(id,part) overriding system value values(986001,'Body'),(986002,'Trim');
insert into garments_erp.item_part_fabric(variant_item_id,fabric_type_id,consumption_per_piece_kg,sub_part_list_id,sub_part_name)
select vi.id,986001,0.2,986001,'Body' from garments_erp.variant_item vi where vi.item_part_id=986001;
insert into garments_erp.item_part_fabric(variant_item_id,fabric_type_id,consumption_per_piece_kg,sub_part_list_id,sub_part_name)
select vi.id,986001,0.1,986002,'Trim' from garments_erp.variant_item vi where vi.item_part_id=986001;
select pg_temp.ok((select count(*)=4 and min(planned_pieces)=180 and sum(required_kg)=108 from garments_erp.fabric_plan_requirements where item_id=986001),'independent Sub Parts use full plan for each Variant');
-- Exact selected design references, including shared colour/Lab Dip and image records.
do $$declare brand bigint;colour bigint;mapping bigint;dyer bigint;lab bigint;version bigint;image bigint;begin
 insert into garments_erp.brand_list(contacts_id,contact_purpose_id,brand) values(900001,900001,'Shared locked design') returning id into brand;
 insert into garments_erp.dyer(contacts_id,contact_purpose_id) values(900001,900001) returning id into dyer;
 insert into garments_erp.color_map(name) values('Shared locked colour') returning id into colour;
 insert into garments_erp.color_map_by_brand(color_map_id,brand_list_id) values(colour,brand) returning id into mapping;
 insert into garments_erp.lab_dip(edition,color_map_by_brand_id,dyer_id) values(1,mapping,dyer) returning id into lab;
 insert into garments_erp.lab_dip_version(lab_dip_id,version,shade_card_no) values(lab,1,'LOCK-SWATCH') returning id into version;
 insert into garments_erp.lab_dip_version_status(status,sort_order) values('At Dyer',1) on conflict(sort_order) do nothing;
 insert into garments_erp.lab_dip_version_item(lab_dip_version_id,date,lab_dip_status_id) select version,current_date,id from garments_erp.lab_dip_version_status where sort_order=1;
 update garments_erp.item set brand_id=brand where id=986001;
 update garments_erp.item_part_fabric set lab_dip_id=lab where fabric_type_id=986001;
 insert into garments_erp.attachments(filename) values('Locked design.png') returning id into image;
 update garments_erp.item set image_attachment=image where id=986001;
end $$;
-- One Part starts production, remaining Item structure is still editable.
do $$declare r jsonb;pid text;j text;rev text;q jsonb;ready text;cutting text;req bigint;old_qty jsonb;before_orders jsonb;begin
 select id::text into ready from garments_erp.stage where locks_item_structure;
 select id::text into cutting from garments_erp.stage where abbr='CUT';
 if cutting is null then select id::text into cutting from garments_erp.stage where sort_order>(select sort_order from garments_erp.stage where locks_item_structure) order by sort_order limit 1;end if;
 r:=public.erp_move_production(jsonb_build_object('action','start','item_part_id','986001','to_stage_id',(select id::text from garments_erp.stage order by sort_order limit 1),'verified_by','900002'),null);
 pid:=r->>'production_id';j:=r->>'job_id';
 select structure_revision::text into rev from garments_erp.item where id=986001;
 perform pg_temp.ok((select not is_locked from garments_erp.item where id=986001),'start is not the lock event');
 perform pg_temp.denied(format('select public.erp_move_production(%L::jsonb,null)',jsonb_build_object('action','advance','production_id',pid,'from_job_id',j,'to_stage_id',cutting,'verified_by','900002','expected_transition_id','0')),'Enter Ready for Production');
 perform pg_temp.denied(format('select public.erp_move_production(%L::jsonb,null)',jsonb_build_object('action','advance','production_id',pid,'from_job_id',j,'to_stage_id',ready,'verified_by','900002','expected_transition_id','0','expected_structure_revision',rev)),'Explicit irreversible');
 update garments_erp.item_part_fabric set sub_part_name='Reviewed trim' where sub_part_list_id=986002 and variant_item_id in(select id from garments_erp.variant_item where item_part_id=986001);
 perform pg_temp.denied(format('select public.erp_move_production(%L::jsonb,null)',jsonb_build_object('action','advance','production_id',pid,'from_job_id',j,'to_stage_id',ready,'verified_by','900002','expected_transition_id','0','confirm_structure_lock',true,'expected_structure_revision',rev)),'Item structure changed');
 select structure_revision::text into rev from garments_erp.item where id=986001;
 r:=public.erp_move_production(jsonb_build_object('action','advance','production_id',pid,'from_job_id',j,'to_stage_id',ready,'verified_by','900002','expected_transition_id','0','confirm_structure_lock',true,'expected_structure_revision',rev),null);
 perform pg_temp.ok((select is_locked from garments_erp.item where id=986001),'first Ready entry locks entire Item');
 perform pg_temp.ok((select count(*)=4 and min(pieces_stock_in)=80 and max(pieces_stock_in)=100 from garments_erp.stage_pieces sp join garments_erp.variant_item_per_job vj on vj.id=sp.variant_item_per_job_id where vj.job_id=(r->>'job_id')::bigint),'all Variant sizes initialized with full Item plan');
 select jsonb_agg(to_jsonb(sp) order by sp.id) into old_qty from garments_erp.stage_pieces sp join garments_erp.variant_item_per_job vj on vj.id=sp.variant_item_per_job_id where vj.job_id=(r->>'job_id')::bigint;
 update garments_erp.item_cut_ratio set pieces=110 where item_size_list_id=986001;
 update garments_erp.item set base_price=1200 where id=986001;
 select coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]') into before_orders from garments_erp.dyeing_program_item p;
 select min(f.id) into req from garments_erp.item_part_fabric f join garments_erp.variant_item vi on vi.id=f.variant_item_id where vi.item_part_id=986001;
 perform garments_erp.save_fabric_requirement(req,(select variant_item_id from garments_erp.item_part_fabric where id=req),
  (select garments_erp.fabric_json('item_part_fabric',to_jsonb(f)) from garments_erp.item_part_fabric f where id=req),
  (select to_jsonb(f)-array['id','variant_item_id']||jsonb_build_object('consumption_per_piece_kg',0.25) from garments_erp.item_part_fabric f where id=req));
 perform pg_temp.ok((select consumption_per_piece_kg=0.25 from garments_erp.item_part_fabric where id=req),'full-row planner save permits estimate-only update');
 perform pg_temp.ok(before_orders is not distinct from (select coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]') from garments_erp.dyeing_program_item p),'estimate edit leaves existing dyeing rows unchanged');
 perform pg_temp.ok(old_qty is not distinct from (select jsonb_agg(to_jsonb(sp) order by sp.id) from garments_erp.stage_pieces sp join garments_erp.variant_item_per_job vj on vj.id=sp.variant_item_per_job_id where vj.job_id=(r->>'job_id')::bigint),'plan and estimate edits do not rewrite existing production quantities');
 select jsonb_agg(jsonb_build_object('variant_item_id',vi.id::text,'item_size_list_id',sz.id::text,'pieces_stock_out',case when vi.variant_id=986002 and sz.id=986002 then 0 when vi.variant_id=986002 then 95 else 98 end) order by vi.id,sz.id) into q from garments_erp.variant_item vi cross join garments_erp.item_size_list sz where vi.item_part_id=986001 and sz.item_id=986001;
 perform pg_temp.denied(format('select public.erp_move_production(%L::jsonb,null)',jsonb_build_object('action','advance','production_id',pid,'from_job_id',r->>'job_id','to_stage_id',cutting,'verified_by','900002','expected_transition_id',r->>'transition_id','pieces',q-3)),'Fill pieces');
 j:=r->>'job_id';
 r:=public.erp_move_production(jsonb_build_object('action','advance','production_id',pid,'from_job_id',j,'to_stage_id',cutting,'verified_by','900002','expected_transition_id',r->>'transition_id','pieces',q),null);
 perform pg_temp.ok((select min(sp.pieces_stock_in)=0 and max(sp.pieces_stock_in)=98 and count(*)=4 from garments_erp.stage_pieces sp join garments_erp.variant_item_per_job vj on vj.id=sp.variant_item_per_job_id where vj.job_id=(r->>'job_id')::bigint),'unequal and explicit zero quantities advance atomically');
 r:=public.erp_move_production(jsonb_build_object('action','rectify','production_id',pid,'from_job_id',r->>'job_id','to_job_id',j,'reason','Recheck','verified_by','900002','expected_transition_id',r->>'transition_id','pieces',q),null);
 perform pg_temp.ok((select is_locked from garments_erp.item where id=986001),'rectification preserves permanent lock');
 perform pg_temp.ok((select count(*)=3 from garments_erp.job_transition_log where production_id=pid::bigint),'immutable handover visits retained');
end $$;
-- Structural rejection applies across the other, unstarted Part as well.
select pg_temp.denied('update garments_erp.item set is_locked=false where id=986001','permanently locked');
select pg_temp.denied('update garments_erp.item set style_code=''Changed'' where id=986001','permanently locked');
select pg_temp.denied('update garments_erp.variant set variant_name=''Changed'' where id=986002','permanently locked');
select pg_temp.denied('insert into garments_erp.variant(item_id,variant_name) values(986001,''Late'')','permanently locked');
select pg_temp.denied('delete from garments_erp.variant where id=986002','permanently locked');
select pg_temp.denied('update garments_erp.item_part set part_list_id=986001 where id=986002','permanently locked');
select pg_temp.denied('delete from garments_erp.variant_item where item_part_id=986002','permanently locked');
select pg_temp.denied('delete from garments_erp.item_part_fabric where variant_item_id in(select id from garments_erp.variant_item where item_part_id=986001)','permanently locked');
select pg_temp.denied('insert into garments_erp.item_part_fabric(variant_item_id,fabric_type_id,consumption_per_piece_kg) select id,986001,0.5 from garments_erp.variant_item where item_part_id=986002 limit 1','permanently locked');
select pg_temp.denied('update garments_erp.item_part_fabric set sub_part_name=''Bypass'' where fabric_type_id=986001','permanently locked');
select pg_temp.denied('update garments_erp.fabric_type set name=''Bypass'' where id=986001','Referenced design');
select pg_temp.denied('update garments_erp.sub_part_list set part=''Bypass'' where id=986001','Referenced design');
select pg_temp.denied('update garments_erp.part_list set part=''Bypass'' where id=986002','Referenced design');
select pg_temp.denied('delete from garments_erp.item_cut_ratio where item_size_list_id=986001','permanently locked');
-- Protect indirect design edits while allowing the existing approval progression API.
do $$declare lab bigint;version bigint;colour bigint;review bigint;failed bigint;approved bigint;image bigint;begin
 select f.lab_dip_id into lab from garments_erp.item_part_fabric f where f.fabric_type_id=986001 limit 1;
 select id into version from garments_erp.lab_dip_version where lab_dip_id=lab;
 select cm.color_map_id into colour from garments_erp.lab_dip l join garments_erp.color_map_by_brand cm on cm.id=l.color_map_by_brand_id where l.id=lab;
 perform pg_temp.denied(format('update garments_erp.color_map set name=''Bypass'' where id=%s',colour),'Referenced design');
 perform pg_temp.denied(format('update garments_erp.lab_dip_version set shade_card_no=''Bypass'' where id=%s',version),'Referenced design');
 perform pg_temp.denied(format('update garments_erp.lab_dip set date=current_date+1 where id=%s',lab),'Referenced design');
 perform pg_temp.denied('update garments_erp.item set image_attachment=null where id=986001','permanently locked');
 select image_attachment into image from garments_erp.item where id=986001;
 perform pg_temp.denied(format('update garments_erp.attachments set storage_path=''changed'' where id=%s',image),'Referenced design');
 insert into garments_erp.lab_dip_version_status(status,sort_order) values('Failed',3),('Approved',6) on conflict(sort_order) do nothing;
 select id into failed from garments_erp.lab_dip_version_status where sort_order=3;
 select id into approved from garments_erp.lab_dip_version_status where sort_order=6;
 select id into review from garments_erp.lab_dip_version_item where lab_dip_version_id=version and latest;
 perform public.erp_add_lab_dip_review(version,failed,current_date,'Operational progression after structural lock',review);
 perform pg_temp.denied(format('insert into garments_erp.lab_dip_version(lab_dip_id,version) values(%s,2)',lab),'Referenced design');
 select id into review from garments_erp.lab_dip_version_item where lab_dip_version_id=version and latest;
 perform public.erp_add_lab_dip_review(version,approved,current_date,'Approved after structural lock',review);
 perform pg_temp.ok(exists(select 1 from garments_erp.lab_dip_version_item where lab_dip_version_id=version and latest and lab_dip_status_id=approved),'operational Lab Dip approval remains permitted');
end $$;
set local role authenticated;
select pg_temp.denied('update garments_erp.item set is_locked=false where id=986001','permission denied');
reset role;
select pg_temp.ok(not has_function_privilege('anon','public.erp_move_production(jsonb,uuid)','execute'),'anonymous movement denied');
select pg_temp.ok(not has_function_privilege('authenticated','garments_erp.sync_item_variant_membership(bigint)','execute'),'internal membership function private');
set constraints all immediate;
rollback;
