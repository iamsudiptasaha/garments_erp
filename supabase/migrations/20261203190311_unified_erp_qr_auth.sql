-- QR URLs identify Items only. Reuse normal ERP Auth, RBAC and employee verification.
-- Follow-up migration: retain migration history; release only through GitHub Actions.
begin;
set local lock_timeout='10s';

do $patch$
declare definition text; needle text:=$needle$select (p_key not in ('productionJobs','productionItems')
 or not exists(select 1 from garments_access.qr_session q where q.session_id::text=auth.jwt()->>'session_id')
 or garments_access.qr_session_valid()) and garments_access.session_ready() and$needle$;
begin
 definition:=pg_get_functiondef('garments_access.has_screen_permission(text,text)'::regprocedure);
 if position(needle in definition)=0 then raise exception 'Unified Auth insertion point changed: garments_access.has_screen_permission(text,text)';end if;
 execute replace(definition,needle,$replacement$select garments_access.session_ready() and$replacement$);
end $patch$;

do $patch$
declare definition text; needle text:=$needle$ perform 1 from auth.sessions where id::text=auth.jwt()->>'session_id' and user_id=auth.uid() for update;
 if exists(select 1 from garments_access.qr_session q where q.session_id::text=auth.jwt()->>'session_id') then
  if not garments_access.session_ready() or not garments_access.qr_session_valid() then
   raise exception 'QR authentication expired. Sign in again for today.' using errcode='42501';end if;
  if action='start' then raise exception 'QR sessions cannot start production' using errcode='42501';end if;
  select u.employee_id into verifier from garments_access.app_user u
   join garments_erp.employee_with_status e on e.id=u.employee_id and e.is_active
   where u.user_id=auth.uid() and u.is_active;
  if verifier is null then raise exception 'Active employee mapping required' using errcode='42501';end if;
  if p_payload ? 'verified_by' and p_payload->>'verified_by' is distinct from verifier::text then
   raise exception 'Handover employee must match the authenticated employee' using errcode='42501';end if;
  p_payload:=p_payload||jsonb_build_object('verified_by',verifier::text);
 end if;
$needle$;
begin
 definition:=pg_get_functiondef('garments_erp.move_production(jsonb,uuid)'::regprocedure);
 if position(needle in definition)=0 then raise exception 'Unified Auth insertion point changed: garments_erp.move_production(jsonb,uuid)';end if;
 execute replace(definition,needle,$replacement$$replacement$);
end $patch$;

do $patch$
declare definition text; needle text:=$needle$begin
 if exists(select 1 from garments_access.qr_session q where q.session_id::text=auth.jwt()->>'session_id') and not garments_access.qr_session_valid() then
  raise exception 'QR authentication expired. Sign in again for today.' using errcode='42501';end if;
$needle$;
begin
 definition:=pg_get_functiondef('garments_erp.production_workspace()'::regprocedure);
 if position(needle in definition)=0 then raise exception 'Unified Auth insertion point changed: garments_erp.production_workspace()';end if;
 execute replace(definition,needle,$replacement$begin
$replacement$);
end $patch$;

do $patch$
declare definition text; needle text:=$needle$return result || jsonb_build_object('_qr',garments_access.qr_session_status());$needle$;
begin
 definition:=pg_get_functiondef('garments_erp.production_workspace()'::regprocedure);
 if position(needle in definition)=0 then raise exception 'Unified Auth insertion point changed: garments_erp.production_workspace()';end if;
 execute replace(definition,needle,$replacement$return result;$replacement$);
end $patch$;

-- Preserve Item scope and existing independent view permissions.
create or replace function garments_erp.item_qr_workspace(p_item bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb:='{}'::jsonb; t text; predicate text; rows jsonb;
begin
 if not garments_access.session_ready() then
  raise exception 'Active ERP session required' using errcode='42501';end if;
 if not garments_access.has_screen_permission('productionJobs','view') and not garments_access.has_screen_permission('productionItems','view') then
  raise exception 'Item access required' using errcode='42501';end if;
 if not exists(select 1 from garments_erp.item where id=p_item) then raise exception 'Item unavailable' using errcode='P0002';end if;
 for t in select unnest(array['item','item_part','variant','variant_item','item_size_list','item_cut_ratio','production_checklist','item_part_fabric',
 'production','job','job_item_status_list','variant_item_per_job','stage_pieces','part_list','size_list','stage','stage_type','item_status_list','brand_list','product_type_list','gender','flags_list','job_worker','fabric_type','sub_part_list','item_part_fabric_status','lab_dip','color_map','color_map_by_brand']) loop
  predicate:=case
   when t='item' then 'x.id=$1'
   when t in ('item_part','variant','item_size_list','production_checklist') then 'x.item_id=$1'
   when t='variant_item' then 'x.item_part_id in(select id from garments_erp.item_part where item_id=$1)'
   when t='item_cut_ratio' then 'x.item_size_list_id in(select id from garments_erp.item_size_list where item_id=$1)'
   when t='item_part_fabric' then 'x.variant_item_id in(select vi.id from garments_erp.variant_item vi join garments_erp.item_part ip on ip.id=vi.item_part_id where ip.item_id=$1)'
   when t='production' then 'x.item_part_id in(select id from garments_erp.item_part where item_id=$1)'
   when t='job' then 'x.production_id in(select p.id from garments_erp.production p join garments_erp.item_part ip on ip.id=p.item_part_id where ip.item_id=$1)'
   when t in ('job_item_status_list','variant_item_per_job') then 'x.job_id in(select j.id from garments_erp.job j join garments_erp.production p on p.id=j.production_id join garments_erp.item_part ip on ip.id=p.item_part_id where ip.item_id=$1)'
   when t='stage_pieces' then 'x.variant_item_per_job_id in(select vj.id from garments_erp.variant_item_per_job vj join garments_erp.variant_item vi on vi.id=vj.variant_item_id join garments_erp.item_part ip on ip.id=vi.item_part_id where ip.item_id=$1)'
   else 'true' end;
  if t in ('production','job','job_item_status_list','variant_item_per_job','stage_pieces') and not garments_access.has_screen_permission('productionJobs','view') then predicate:='false';end if;
  execute format('select coalesce(jsonb_agg(garments_erp.fabric_json(%L,to_jsonb(x)) order by x.id),''[]''::jsonb) from garments_erp.%I x where %s',t,t,predicate) into rows using p_item;
  result:=result||jsonb_build_object(t,rows);
 end loop;
 result:=result||jsonb_build_object('production_records',case when garments_access.has_screen_permission('productionJobs','view') then
 (select coalesce(jsonb_agg(garments_erp.production_document(p.id)||jsonb_build_object('revision',md5(garments_erp.production_document(p.id)::text)) order by p.id),'[]'::jsonb)
 from garments_erp.production p join garments_erp.item_part ip on ip.id=p.item_part_id where ip.item_id=p_item) else '[]'::jsonb end,
 'employee',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id::text,'name',c.company_name,'employee_code',e.employee_code,'is_active',true) order by e.id),'[]'::jsonb)
 from garments_erp.employee_with_status e join garments_erp.contacts c on c.id=e.contacts_id where e.is_active and garments_access.has_screen_permission('productionJobs','view')),
 'contacts',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id::text,'company_name',c.company_name)),'[]'::jsonb) from garments_erp.contacts c where exists(select 1 from garments_erp.job_worker w where w.contacts_id=c.id)),
 'attachments',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id::text,'filename',a.filename,'mime_type',a.mime_type)),'[]'::jsonb) from garments_erp.attachments a join garments_erp.item i on i.image_attachment=a.id where i.id=p_item),
 '_live',true);
 return result;
end $$;

-- Remove all independent session state and callable registration endpoints.
drop function public.erp_bind_qr_session();
drop function garments_access.bind_qr_session();
drop function garments_access.qr_session_status();
drop function garments_access.qr_session_valid();
drop table garments_access.qr_session;
commit;
