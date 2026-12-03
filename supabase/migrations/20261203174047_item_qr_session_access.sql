-- Session mode is server-owned and lasts until Supabase deletes the session.
-- Release only through GitHub Actions. No Item identity or QR registry is added.
begin;
set local lock_timeout='10s';
create table garments_access.qr_session (
 session_id uuid primary key references auth.sessions(id) on delete cascade,
 bound_at timestamptz not null default clock_timestamp()
);
alter table garments_access.qr_session enable row level security;
revoke all on garments_access.qr_session from public,anon,authenticated;

create function garments_access.qr_session_valid() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.sessions s
 where s.id::text=auth.jwt()->>'session_id' and s.user_id=auth.uid()
 and (s.not_after is null or s.not_after>clock_timestamp())
 and (s.created_at at time zone 'Asia/Kolkata')::date=(clock_timestamp() at time zone 'Asia/Kolkata')::date)
$$;
create function garments_access.qr_session_status() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('bound',exists(select 1 from garments_access.qr_session q where q.session_id::text=auth.jwt()->>'session_id'),
 'ready',garments_access.session_ready() and garments_access.qr_session_valid(),
 'employeeId',u.employee_id::text,'employeeLabel',coalesce(nullif(btrim(c.company_name),''),'Employee')||' ('||e.employee_code||')',
 'expiresAt',((clock_timestamp() at time zone 'Asia/Kolkata')::date+1)::timestamp at time zone 'Asia/Kolkata')
 from garments_access.app_user u join garments_erp.employee_with_status e on e.id=u.employee_id and e.is_active
 join garments_erp.contacts c on c.id=e.contacts_id where u.user_id=auth.uid() and u.is_active
$$;
create function garments_access.bind_qr_session() returns jsonb
language plpgsql security definer set search_path='' as $$
declare sid uuid;
begin
 if not garments_access.session_ready() then raise exception 'Active employee and MFA session required' using errcode='42501';end if;
 select id into sid from auth.sessions where id::text=auth.jwt()->>'session_id' and user_id=auth.uid() for update;
 if sid is null then raise exception 'Session no longer exists' using errcode='42501';end if;
 -- Return an expired status instead of raising, so stale sessions remain bound.
 insert into garments_access.qr_session(session_id) values(sid) on conflict do nothing;
 return garments_access.qr_session_status();
end $$;
create function public.erp_bind_qr_session() returns jsonb language sql security invoker set search_path='' as $$select garments_access.bind_qr_session()$$;
revoke all on function garments_access.qr_session_valid(),garments_access.qr_session_status(),garments_access.bind_qr_session(),public.erp_bind_qr_session() from public,anon,authenticated;
grant execute on function garments_access.bind_qr_session(),public.erp_bind_qr_session() to authenticated;

-- Extend the existing permission check rather than introducing a parallel RBAC path.
-- Fail migration if its reviewed insertion point ever changes.
do $patch$
declare definition text;needle text:='select garments_access.session_ready() and';
begin
 definition:=pg_get_functiondef('garments_access.has_screen_permission(text,text)'::regprocedure);
 if position(needle in definition)=0 then raise exception 'Permission guard insertion point changed';end if;
 execute replace(definition,needle,$replacement$select (p_key not in ('productionJobs','productionItems')
 or not exists(select 1 from garments_access.qr_session q where q.session_id::text=auth.jwt()->>'session_id')
 or garments_access.qr_session_valid()) and garments_access.session_ready() and$replacement$);
end $patch$;

-- The authoritative command is preserved verbatim except for this entry guard.
-- Serializing with registration prevents a concurrent call escaping mode binding.
do $patch$
declare definition text;needle text:='begin
 select ip.item_id into owning_item';
begin
 definition:=pg_get_functiondef('garments_erp.move_production(jsonb,uuid)'::regprocedure);
 if position(needle in definition)=0 then raise exception 'Production guard insertion point changed';end if;
 execute replace(definition,needle,$replacement$begin
 perform 1 from auth.sessions where id::text=auth.jwt()->>'session_id' and user_id=auth.uid() for update;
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
 select ip.item_id into owning_item$replacement$);
end $patch$;

-- Ordinary navigation in a bound session also receives read-only employee attribution.
do $patch$
declare definition text;needle text:='return result;';
begin
 definition:=pg_get_functiondef('garments_erp.production_workspace()'::regprocedure);
 if position(needle in definition)=0 then raise exception 'Workspace insertion point changed';end if;
 execute replace(replace(definition,'begin', $guard$begin
 if exists(select 1 from garments_access.qr_session q where q.session_id::text=auth.jwt()->>'session_id') and not garments_access.qr_session_valid() then
  raise exception 'QR authentication expired. Sign in again for today.' using errcode='42501';end if;
$guard$),needle,'return result || jsonb_build_object(''_qr'',garments_access.qr_session_status());');
end $patch$;

-- Read only the selected Item and its production graph. Lookup masters remain shared.
create function garments_erp.item_qr_workspace(p_item bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb:='{}'::jsonb; t text; predicate text; rows jsonb; bound boolean;
begin
 bound:=exists(select 1 from garments_access.qr_session q where q.session_id::text=auth.jwt()->>'session_id');
 if not bound or not garments_access.qr_session_valid() or not garments_access.session_ready() then
  raise exception 'QR authentication expired. Sign in again for today.' using errcode='42501';end if;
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
 'employee',(select jsonb_agg(jsonb_build_object('id',e.id::text,'name',c.company_name,'employee_code',e.employee_code,'is_active',true))
 from garments_access.app_user u join garments_erp.employee_with_status e on e.id=u.employee_id and e.is_active join garments_erp.contacts c on c.id=e.contacts_id where u.user_id=auth.uid() and u.is_active),
 'contacts',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id::text,'company_name',c.company_name)),'[]'::jsonb) from garments_erp.contacts c where exists(select 1 from garments_erp.job_worker w where w.contacts_id=c.id)),
 'attachments',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id::text,'filename',a.filename,'mime_type',a.mime_type)),'[]'::jsonb) from garments_erp.attachments a join garments_erp.item i on i.image_attachment=a.id where i.id=p_item),
 '_qr',garments_access.qr_session_status(),'_live',true);
 return result;
end $$;
create function public.erp_item_qr_workspace(p_item bigint) returns jsonb language sql security invoker set search_path='' as $$select garments_erp.item_qr_workspace(p_item)$$;
revoke all on function garments_erp.item_qr_workspace(bigint),public.erp_item_qr_workspace(bigint) from public,anon;
grant execute on function garments_erp.item_qr_workspace(bigint),public.erp_item_qr_workspace(bigint) to authenticated;
commit;
