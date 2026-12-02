begin;

-- Extend the existing RPC with the shared Contacts projection. Existing source
-- permission checks, grants and relationship-mode consumers stay unchanged.
create or replace function garments_erp.contact_purpose_contacts(p_purpose bigint, p_query jsonb, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  fields text[] := array['name','relationship','linked_record','source_table','source_id','contact_id','is_company','gst','search_term','alias','people','details'];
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
      case when rule->>'id' in ('source_id','contact_id','people','details')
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
    ), contact_rows as (
      select distinct on (c.id) c.id as contact_id, 'contacts'::text as source_table,
        c.id as source_id, ''::text as relationship,
        jsonb_build_object('id',c.id::text,'documentId',c.id::text,
          'name',c.company_name,'is_company',case when c.is_company then 'Yes' else 'No' end,
          'gst',case when c.is_company then coalesce(nullif(c.gst,''),'—') else '—' end,
          'alias',coalesce(nullif(c.search_term,''),'—'),
          'people',case when garments_access.has_screen_permission('contactPeople','view')
            then (select count(*) from garments_erp.contact_items i where i.contact_id=c.id) else 0 end,
          'details',case when garments_access.has_screen_permission('contactDetails','view')
            then (select count(*) from garments_erp.contact_extra e where e.contact_id=c.id) else 0 end) as record
      from links l join garments_erp.contacts c on c.id=l.contact_id
      order by c.id
    ), candidates as (
      select contact_id,source_table,source_id,relationship,record from links
        where coalesce($2->>'view','')<>'contacts'
      union all
      select * from contact_rows where $2->>'view'='contacts'
    ), filtered as (
      select * from candidates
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
      'role_records', (select count(distinct (source_table,source_id)) from links where coalesce($2->>'view','')<>'contacts' or contact_id in (select contact_id from filtered)),
      'relationships', (select count(*) from links where coalesce($2->>'view','')<>'contacts' or contact_id in (select contact_id from filtered)),
      'contacts', (select count(distinct contact_id) from links where coalesce($2->>'view','')<>'contacts' or contact_id in (select contact_id from filtered)))
  $query$, ordering, ordering) into result using p_purpose, p_query, p_offset;
  return result;
end;
$$;
notify pgrst, 'reload schema';
commit;
