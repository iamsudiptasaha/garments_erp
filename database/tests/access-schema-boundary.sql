do $test$
declare
  table_name text;
  relation regclass;
begin
  foreach table_name in array array[
    'app_file_route', 'app_file_upload', 'dyed_bill_attestation',
    'employee_attestation', 'production_attestation'
  ] loop
    relation := to_regclass(format('garments_erp.%I', table_name));
    if relation is null or to_regclass(format('garments_access.%I', table_name)) is not null then
      raise exception 'Business table % is outside the ERP schema', table_name;
    end if;
    if not (select relrowsecurity from pg_class where oid = relation)
      or has_table_privilege('anon', relation, 'select,insert,update,delete')
      or has_table_privilege('authenticated', relation, 'select,insert,update,delete') then
      raise exception 'Business table % lost its access restrictions', table_name;
    end if;
  end loop;

  foreach table_name in array array['employee_invitation', 'cancelled_employee_invitation', 'session_history'] loop
    relation := to_regclass(format('garments_access.%I', table_name));
    if relation is null or not (select relrowsecurity from pg_class where oid = relation)
      or has_table_privilege('anon', relation, 'select,insert,update,delete')
      or has_table_privilege('authenticated', relation, 'select,insert,update,delete') then
      raise exception 'Employee invitation state lost its access restrictions';
    end if;
  end loop;
  if has_function_privilege('anon', 'public.erp_employee_invitation(text,bigint,text,bigint[],uuid)', 'execute') then
    raise exception 'Anonymous invitation actions must be denied';
  end if;

  if has_function_privilege('anon', 'public.erp_change_account_lifecycle(text,uuid,bigint,bigint)', 'execute')
    or has_function_privilege('anon', 'garments_access.change_account_lifecycle(text,uuid,bigint,bigint)', 'execute') then
    raise exception 'Anonymous account lifecycle actions must be denied';
  end if;

  if has_function_privilege('anon', 'public.erp_archive_employee(bigint,text)', 'execute')
    or has_function_privilege('anon', 'garments_erp.archive_employee(bigint,text)', 'execute')
    or has_function_privilege('authenticated', 'garments_access.retire_auth_identity(uuid)', 'execute') then
    raise exception 'Employee archival and internal Auth retirement must be protected';
  end if;

  if has_function_privilege('anon','public.erp_session_monitor()','execute')
    or has_function_privilege('anon','public.erp_revoke_sessions(uuid,uuid)','execute')
    or has_function_privilege('anon','public.erp_observe_session(text,text,text)','execute')
    or has_function_privilege('authenticated','garments_access.capture_session_end()','execute') then
    raise exception 'Session monitoring, revocation and internal history must remain protected';
  end if;

  if exists (
    select 1 from pg_proc
    where pronamespace = 'garments_access'::regnamespace
      and proname not in (
        'access_snapshot', 'account_internal', 'account_security', 'admin_snapshot',
        'archive_role', 'authorize_employee_email_change', 'bind_employee_invitation', 'change_account_lifecycle', 'complete_native_password_setup', 'dyed_bill_user_allowed', 'employee_invitation_command',
        'flag_invited_password_setup', 'profile_employee_id', 'guard_archived_employee_link', 'guard_employee_invitation_link', 'has_eligible_administrator', 'has_screen_permission', 'production_user_allowed',
        'require_administrator', 'resource_available', 'retire_auth_identity', 'save_account_access',
        'save_role', 'session_ready', 'sync_verified_employee_email',
        'observe_session', 'capture_session_end', 'session_monitor', 'revoke_sessions'
      )
  ) then
    raise exception 'Unexpected routine in garments_access. Review whether it belongs in garments_erp.';
  end if;

  if exists (
    select 1 from pg_class
    where relnamespace = 'garments_access'::regnamespace
      and relkind not in ('i', 'I', 'S')
      and relname not in (
        'account_recovery', 'app_activity_log', 'app_db_table', 'app_resource',
        'app_resource_table', 'app_role', 'app_role_resource_permission',
        'session_history', 'app_user', 'app_user_role', 'cancelled_employee_invitation', 'employee_invitation', 'pending_employee_email'
      )
  ) then
    raise exception 'Unexpected relation in garments_access. Review whether it belongs in garments_erp.';
  end if;
end
$test$;
