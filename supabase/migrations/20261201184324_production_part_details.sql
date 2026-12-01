-- Task detail reads are scoped by Item Part; no direct browser table grants.
begin;
set local lock_timeout='10s';
alter table garments_erp.job_transition_log add column handover_stock_in jsonb
 check (handover_stock_in is null or jsonb_typeof(handover_stock_in)='array');
-- Capture source inputs in the same transaction as its immutable output/transition.
-- Legacy visits intentionally remain NULL; current mutable rows are not a backfill.
create function garments_erp.capture_handover_stock_in() returns trigger
language plpgsql set search_path='' as $$
begin
 select coalesce(jsonb_agg(jsonb_build_object('variant_item_id',vj.variant_item_id::text,
 'item_size_list_id',sp.item_size_list_id::text,'pieces_stock_in',sp.pieces_stock_in)
 order by vj.variant_item_id,sp.item_size_list_id),'[]'::jsonb) into new.handover_stock_in
 from garments_erp.variant_item_per_job vj join garments_erp.stage_pieces sp on sp.variant_item_per_job_id=vj.id
 where vj.job_id=new.from_job_id;
 return new;
end $$;
revoke all on function garments_erp.capture_handover_stock_in() from public,anon,authenticated;
create trigger capture_handover_stock_in before insert on garments_erp.job_transition_log
 for each row execute function garments_erp.capture_handover_stock_in();

create function garments_erp.production_part_details(p_part bigint) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare owning_item bigint;pid bigint;result jsonb;
begin
 if auth.uid() is null or not garments_access.has_screen_permission('productionJobs','view') then
  raise exception 'Production access required' using errcode='42501';end if;
 select item_id into owning_item from garments_erp.item_part where id=p_part;
 if not found then raise exception 'Item Part does not exist';end if;
 select id into pid from garments_erp.production where item_part_id=p_part;
 select jsonb_build_object(
 'employee',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id::text,'name',c.company_name,'employee_code',e.employee_code,'is_active',e.is_active) order by e.id),'[]'::jsonb)
 from garments_erp.employee_with_status e join garments_erp.contacts c on c.id=e.contacts_id
 where e.is_active or exists(select 1 from garments_erp.job_assignees a where a.production_id=pid and a.assigned_employees_id=e.id)),
 'item',(select jsonb_agg(garments_erp.fabric_json('item',to_jsonb(i))) from garments_erp.item i where i.id=owning_item),
 'production',(select coalesce(jsonb_agg(garments_erp.fabric_json('production',to_jsonb(p))),'[]'::jsonb) from garments_erp.production p where p.id=pid),
 'variant',(select coalesce(jsonb_agg(garments_erp.fabric_json('variant',to_jsonb(v))),'[]'::jsonb) from garments_erp.variant v where v.item_id=owning_item),
 'variant_item',(select coalesce(jsonb_agg(garments_erp.fabric_json('variant_item',to_jsonb(v))),'[]'::jsonb) from garments_erp.variant_item v where v.item_part_id=p_part),
 'item_size_list',(select coalesce(jsonb_agg(garments_erp.fabric_json('item_size_list',to_jsonb(sz))),'[]'::jsonb) from garments_erp.item_size_list sz where sz.item_id=owning_item),
 'item_cut_ratio',(select coalesce(jsonb_agg(garments_erp.fabric_json('item_cut_ratio',to_jsonb(cr))),'[]'::jsonb) from garments_erp.item_cut_ratio cr join garments_erp.item_size_list sz on sz.id=cr.item_size_list_id where sz.item_id=owning_item),
 'variant_item_per_job',(select coalesce(jsonb_agg(garments_erp.fabric_json('variant_item_per_job',to_jsonb(vj))),'[]'::jsonb) from garments_erp.variant_item_per_job vj join garments_erp.job j on j.id=vj.job_id where j.production_id=pid),
 'stage_pieces',(select coalesce(jsonb_agg(garments_erp.fabric_json('stage_pieces',to_jsonb(sp))),'[]'::jsonb) from garments_erp.stage_pieces sp join garments_erp.variant_item_per_job vj on vj.id=sp.variant_item_per_job_id join garments_erp.job j on j.id=vj.job_id where j.production_id=pid),
 'item_part',(select jsonb_agg(garments_erp.fabric_json('item_part',to_jsonb(p))) from garments_erp.item_part p where p.id=p_part),
 'production_records',case when pid is null then '[]'::jsonb else jsonb_build_array(garments_erp.production_document(pid)||jsonb_build_object('revision',md5(garments_erp.production_document(pid)::text))) end,
 'details',jsonb_build_object(
 'hierarchy',(select coalesce(jsonb_agg(jsonb_build_object('id',v.id::text,'name',v.variant_name,
 'parts',(select coalesce(jsonb_agg(jsonb_build_object('id',ip.id::text,'name',pl.part) order by pl.part,ip.id),'[]'::jsonb)
 from garments_erp.variant_item vi join garments_erp.item_part ip on ip.id=vi.item_part_id
 join garments_erp.part_list pl on pl.id=ip.part_list_id where vi.variant_id=v.id)) order by v.variant_name,v.id),'[]'::jsonb)
 from garments_erp.variant v where v.item_id=owning_item),
 'sizes',(select coalesce(jsonb_agg(jsonb_build_object('id',sz.id::text,'name',sl.size,'planned',cr.pieces) order by sl.sort_order,sz.id),'[]'::jsonb)
 from garments_erp.item_size_list sz join garments_erp.size_list sl on sl.id=sz.size_list_id
 left join garments_erp.item_cut_ratio cr on cr.item_size_list_id=sz.id where sz.item_id=owning_item),
 'fabrics',(select coalesce(jsonb_agg(jsonb_build_object('id',f.id::text,'name',coalesce(nullif(f.sub_part_name,''),sp.part,'Fabric Sub Part'),
 'fabric',ft.name,'consumption',f.consumption_per_piece_kg,'labDipId',f.lab_dip_id::text,
 'edition',ls.edition,'version',ls.version,'status',ls.lab_dip_status) order by f.id),'[]'::jsonb)
 from garments_erp.item_part_fabric f join garments_erp.variant_item vi on vi.id=f.variant_item_id
 join garments_erp.fabric_type ft on ft.id=f.fabric_type_id left join garments_erp.sub_part_list sp on sp.id=f.sub_part_list_id
 left join garments_erp.view_item_part_fabric_labdip_status ls on ls.item_part_fabric_id=f.id where vi.item_part_id=p_part),
 'visits',(select coalesce(jsonb_agg(jsonb_build_object('id',l.id::text,'jobId',j.id::text,'code',j.job_code,
 'stageId',j.stage_id::text,'stage',s.name,'sequence',s.sort_order,'tracked',s.track_pieces and not s.pp_stage,
 'incoming',l.handover_stock_in,'outgoing',l.handover_pieces,'current',false) order by l.id),'[]'::jsonb)
 from garments_erp.job_transition_log l join garments_erp.job j on j.id=l.from_job_id
 join garments_erp.stage s on s.id=j.stage_id where l.production_id=pid)
 || (select coalesce(jsonb_agg(jsonb_build_object('id','current','jobId',j.id::text,'code',j.job_code,
 'stageId',j.stage_id::text,'stage',s.name,'sequence',s.sort_order,'tracked',s.track_pieces and not s.pp_stage,
 'incoming',(select coalesce(jsonb_agg(jsonb_build_object('item_size_list_id',sp.item_size_list_id::text,
 'variant_item_id',vj.variant_item_id::text,'pieces_stock_in',sp.pieces_stock_in)),'[]'::jsonb)
 from garments_erp.variant_item_per_job vj join garments_erp.stage_pieces sp on sp.variant_item_per_job_id=vj.id where vj.job_id=j.id),
 'outgoing',null,'current',true)),'[]'::jsonb) from garments_erp.job j join garments_erp.stage s on s.id=j.stage_id where j.production_id=pid and j.latest)
 )) into result;
 return result;
end $$;
create function public.erp_production_part_details(p_part bigint) returns jsonb
language sql stable security invoker set search_path='' as $$select garments_erp.production_part_details(p_part)$$;
revoke all on function garments_erp.production_part_details(bigint),public.erp_production_part_details(bigint) from public,anon;
grant execute on function garments_erp.production_part_details(bigint),public.erp_production_part_details(bigint) to authenticated;
commit;
