-- Disposable seeded database only. Simulated dates and fixtures roll back.
\set ON_ERROR_STOP on
begin;
create function pg_temp.check_ok(value boolean,message text) returns void language plpgsql as $$
begin if value is distinct from true then raise exception 'TEST: %',message;end if;end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000001"}',true);
insert into garments_erp.stage_type(id,name) values(986001,'QR test');
insert into garments_erp.stage(id,name,abbr,sort_order,stage_type_id,track_pieces) values
(986001,'QR first','QRF',-2147483600,986001,false),(986002,'QR next','QRN',-2147483590,986001,false);
insert into garments_erp.item(id,style_code) values(986001,'QR Item'),(986002,'Unrelated Item');
insert into garments_erp.part_list(id,part) values(986001,'QR body'),(986002,'QR sleeve');
insert into garments_erp.item_part(id,item_id,part_list_id) values(986001,986001,986001),(986002,986001,986002);
update garments_erp.contacts set company_name=null where id=900001;
create temporary table qr_test_state(payload jsonb);
grant all on qr_test_state to authenticated;
set local role authenticated;
insert into qr_test_state select public.erp_move_production('{"action":"start","item_part_id":"986001","to_stage_id":"986001","verified_by":"900002"}',null);
select pg_temp.check_ok((public.erp_bind_qr_session()->>'ready')::boolean,'same-day ERP authentication satisfies QR');
select pg_temp.check_ok((public.erp_bind_qr_session()->>'employeeId')='900001','employee resolves from account');
select pg_temp.check_ok((public.erp_bind_qr_session()->>'employeeLabel')='Employee (SCE/90001)','nullable Contact name still identifies the mapped employee by code');
select pg_temp.check_ok(((public.erp_bind_qr_session()->>'expiresAt')::timestamptz at time zone 'Asia/Kolkata')::time='00:00:00'::time,'expiry is midnight IST, not 24 hours from login');
select pg_temp.check_ok(not has_table_privilege('authenticated','garments_access.qr_session','delete'),'cannot remove mode binding');
select pg_temp.check_ok(not has_function_privilege('anon','public.erp_bind_qr_session()','execute'),'anonymous registration denied');
do $$
declare r jsonb; p jsonb; snapshot jsonb;
begin
 snapshot:=public.erp_item_qr_workspace(986001);
 perform pg_temp.check_ok(jsonb_array_length(snapshot->'item')=1 and snapshot->'item'->0->>'id'='986001','Item-scoped response');
 perform pg_temp.check_ok(jsonb_array_length(snapshot->'item_part')=2,'unstarted Parts remain visible');
 begin perform public.erp_item_qr_workspace(-1);raise exception 'TEST: invalid Item accepted';exception when no_data_found then null;end;
 select payload into r from qr_test_state;
 p:=jsonb_build_object('action','advance','production_id',r->>'production_id','from_job_id',r->>'job_id','to_stage_id','986002','expected_transition_id',r->>'transition_id','pieces','[]'::jsonb);
 begin perform public.erp_move_production(p||'{"verified_by":"900002"}',null);raise exception 'TEST: employee tampering accepted';exception when insufficient_privilege then null;end;
 begin perform public.erp_move_production('{"action":"start","item_part_id":"986002","to_stage_id":"986001","verified_by":"900001"}',null);raise exception 'TEST: QR start accepted';exception when insufficient_privilege then null;end;
 r:=public.erp_move_production(p,null);
 begin perform public.erp_move_production(p,null);raise exception 'TEST: duplicate accepted';exception when serialization_failure then null;end;
 p:=jsonb_build_object('action','rectify','production_id',r->>'production_id','from_job_id',r->>'job_id','to_job_id',(select payload->>'job_id' from qr_test_state),'expected_transition_id',r->>'transition_id','reason','QR correction','pieces','[]'::jsonb);
 perform public.erp_move_production(p,null);
 update qr_test_state set payload=p;
end $$;
reset role;
select pg_temp.check_ok((select bool_and(verified_by=900001 and actor_user_id='00000000-0000-4000-8000-000000000001') from garments_erp.job_transition_log where production_id=(select (payload->>'production_id')::bigint from qr_test_state) and action<>'start'),'authoritative employee and actor retained');
update auth.sessions set created_at=((clock_timestamp() at time zone 'Asia/Kolkata')::date-1)::timestamp at time zone 'Asia/Kolkata',refreshed_at=clock_timestamp() where id='10000000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.check_ok(not (public.erp_bind_qr_session()->>'ready')::boolean,'midnight expires original sign-in despite token refresh');
do $$ begin
 begin perform public.erp_item_qr_workspace(986001);raise exception 'TEST: stale QR read accepted';exception when insufficient_privilege then null;end;
 begin perform public.erp_move_production((select payload from qr_test_state),null);raise exception 'TEST: stale direct shared RPC accepted';exception when insufficient_privilege then null;end;
 begin perform public.erp_production_workspace();raise exception 'TEST: removing URL context bypassed expiry';exception when insufficient_privilege then null;end;
end $$;
reset role;
select pg_temp.check_ok(exists(select 1 from garments_access.qr_session where session_id='10000000-0000-4000-8000-000000000001'),'failed expiry does not remove binding');
insert into auth.sessions(id,user_id,aal,created_at,updated_at) values('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','aal2',now()-interval '2 days',now());
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000003"}',true);
set local role authenticated;
select pg_temp.check_ok(public.erp_production_workspace() ? 'item','old unbound ERP session unaffected');
select public.erp_move_production('{"action":"start","item_part_id":"986002","to_stage_id":"986001","verified_by":"900002"}',null);
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000002"}',true);
set local role authenticated;
select public.erp_bind_qr_session();
do $$ begin
 begin perform public.erp_item_qr_workspace(986001);raise exception 'TEST: permission bypass';exception when insufficient_privilege then null;end;
end $$;
reset role;
update garments_erp.employee_status set is_active=false where employee_id=900002;
set local role authenticated;
do $$ begin
 begin perform public.erp_bind_qr_session();raise exception 'TEST: inactive employee accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
update garments_erp.employee_status set is_active=true where employee_id=900002;
update garments_access.app_user set is_active=false where user_id='00000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ begin
 begin perform public.erp_bind_qr_session();raise exception 'TEST: disabled account accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
