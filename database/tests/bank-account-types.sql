-- Synthetic fixtures only; this contract rolls back all changes.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000001"}',true);
do $$
declare created jsonb; renamed jsonb; snapshot jsonb;
begin
  created := public.erp_save_bank_account_type(null,'  CI account type  ',null,false);
  if created->>'name' <> 'CI account type' or jsonb_typeof(created->'id') <> 'string'
    or created->>'updated_at' is null then raise exception 'Invalid create receipt'; end if;
  perform set_config('test.bank_type',created::text,true);
  if not exists(select from jsonb_array_elements(public.erp_bank_account_types())
    where value->>'id'=created->>'id') then raise exception 'Created type not persisted'; end if;
  begin
    perform public.erp_save_bank_account_type(null,' ci ACCOUNT type ',null,false);
    raise exception 'Normalized duplicate accepted';
  exception when unique_violation then null; end;
  begin
    perform public.erp_save_bank_account_type(null,'   ',null,false);
    raise exception 'Blank name accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.erp_save_bank_account_type(null,null,null,false);
    raise exception 'Null name accepted';
  exception when invalid_parameter_value then null; end;
  renamed := public.erp_save_bank_account_type((created->>'id')::bigint,'Renamed CI account type',(created->>'updated_at')::timestamptz,false);
  if renamed->>'id' <> created->>'id' then raise exception 'Rename changed ID'; end if;
  begin
    perform public.erp_save_bank_account_type((created->>'id')::bigint,'Lost edit',(created->>'updated_at')::timestamptz,false);
    raise exception 'Stale edit accepted';
  exception when serialization_failure then null; end;
  begin
    perform public.erp_save_bank_account_type((created->>'id')::bigint,null,(created->>'updated_at')::timestamptz,true);
    raise exception 'Stale delete accepted';
  exception when serialization_failure then null; end;
  snapshot := public.erp_save_contact_workspace(jsonb_build_object(
    'header',jsonb_build_object('company_name','CI account type owner'),
    'sections',jsonb_build_object('contact_bank_account',jsonb_build_array(jsonb_build_object(
      'account_number','0000123','bank_account_type_id',renamed->>'id')))));
  if not exists(select from jsonb_array_elements(snapshot->'contact_bank_account')
    where value->>'bank_account_type_id'=renamed->>'id' and value->>'account_number'='0000123')
    then raise exception 'Contacts FK was not preserved'; end if;
  begin
    perform public.erp_save_bank_account_type((renamed->>'id')::bigint,null,(renamed->>'updated_at')::timestamptz,true);
    raise exception 'Referenced type deleted';
  exception when foreign_key_violation then null; end;
  renamed := public.erp_save_bank_account_type((renamed->>'id')::bigint,'Linked rename',(renamed->>'updated_at')::timestamptz,false);
  perform set_config('test.bank_type',renamed::text,true);
  created := public.erp_save_bank_account_type(null,'CI unused account type',null,false);
  perform public.erp_save_bank_account_type((created->>'id')::bigint,null,(created->>'updated_at')::timestamptz,true);
  if exists(select from jsonb_array_elements(public.erp_bank_account_types()) where value->>'id'=created->>'id')
    then raise exception 'Unused type not deleted'; end if;
  begin
    update garments_erp.bank_account_type set name=name where false;
    raise exception 'Direct table write allowed';
  exception when insufficient_privilege then null; end;
end;
$$;
-- Database constraints must also hold outside the RPC boundary.
reset role;
do $$ begin
  begin
    insert into garments_erp.bank_account_type(name) values(' ');
    raise exception 'Database accepted blank name';
  exception when check_violation then null; end;
  begin
    insert into garments_erp.bank_account_type(name) values(' linked RENAME ');
    raise exception 'Database accepted normalized duplicate';
  exception when unique_violation then null; end;
end $$;
-- An unassigned viewer is denied, including AAL2. No production grants are changed.
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000002"}',true);
do $$ begin
  begin perform public.erp_bank_account_types(); raise exception 'Unassigned read allowed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
insert into garments_access.app_role_resource_permission(app_role_id,app_resource_id,can_view)
select role.id,resource.id,true from garments_access.app_role role,garments_access.app_resource resource
where role.key='ci_viewer' and resource.key='bankAccountTypes';
set local role authenticated;
do $$
declare row jsonb := current_setting('test.bank_type')::jsonb;
begin
  perform public.erp_bank_account_types();
  begin perform public.erp_save_bank_account_type(null,'Viewer create',null,false); raise exception 'Viewer create allowed';
  exception when insufficient_privilege then null; end;
  begin perform public.erp_save_bank_account_type((row->>'id')::bigint,'Viewer edit',(row->>'updated_at')::timestamptz,false); raise exception 'Viewer edit allowed';
  exception when insufficient_privilege then null; end;
  begin perform public.erp_save_bank_account_type((row->>'id')::bigint,null,(row->>'updated_at')::timestamptz,true); raise exception 'Viewer delete allowed';
  exception when insufficient_privilege then null; end;
end $$;
-- Grant Create alone: it must not imply Edit or Delete.
reset role;
update garments_access.app_role_resource_permission p set can_create=true
from garments_access.app_role r,garments_access.app_resource s
where p.app_role_id=r.id and r.key='ci_viewer' and p.app_resource_id=s.id and s.key='bankAccountTypes';
set local role authenticated;
do $$
declare row jsonb;
begin
  row := public.erp_save_bank_account_type(null,'Create only type',null,false);
  begin perform public.erp_save_bank_account_type((row->>'id')::bigint,'Not allowed',(row->>'updated_at')::timestamptz,false); raise exception 'Create implied edit';
  exception when insufficient_privilege then null; end;
  begin perform public.erp_save_bank_account_type((row->>'id')::bigint,null,(row->>'updated_at')::timestamptz,true); raise exception 'Create implied delete';
  exception when insufficient_privilege then null; end;
end $$;
-- A physical ceiling must still restrict an administrator.
reset role;
update garments_access.app_resource_table m set can_create=false
from garments_access.app_resource r where m.app_resource_id=r.id and r.key='bankAccountTypes';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000001"}',true);
do $$ begin
  begin perform public.erp_save_bank_account_type(null,'Ceiling bypass',null,false); raise exception 'Physical ceiling bypassed';
  exception when insufficient_privilege then null; end;
end $$;
-- MFA and anonymous access remain mandatory.
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $$ begin
  begin perform public.erp_bank_account_types(); raise exception 'AAL1 read allowed';
  exception when insufficient_privilege then null; end;
end $$;
set local role anon;
do $$ begin
  begin perform public.erp_bank_account_types(); raise exception 'Anonymous read allowed';
  exception when insufficient_privilege then null; end;
  begin perform public.erp_save_bank_account_type(null,'Anonymous',null,false); raise exception 'Anonymous write allowed';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
