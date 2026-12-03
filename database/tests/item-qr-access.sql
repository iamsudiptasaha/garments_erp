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
create temporary table qr_test_state(payload jsonb);
grant all on qr_test_state to authenticated;
-- A valid ERP session from a previous IST day also opens QR without registration.
update auth.sessions set created_at=now()-interval '2 days',refreshed_at=now()
 where id='10000000-0000-4000-8000-000000000001';
select pg_temp.check_ok(to_regclass('garments_access.qr_session') is null,'no independent QR session state');
select pg_temp.check_ok(to_regprocedure('public.erp_bind_qr_session()') is null,'no session binding endpoint');
set local role authenticated;
select pg_temp.check_ok(public.erp_production_workspace() ? 'item','normal ERP accepts restored session');
insert into qr_test_state select public.erp_move_production('{"action":"start","item_part_id":"986001","to_stage_id":"986001","verified_by":"900002"}',null);
do $$
declare r jsonb; p jsonb; snapshot jsonb;
begin
 snapshot:=public.erp_item_qr_workspace(986001);
 perform pg_temp.check_ok(jsonb_array_length(snapshot->'item')=1 and snapshot->'item'->0->>'id'='986001','Item-scoped response');
 perform pg_temp.check_ok(jsonb_array_length(snapshot->'item_part')=2,'unstarted Parts remain visible');
 begin perform public.erp_item_qr_workspace(-1);raise exception 'TEST: invalid Item accepted';exception when no_data_found then null;end;
 select payload into r from qr_test_state;
 p:=jsonb_build_object('action','advance','production_id',r->>'production_id','from_job_id',r->>'job_id','to_stage_id','986002','expected_transition_id',r->>'transition_id','verified_by','900001','pieces','[]'::jsonb);
 begin perform public.erp_move_production(p||'{"verified_by":"-1"}',null);raise exception 'TEST: invalid verifier accepted';exception when raise_exception then if sqlerrm <> 'Select an active employee' then raise;end if;end;
 begin perform public.erp_move_production(p||'{"verified_by":"900001","actor_user_id":"00000000-0000-4000-8000-000000000002"}',null);raise exception 'TEST: actor spoof accepted';exception when raise_exception then if sqlerrm <> 'Invalid production command' then raise;end if;end;
 perform public.erp_move_production('{"action":"start","item_part_id":"986002","to_stage_id":"986001","verified_by":"900001"}',null);
 r:=public.erp_move_production(p,null);
 begin perform public.erp_move_production(p,null);raise exception 'TEST: duplicate accepted';exception when serialization_failure then null;end;
 p:=jsonb_build_object('action','rectify','production_id',r->>'production_id','from_job_id',r->>'job_id','to_job_id',(select payload->>'job_id' from qr_test_state),'expected_transition_id',r->>'transition_id','reason','QR correction','verified_by','900001','pieces','[]'::jsonb);
 perform public.erp_move_production(p,null);
 update qr_test_state set payload=p;
end $$;
reset role;
select pg_temp.check_ok((select bool_and(verified_by=900001 and actor_user_id='00000000-0000-4000-8000-000000000001') from garments_erp.job_transition_log where production_id=(select (payload->>'production_id')::bigint from qr_test_state) and action<>'start'),'authoritative employee and actor retained');
set local role authenticated;
select pg_temp.check_ok(public.erp_item_qr_workspace(986001) ? 'item','QR entry does not change ERP session lifetime');
select pg_temp.check_ok(public.erp_production_workspace() ? 'item','QR entry does not change regular ERP access');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000002"}',true);
set local role authenticated;
do $$ begin
 begin perform public.erp_item_qr_workspace(986001);raise exception 'TEST: permission bypass';exception when insufficient_privilege then null;end;
end $$;
reset role;
-- An active ERP employee may authenticate without a QR role. Existing permissions
-- still determine whether the Item and production workflows are available.
insert into garments_access.app_role_resource_permission(app_role_id,app_resource_id,can_view)
 select role.id,r.id,true from garments_access.app_role role,garments_access.app_resource r
 where role.key='ci_viewer' and r.key='productionItems';
set local role authenticated;
do $$ declare snapshot jsonb;begin
 snapshot:=public.erp_item_qr_workspace(986001);
 perform pg_temp.check_ok(jsonb_array_length(snapshot->'item')=1,'ordinary Item viewer permission suffices');
 perform pg_temp.check_ok(jsonb_array_length(snapshot->'production_records')=0,'Item permission does not expose production');
 perform pg_temp.check_ok(jsonb_array_length(snapshot->'employee')=0,'Item permission does not expose verifier list');
 begin perform public.erp_move_production('{"action":"start","item_part_id":"986002","to_stage_id":"986001","verified_by":"900002"}',null);raise exception 'TEST: QR write permission bypass';exception when insufficient_privilege then null;end;
end $$;
reset role;
update garments_erp.employee_status set is_active=false where employee_id=900002;
set local role authenticated;
do $$ begin
 begin perform public.erp_item_qr_workspace(986001);raise exception 'TEST: inactive employee accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
update garments_erp.employee_status set is_active=true where employee_id=900002;
update garments_access.app_user set is_active=false where user_id='00000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ begin
 begin perform public.erp_item_qr_workspace(986001);raise exception 'TEST: disabled account accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
-- Session logout/revocation is enforced by the existing session_ready check.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000001"}',true);
delete from auth.sessions where id='10000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin
 begin perform public.erp_item_qr_workspace(986001);raise exception 'TEST: logged-out QR read accepted';exception when insufficient_privilege then null;end;
 begin perform public.erp_move_production((select payload from qr_test_state),null);raise exception 'TEST: logged-out production accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
