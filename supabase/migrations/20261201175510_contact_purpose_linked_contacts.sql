begin;

-- One row per FK relationship. An Employee can have two links to the same
-- purpose (and possibly different Contacts), but remains one linked role record.
create function garments_erp.contact_purpose_links()
returns table(purpose_id bigint, source_table text, source_id bigint, contact_id bigint,
  relationship text, linked_record text, resource text)
language sql stable security invoker set search_path='' as $$
select r.contact_purpose_id, 'raw_material_supplier_list', r.id, r.contacts_id, 'Material supplier', coalesce(null::text, 'Material supplier #' || r.id), 'materialSuppliers' from garments_erp.raw_material_supplier_list r where garments_access.has_screen_permission('materialSuppliers', 'view')
union all
select r.contact_purpose_id, 'yarn_supplier', r.id, r.contacts_id, 'Yarn supplier', coalesce(null::text, 'Yarn supplier #' || r.id), 'suppliers' from garments_erp.yarn_supplier r where garments_access.has_screen_permission('suppliers', 'view')
union all
select r.contact_purpose_id, 'knitter', r.id, r.contacts_id, 'Knitter', coalesce(null::text, 'Knitter #' || r.id), 'suppliers' from garments_erp.knitter r where garments_access.has_screen_permission('suppliers', 'view')
union all
select r.contact_purpose_id, 'dyer', r.id, r.contacts_id, 'Dyer', coalesce(null::text, 'Dyer #' || r.id), 'suppliers' from garments_erp.dyer r where garments_access.has_screen_permission('suppliers', 'view')
union all
select r.contact_purpose_id, 'brand_list', r.id, r.contacts_id, 'Brand', coalesce(r.brand, 'Brand #' || r.id), 'brands' from garments_erp.brand_list r where garments_access.has_screen_permission('brands', 'view')
union all
select r.contact_purpose_id, 'buyer_list', r.id, r.contacts_id, 'Buyer', coalesce(r.buyer_name, 'Buyer #' || r.id), 'billingBuyerPO' from garments_erp.buyer_list r where garments_access.has_screen_permission('billingBuyerPO', 'view')
union all
select r.contact_purpose_id, 'job_worker', r.id, r.contacts_id, 'Job worker', coalesce(null::text, 'Job worker #' || r.id), 'productionWorkers' from garments_erp.job_worker r where garments_access.has_screen_permission('productionWorkers', 'view')
union all
select r.contact_purpose_id, 'transporter', r.id, r.contacts_id, 'Transporter', coalesce(null::text, 'Transporter #' || r.id), 'billingDispatch' from garments_erp.transporter r where garments_access.has_screen_permission('billingDispatch', 'view')
  and (garments_access.has_screen_permission('billingDispatch','create')
    or exists(select 1 from garments_erp.transport t where t.transporter_id=r.id))
union all
select r.contact_purpose_id, 'employee', r.id, r.contacts_id, 'Employee', coalesce(r.employee_code, 'Employee #' || r.id), 'employees' from garments_erp.employee r where garments_access.has_screen_permission('employees', 'view')
union all
select r.contact_purpose_emergency_id, 'employee', r.id, r.contacts_emergency_id, 'Emergency contact', r.employee_code, 'employees' from garments_erp.employee r where r.contact_purpose_emergency_id is not null and garments_access.has_screen_permission('employees', 'view');
$$;
revoke all on function garments_erp.contact_purpose_links() from public, anon, authenticated;

create or replace function garments_erp.contact_purpose_workspace() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not garments_access.has_screen_permission('contactCategories', 'view') then
    raise exception 'Contact Purpose view access required' using errcode='42501';
  end if;
  return (
    with counts as (
      select purpose_id, count(distinct (source_table, source_id)) as uses
      from garments_erp.contact_purpose_links() group by purpose_id
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id::text, 'type', p.type,
      'updated_at', p.updated_at, 'uses', coalesce(c.uses, 0)) order by p.id), '[]'::jsonb)
    from garments_erp.contact_purpose p left join counts c on c.purpose_id=p.id
  );
end;
$$;

create function garments_erp.contact_purpose_contacts(p_purpose bigint, p_query jsonb, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  fields text[] := array['name','relationship','linked_record','source_table','source_id','contact_id','is_company','gst','search_term'];
  ordering text := '';
  rule jsonb;
  result jsonb;
begin
  if not garments_access.has_screen_permission('contactCategories','view')
    or not garments_access.has_screen_permission('materialContacts','view') then
    raise exception 'Contact Purpose and Contacts view access required' using errcode='42501';
  end if;
  if p_purpose is null or not exists(select 1 from garments_erp.contact_purpose where id=p_purpose) then
    raise exception 'Contact Purpose not found' using errcode='22023';
  end if;
  if p_offset is null or p_offset < 0 or jsonb_typeof(p_query) is distinct from 'object'
    or jsonb_typeof(coalesce(p_query->'filters','[]')) <> 'array'
    or jsonb_typeof(coalesce(p_query->'sorting','[]')) <> 'array'
    or jsonb_array_length(coalesce(p_query->'filters','[]')) > 20
    or jsonb_array_length(coalesce(p_query->'sorting','[]')) > 5 then
    raise exception 'Invalid linked Contacts query' using errcode='22023';
  end if;
  for rule in select value from jsonb_array_elements(coalesce(p_query->'filters','[]')) loop
    if not coalesce(rule->>'id'=any(fields),false)
      or not coalesce(rule->>'operator' in ('contains','is','is not'),false) then
      raise exception 'Invalid linked Contacts filter' using errcode='22023';
    end if;
  end loop;
  for rule in select value from jsonb_array_elements(coalesce(p_query->'sorting','[]')) loop
    if not coalesce(rule->>'id'=any(fields),false) then
      raise exception 'Invalid linked Contacts sort' using errcode='22023';
    end if;
    ordering := ordering || format('%s %s nulls last, ',
      case when rule->>'id' in ('source_id','contact_id')
        then format('(record->>%L)::bigint', rule->>'id')
        else format('lower(record->>%L)', rule->>'id') end,
      case when (rule->>'desc')::boolean then 'desc' else 'asc' end);
  end loop;
  execute format($query$
    with links as materialized (
      select l.*, jsonb_build_object(
        'id', l.source_table || ':' || l.source_id || ':' || l.relationship,
        'contact_id', c.id::text, 'name', coalesce(c.company_name,'—'),
        'relationship', l.relationship, 'linked_record', l.linked_record,
        'source_table', l.source_table, 'source_id', l.source_id::text,
        'is_company', case when c.is_company then 'Yes' else 'No' end,
        'gst', c.gst, 'search_term', c.search_term) as record
      from garments_erp.contact_purpose_links() l
      left join garments_erp.contacts c on c.id=l.contact_id
      where l.purpose_id=$1
    ), filtered as (
      select * from links
      where (coalesce($2->>'search','')='' or exists (
        select 1 from jsonb_each_text(record - 'id') v
        where strpos(lower(coalesce(v.value,'')),lower(btrim($2->>'search')))>0))
      and not exists (
        select 1 from jsonb_array_elements(coalesce($2->'filters','[]')) f
        where nullif(btrim(f->>'value'),'') is not null and not (
          case f->>'operator'
          when 'is' then lower(btrim(coalesce(record->>(f->>'id'),'')))=lower(btrim(f->>'value'))
          when 'is not' then lower(btrim(coalesce(record->>(f->>'id'),'')))<>lower(btrim(f->>'value'))
          else strpos(lower(btrim(coalesce(record->>(f->>'id'),''))),lower(btrim(f->>'value')))>0 end))
    ), page as (
      select record, row_number() over (order by %s source_table, source_id, relationship) as position
      from filtered order by %s source_table, source_id, relationship limit 50 offset $3
    )
    select jsonb_build_object(
      'records', coalesce((select jsonb_agg(record order by position) from page),'[]'::jsonb),
      'total', (select count(*) from filtered),
      'role_records', (select count(distinct (source_table,source_id)) from links),
      'relationships', (select count(*) from links),
      'contacts', (select count(distinct contact_id) from links))
  $query$, ordering, ordering) into result using p_purpose, p_query, p_offset;
  return result;
end;
$$;
create function public.erp_contact_purpose_contacts(p_purpose bigint, p_query jsonb default '{}', p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path='' as $$
  select garments_erp.contact_purpose_contacts(p_purpose,p_query,p_offset);
$$;
revoke all on function garments_erp.contact_purpose_contacts(bigint,jsonb,integer),
  public.erp_contact_purpose_contacts(bigint,jsonb,integer) from public,anon,authenticated;
grant execute on function garments_erp.contact_purpose_contacts(bigint,jsonb,integer),
  public.erp_contact_purpose_contacts(bigint,jsonb,integer) to authenticated;
notify pgrst, 'reload schema';
commit;
