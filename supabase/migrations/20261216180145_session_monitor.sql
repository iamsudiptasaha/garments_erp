begin;
-- Native Auth remains authoritative. History deliberately survives native session deletion.
create table garments_access.session_history (
 session_id uuid primary key,
 -- Logical native Auth UUID, derived only by guarded server functions. An Auth-user
 -- FK here would invert native logout/account-disable locks from the DELETE trigger.
 user_id uuid not null,
 logged_in_at timestamptz not null,
 last_active_at timestamptz,
 device_type text not null default 'browser' check(device_type in ('browser','computer','mobile','tablet')),
 operating_system text not null default 'Unknown',
 browser text not null default 'Unknown browser',
 ended_at timestamptz,
 end_reason text check(end_reason in ('revoked','expired','ended','access_disabled')),
 last_ip inet,
 revoked_by uuid references auth.users(id) on delete set null
);
create index session_history_user on garments_access.session_history(user_id);
alter table garments_access.session_history enable row level security;
revoke all on garments_access.session_history from public,anon,authenticated;

insert into garments_access.app_resource(key,name,resource_type,parent_resource_id,route,sort_order,is_active,admin_only)
values('adminSessions','Session Monitor','screen',
 (select parent_resource_id from garments_access.app_resource where key='adminAccess'),
 '/access.html#adminSessions',61,true,true)
on conflict(key) do nothing;

create function garments_access.observe_session(p_type text,p_os text,p_browser text)
returns void language plpgsql security definer set search_path='' as $$
declare s auth.sessions;
begin
 if not garments_access.session_ready() then raise exception 'Active ERP session required' using errcode='42501';end if;
 select * into s from auth.sessions where id=(auth.jwt()->>'session_id')::uuid and user_id=auth.uid() for share;
 if not found then raise exception 'Session ended' using errcode='42501';end if;
 insert into garments_access.session_history(session_id,user_id,logged_in_at,last_active_at,device_type,operating_system,browser,last_ip)
 values(s.id,s.user_id,s.created_at,now(),case when p_type in ('computer','mobile','tablet') then p_type else 'browser' end,
 coalesce(nullif(left(p_os,60),''),'Unknown'),coalesce(nullif(left(p_browser,60),''),'Unknown browser'),s.ip)
 on conflict(session_id) do update set last_active_at=excluded.last_active_at,last_ip=coalesce(excluded.last_ip,session_history.last_ip)
 where session_history.ended_at is null and (session_history.last_active_at is null or session_history.last_active_at<now()-interval '5 minutes');
end $$;

create function garments_access.capture_session_end()
returns trigger language plpgsql security definer set search_path='' as $$
declare reason text;
begin
 if not exists(select 1 from auth.users where id=old.user_id) then return old;end if;
 reason:=case when old.not_after<=now() then 'expired'
 when exists(select 1 from garments_access.app_user where user_id=old.user_id and not is_active) then 'access_disabled'
 else 'ended' end;
 insert into garments_access.session_history(session_id,user_id,logged_in_at,ended_at,end_reason,revoked_by,last_ip)
 values(old.id,old.user_id,old.created_at,now(),reason,case when reason='access_disabled' then auth.uid() end,old.ip)
 on conflict(session_id) do update set ended_at=coalesce(session_history.ended_at,excluded.ended_at),
 end_reason=coalesce(session_history.end_reason,excluded.end_reason),revoked_by=coalesce(session_history.revoked_by,excluded.revoked_by),last_ip=coalesce(excluded.last_ip,session_history.last_ip);
 return old;
end $$;
create trigger erp_session_end before delete on auth.sessions for each row execute function garments_access.capture_session_end();

create function garments_access.session_monitor()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not garments_access.has_screen_permission('adminSessions','view') then raise exception 'Session monitoring permission required' using errcode='42501';end if;
 return jsonb_build_object('now',now(),'can_revoke',garments_access.has_screen_permission('adminSessions','edit'),
 'employees',(select coalesce(jsonb_agg(jsonb_build_object('id',u.user_id,'name',c.company_name,'code',e.employee_code,'role',
 (select string_agg(r.name,', ' order by r.name) from garments_access.app_user_role ur join garments_access.app_role r on r.id=ur.role_id where ur.user_id=u.user_id and r.is_active))),'[]')
 from garments_access.app_user u join garments_erp.employee_with_status e on e.id=u.employee_id left join garments_erp.contacts c on c.id=e.contacts_id),
 'sessions',(select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'employee',x.user_id,'login',x.created_at,'active',h.last_active_at,
 'type',coalesce(h.device_type,'browser'),'os',coalesce(h.operating_system,'Unknown'),'browser',coalesce(h.browser,'Unknown browser'),
 'ip',coalesce(host(s.ip),host(h.last_ip),'Not available'),'current',x.id::text=auth.jwt()->>'session_id',
 'status',case when h.end_reason in ('revoked','access_disabled') then 'revoked' when h.end_reason='expired' or s.not_after<=now() then 'expired' when s.id is null then 'ended' when not u.is_active or u.must_change_password or not e.is_active or s.aal is distinct from 'aal2' or not exists(select 1 from auth.mfa_factors f where f.user_id=u.user_id and f.factor_type='totp' and f.status='verified') then 'restricted' else 'valid' end,
 'revocable',s.id is not null,
 'ended_at',h.ended_at,'reason',h.end_reason,'revoked_by',h.revoked_by)),'[]')
 from (select id,user_id,created_at from auth.sessions union all select session_id,user_id,logged_in_at from garments_access.session_history h where not exists(select 1 from auth.sessions s where s.id=h.session_id)) x
 join garments_access.app_user u on u.user_id=x.user_id
 join garments_erp.employee_with_status e on e.id=u.employee_id
 left join auth.sessions s on s.id=x.id left join garments_access.session_history h on h.session_id=x.id));
end $$;

create function garments_access.revoke_sessions(p_user_id uuid,p_session_id uuid default null)
returns integer language plpgsql security definer set search_path='' as $$
declare s auth.sessions; n integer:=0;
begin
 perform pg_advisory_xact_lock(71426,1);
 if not garments_access.has_screen_permission('adminSessions','edit') then raise exception 'Session revocation permission required' using errcode='42501';end if;
 if not exists(select 1 from garments_access.app_user where user_id=p_user_id) then raise exception 'Employee account not found';end if;
 perform 1 from auth.users where id=p_user_id for update;
 for s in select * from auth.sessions where user_id=p_user_id and (p_session_id is null or id=p_session_id) order by id for update loop
  insert into garments_access.session_history(session_id,user_id,logged_in_at,ended_at,end_reason,revoked_by,last_ip)
  values(s.id,s.user_id,s.created_at,now(),'revoked',auth.uid(),s.ip)
  on conflict(session_id) do update set ended_at=now(),end_reason='revoked',revoked_by=auth.uid(),last_ip=coalesce(excluded.last_ip,session_history.last_ip);
  delete from auth.sessions where id=s.id and user_id=p_user_id;
  n:=n+1;
  insert into garments_access.app_activity_log(actor_user_id,action,target_type,target_id,details)
  values(auth.uid(),'Revoked session','session',s.id::text,jsonb_build_object('user_id',p_user_id,'account_wide',p_session_id is null));
 end loop;
 if p_session_id is not null and n=0 then raise exception 'Session already ended. Refresh Session Monitor.' using errcode='40001';end if;
 return n;
end $$;

create function public.erp_observe_session(p_type text,p_os text,p_browser text) returns void language sql security invoker set search_path='' as $$select garments_access.observe_session(p_type,p_os,p_browser)$$;
create function public.erp_session_monitor() returns jsonb language sql security invoker set search_path='' as $$select garments_access.session_monitor()$$;
create function public.erp_revoke_sessions(p_user_id uuid,p_session_id uuid default null) returns integer language sql security invoker set search_path='' as $$select garments_access.revoke_sessions(p_user_id,p_session_id)$$;
revoke all on function garments_access.observe_session(text,text,text),garments_access.capture_session_end(),garments_access.session_monitor(),garments_access.revoke_sessions(uuid,uuid),public.erp_observe_session(text,text,text),public.erp_session_monitor(),public.erp_revoke_sessions(uuid,uuid) from public,anon,authenticated;
grant execute on function garments_access.observe_session(text,text,text),garments_access.session_monitor(),garments_access.revoke_sessions(uuid,uuid),public.erp_observe_session(text,text,text),public.erp_session_monitor(),public.erp_revoke_sessions(uuid,uuid) to authenticated;
commit;
