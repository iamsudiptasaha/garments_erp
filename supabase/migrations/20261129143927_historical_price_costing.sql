begin;
set local lock_timeout='10s';

create table garments_erp.sellable_product_price_costing(
 id bigint generated always as identity primary key,
 sellable_unit_id bigint not null references garments_erp.sellable_unit(id),
 item_costing_id bigint not null references garments_erp.item_costing(id),
 item_in_store_price_id bigint not null references garments_erp.item_in_store_price(id),
 created_at timestamptz not null default now(),
 unique(sellable_unit_id,item_in_store_price_id)
);
alter table garments_erp.sellable_product_price_costing enable row level security;
revoke all on garments_erp.sellable_product_price_costing from public,anon,authenticated;
create trigger immutable_price_costing before update or delete on garments_erp.sellable_product_price_costing for each row execute function garments_erp.reject_finished_edit();
create function garments_erp.check_price_costing_reference() returns trigger language plpgsql set search_path='' as $$
begin
 perform 1 from garments_erp.item_costing c join garments_erp.item_costing_status st on st.id=c.item_costing_status_id
 join garments_erp.sellable_unit u on u.item_id=c.item_id
 join garments_erp.item_in_store_price p on p.sellable_product_id=u.sellable_product_id
 join garments_erp.item_produced r on r.id=c.item_produced_id and r.item_id=c.item_id
 where c.id=new.item_costing_id and u.id=new.sellable_unit_id and p.id=new.item_in_store_price_id and st.name='finalized'
 for share of c,u,p;
 if not found then raise exception 'Select a finalized receipt-linked costing for this constituent Item and selling-price product';end if;
 return new;
end $$;
create trigger check_price_costing_reference before insert on garments_erp.sellable_product_price_costing for each row execute function garments_erp.check_price_costing_reference();
create function garments_erp.check_price_costing_complete() returns trigger language plpgsql set search_path='' as $$
begin
 if not exists(select 1 from garments_erp.sellable_unit where sellable_product_id=new.sellable_product_id)
 or exists(select 1 from garments_erp.sellable_unit u where u.sellable_product_id=new.sellable_product_id and not exists(select 1 from garments_erp.sellable_product_price_costing x where x.sellable_unit_id=u.id and x.item_in_store_price_id=new.id)) then raise exception 'A new price requires exactly one costing per constituent Sellable Unit';end if;
 return null;
end $$;
create function garments_erp.keep_priced_product_identity() returns trigger language plpgsql set search_path='' as $$
begin
 if new.sellable_product_id is distinct from old.sellable_product_id and exists(select 1 from garments_erp.sellable_product_price_costing x where x.item_in_store_price_id=old.id) then raise exception 'Historical costing references cannot move to another product';end if;
 return new;
end $$;
create trigger keep_priced_product_identity before update on garments_erp.item_in_store_price for each row execute function garments_erp.keep_priced_product_identity();
revoke all on function garments_erp.keep_priced_product_identity() from public,anon,authenticated;
-- INSERT-only protects new versions without inventing legacy references.
create constraint trigger check_price_costing_complete after insert on garments_erp.item_in_store_price deferrable initially deferred for each row execute function garments_erp.check_price_costing_complete();
revoke all on function garments_erp.check_price_costing_reference(),garments_erp.check_price_costing_complete() from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.erp_create_finished_catalogue_entry(p_kind text, p_entry jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  entry_id bigint;
  expected integer;
  written integer;
  chosen jsonb;
begin
  set constraints garments_erp.check_price_costing_complete deferred;
  if not garments_access.has_screen_permission('finishedProducts', 'create') then
    raise exception 'Finished Goods create access required' using errcode = '42501';
  end if;
  case p_kind
    when 'priceTypes' then
      if nullif(trim(p_entry->>'name'), '') is null then raise exception 'Enter a price type name'; end if;
      insert into garments_erp.price_type(name, description)
      values (trim(p_entry->>'name'), nullif(trim(p_entry->>'description'), ''))
      returning id into entry_id;
    when 'prices' then
      if nullif(trim(p_entry->>'version'), '') is null or p_entry->>'price_per_piece' is null
        or p_entry->>'date' is null then raise exception 'Enter version, per-piece price and date'; end if;
      perform 1 from garments_erp.sellable_product
      where id = (p_entry->>'product_id')::bigint and is_active and verified_at is not null
      for share;
      if not found then raise exception 'Select an active verified sellable product'; end if;
      insert into garments_erp.item_in_store_price(sellable_product_id, price_type_id, version, price_per_piece, date)
      values ((p_entry->>'product_id')::bigint, (p_entry->>'type_id')::bigint,
        trim(p_entry->>'version'), (p_entry->>'price_per_piece')::numeric, (p_entry->>'date')::date)
      returning id into entry_id;
      if jsonb_typeof(p_entry->'costings') is distinct from 'array' then raise exception 'Select costing references for every constituent';end if;
      for chosen in select value from jsonb_array_elements(p_entry->'costings') loop
        insert into garments_erp.sellable_product_price_costing(sellable_unit_id,item_costing_id,item_in_store_price_id)
        values((chosen->>'sellable_unit_id')::bigint,(chosen->>'item_costing_id')::bigint,entry_id);
      end loop;
      -- Validate only this transaction's newly inserted price, before returning success.
      set constraints garments_erp.check_price_costing_complete immediate;
    when 'products'  then
      if nullif(trim(p_entry->>'sku'), '') is null or nullif(trim(p_entry->>'name'), '') is null
        or p_entry->>'employee_id' is null then raise exception 'Enter SKU, name and verifying employee'; end if;
      expected := jsonb_array_length(p_entry->'components');
      if coalesce(expected, 0) < 1 or expected > 100 then raise exception 'Select 1 to 100 components'; end if;
      insert into garments_erp.sellable_product(sku, name, style_code, date)
      values (trim(p_entry->>'sku'), trim(p_entry->>'name'), nullif(trim(p_entry->>'style_code'), ''),
        nullif(p_entry->>'date', '')::date)
      returning id into entry_id;
      insert into garments_erp.sellable_unit(sellable_product_id, item_id, item_size_list_id, share_weight)
      select entry_id, size.item_id, size.id, component.pieces
      from jsonb_to_recordset(p_entry->'components') component(size_id bigint, pieces integer)
      join garments_erp.item_size_list size on size.id = component.size_id;
      get diagnostics written = row_count;
      if written <> expected then raise exception 'Select valid item sizes'; end if;
      update garments_erp.sellable_product set verified_by_employee_id = (p_entry->>'employee_id')::bigint
      where id = entry_id;
    else raise exception 'Unknown Finished Goods entry';
  end case;
  return entry_id::text;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.erp_finished_goods_catalogue()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not garments_access.has_screen_permission('finishedProducts', 'view') then
    raise exception 'Finished Goods view access required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'products', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id::text, 'sku', p.sku, 'name', p.name,
        'active', p.is_active, 'verified', p.verified_at is not null,
        'components', coalesce((
          select jsonb_agg(jsonb_build_object('id', u.id::text, 'item', i.style_code,
            'size', sl.size, 'pieces', u.share_weight, 'reference_cost', costing.final_unit_cost, 'costing_versions', (select coalesce(jsonb_agg(jsonb_build_object('id',s.id::text,'version',s.version,'final_unit_cost',s.final_unit_cost) order by s.version desc),'[]') from garments_erp.item_costing_summary s join garments_erp.item_costing c on c.id=s.id join garments_erp.item_costing_status st on st.id=c.item_costing_status_id join garments_erp.item_produced r on r.id=c.item_produced_id and r.item_id=c.item_id where c.item_id=u.item_id and st.name='finalized'))
            order by i.style_code, sl.sort_order, u.id)
          from garments_erp.sellable_unit u
          join garments_erp.item i on i.id = u.item_id
          join garments_erp.item_size_list sz on sz.id = u.item_size_list_id
          join garments_erp.size_list sl on sl.id = sz.size_list_id
          left join lateral (
            select summary.final_unit_cost
            from garments_erp.item_costing_summary summary
            join garments_erp.item_costing header on header.id = summary.id
            join garments_erp.item_costing_status status on status.id = summary.item_costing_status_id
            where summary.item_id = i.id and header.item_produced_id is not null
              and status.name = 'finalized'
            order by summary.version desc limit 1
          ) costing on true
          where u.sellable_product_id = p.id
        ), '[]'::jsonb)) order by p.sku, p.id)
      from garments_erp.sellable_product p
    ), '[]'::jsonb),
    'prices', coalesce((
      select jsonb_agg(jsonb_build_object('id', price.id::text, 'product', product.sku,
        'type', t.name, 'version', price.version, 'price_per_piece', price.price_per_piece,
        'date', price.date, 'costing_references', (select coalesce(jsonb_agg(jsonb_build_object('sellable_unit_id',x.sellable_unit_id::text,'item_costing_id',x.item_costing_id::text,'version',s.version,'item',i.style_code,'final_unit_cost',s.final_unit_cost,'share_weight',u.share_weight) order by x.id),'[]') from garments_erp.sellable_product_price_costing x join garments_erp.item_costing_summary s on s.id=x.item_costing_id join garments_erp.sellable_unit u on u.id=x.sellable_unit_id join garments_erp.item i on i.id=u.item_id where x.item_in_store_price_id=price.id)) order by price.date desc nulls last, price.id desc)
      from garments_erp.item_in_store_price price
      join garments_erp.sellable_product product on product.id = price.sellable_product_id
      join garments_erp.price_type t on t.id = price.price_type_id
    ), '[]'::jsonb),
    'types', coalesce((
      select jsonb_agg(jsonb_build_object('id', id::text, 'name', name,
        'description', description) order by name, id)
      from garments_erp.price_type
    ), '[]'::jsonb),
    'sizes', coalesce((
      select jsonb_agg(jsonb_build_object('id', sz.id::text, 'item', i.style_code,
        'size', sl.size) order by i.style_code, sl.sort_order, sz.id)
      from garments_erp.item_size_list sz
      join garments_erp.item i on i.id = sz.item_id
      join garments_erp.size_list sl on sl.id = sz.size_list_id
      where exists (select 1 from garments_erp.item_produced receipt where receipt.item_id = i.id)
    ), '[]'::jsonb),
    'employees', coalesce((
      select jsonb_agg(jsonb_build_object('id', id::text, 'label', employee_code) order by employee_code)
      from garments_erp.employee_with_status
      where is_active and garments_access.has_screen_permission('finishedProducts', 'create')
    ), '[]'::jsonb)
  );
end;
$function$
;

commit;
