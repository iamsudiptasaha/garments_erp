begin;

-- Retain the existing table, identity, timestamp trigger and Contact foreign key.
-- Fail preflight rather than silently rewriting existing reference data.
alter table garments_erp.bank_account_type
  add constraint bank_account_type_name_not_blank check (btrim(name) <> '');
create unique index bank_account_type_normalized_name_key
  on garments_erp.bank_account_type (lower(btrim(name)));

-- A physical operation ceiling, not a role grant. Existing roles keep their grants.
update garments_access.app_resource_table mapping set can_delete = true
from garments_access.app_resource resource, garments_access.app_db_table relation
where mapping.app_resource_id = resource.id and resource.key = 'bankAccountTypes'
  and mapping.app_db_table_id = relation.id
  and relation.schema_name = 'garments_erp' and relation.table_name = 'bank_account_type'
  and mapping.relation_type = 'primary';

create function garments_erp.bank_account_types() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (
    garments_access.has_screen_permission('bankAccountTypes', 'view') or
    (garments_access.has_screen_permission('materialContacts', 'view') and
     garments_access.has_screen_permission('contactBankAccounts', 'view'))
  ) or not exists (
    select 1 from garments_access.app_resource_table mapping
    join garments_access.app_resource resource on resource.id = mapping.app_resource_id
    join garments_access.app_db_table relation on relation.id = mapping.app_db_table_id
    where relation.schema_name = 'garments_erp' and relation.table_name = 'bank_account_type'
      and mapping.can_view and (
        (resource.key = 'bankAccountTypes' and garments_access.has_screen_permission(resource.key, 'view')) or
        (resource.key = 'contactBankAccounts' and garments_access.has_screen_permission('materialContacts', 'view')
          and garments_access.has_screen_permission(resource.key, 'view'))
      )
  ) then
    raise exception 'Bank account type view access required' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id', id::text, 'name', name, 'updated_at', updated_at
  ) order by id), '[]'::jsonb) from garments_erp.bank_account_type);
end;
$$;

create function garments_erp.save_bank_account_type(
  p_id bigint, p_name text, p_expected timestamptz, p_remove boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  operation text := case when p_remove then 'delete' when p_id is null then 'create' else 'edit' end;
  account_name text := btrim(p_name);
  saved garments_erp.bank_account_type;
begin
  if not garments_access.has_screen_permission('bankAccountTypes', 'view')
    or not garments_access.has_screen_permission('bankAccountTypes', operation)
    or not exists (
      select 1 from garments_access.app_resource_table mapping
      join garments_access.app_resource resource on resource.id = mapping.app_resource_id
      join garments_access.app_db_table relation on relation.id = mapping.app_db_table_id
      where resource.key = 'bankAccountTypes' and mapping.relation_type = 'primary'
        and relation.schema_name = 'garments_erp' and relation.table_name = 'bank_account_type'
        and mapping.can_view and case operation when 'create' then mapping.can_create
          when 'edit' then mapping.can_edit when 'delete' then mapping.can_delete else false end
    ) then
    raise exception 'Bank account type write access required' using errcode = '42501';
  end if;
  if operation = 'delete' and p_id is null then
    raise exception 'Select a saved bank account type.' using errcode = '22023';
  end if;
  if operation <> 'delete' and nullif(account_name, '') is null then
    raise exception 'Enter an account type name.' using errcode = '22023';
  end if;
  if p_id is not null then
    select * into saved from garments_erp.bank_account_type where id = p_id for update;
    if not found or saved.updated_at is distinct from p_expected then
      raise exception 'Bank account type changed. Reopen it before saving.' using errcode = '40001';
    end if;
  end if;
  if operation = 'create' then
    insert into garments_erp.bank_account_type(name) values (account_name) returning * into saved;
  elsif operation = 'edit' then
    update garments_erp.bank_account_type set name = account_name where id = p_id returning * into saved;
  else
    -- The existing FK also protects concurrent Contact bank-account saves.
    delete from garments_erp.bank_account_type where id = p_id returning * into saved;
  end if;
  insert into garments_access.app_activity_log(actor_user_id,app_resource_id,action,target_type,target_id)
  select auth.uid(),id,'Bank account type ' || operation,'bank_account_type',saved.id::text
  from garments_access.app_resource where key = 'bankAccountTypes';
  return jsonb_build_object('id', saved.id::text, 'name', saved.name, 'updated_at', saved.updated_at);
exception
  when unique_violation then
    raise exception 'This account type name already exists. Edit the existing record.' using errcode = '23505';
  when foreign_key_violation then
    raise exception 'This account type is linked to bank accounts and cannot be removed.' using errcode = '23503';
end;
$$;

create function public.erp_bank_account_types() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select garments_erp.bank_account_types();
$$;
create function public.erp_save_bank_account_type(
  p_id bigint, p_name text, p_expected timestamptz, p_remove boolean default false
) returns jsonb language sql security invoker set search_path = '' as $$
  select garments_erp.save_bank_account_type(p_id, p_name, p_expected, p_remove);
$$;
revoke all on function garments_erp.bank_account_types(),
  garments_erp.save_bank_account_type(bigint,text,timestamptz,boolean),
  public.erp_bank_account_types(), public.erp_save_bank_account_type(bigint,text,timestamptz,boolean)
  from public, anon, authenticated;
grant execute on function garments_erp.bank_account_types(),
  garments_erp.save_bank_account_type(bigint,text,timestamptz,boolean),
  public.erp_bank_account_types(), public.erp_save_bank_account_type(bigint,text,timestamptz,boolean)
  to authenticated;

notify pgrst, 'reload schema';
commit;
