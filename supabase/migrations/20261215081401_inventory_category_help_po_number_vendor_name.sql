begin;

-- Invoice wording is receipt-owned optional metadata, independent of material identity.
alter table garments_erp.raw_material_check_in
  add column if not exists vendor_billed_item_name text;
comment on column garments_erp.raw_material_check_in.vendor_billed_item_name is
  'Optional vendor invoice description only; never used for identity, stock, costing or SKU.';

lock table garments_erp.raw_material_purchase_order in share row exclusive mode;

-- Preserve historical numbers. Align each existing SCPO financial-year counter
-- without lowering it, so activation cannot collide with numbers entered manually.
insert into garments_erp.document_number_counter as counter(document_type,financial_year,last_number)
select 'SCPO', right(purchase_order_number,5), max(substring(purchase_order_number from 6 for 4)::bigint)
from garments_erp.raw_material_purchase_order
where purchase_order_number ~ '^SCPO/[0-9]{4}/[0-9]{2}-[0-9]{2}$'
group by right(purchase_order_number,5)
on conflict(document_type,financial_year) do update
  set last_number=greatest(counter.last_number,excluded.last_number);

alter table garments_erp.raw_material_purchase_order
  alter column purchase_order_number set default garments_erp.generate_raw_material_po_number();

create or replace function garments_erp.preserve_raw_material_po_number()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.purchase_order_number is distinct from old.purchase_order_number then
    raise exception 'Purchase order number is immutable' using errcode='23514';
  end if;
  return new;
end;
$$;
drop trigger if exists preserve_raw_material_po_number on garments_erp.raw_material_purchase_order;
create trigger preserve_raw_material_po_number before update on garments_erp.raw_material_purchase_order
for each row execute function garments_erp.preserve_raw_material_po_number();
revoke all on function garments_erp.preserve_raw_material_po_number() from public,anon,authenticated,service_role;
-- Allocation is internal to successful guarded saves, never a client reservation API.
revoke all on function garments_erp.generate_raw_material_po_number() from public,anon,authenticated,service_role;
comment on function garments_erp.generate_raw_material_po_number() is
  'Internal raw material PO insert default. Transactional counter; April-March CURRENT_DATE financial year. Never reserve from the client.';

create or replace function garments_erp.save_raw_material_setup(
  p_resource text, p_id bigint, p_updated_at timestamptz, p_values jsonb, p_lines jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  table_name text;
  fields text[];
  columns_sql text;
  values_sql text;
  updates_sql text;
  previous jsonb;
  saved jsonb;
  result jsonb;
  order_id bigint;
  line_id bigint;
  line jsonb;
  kept_ids bigint[] := '{}';
begin
  case p_resource
    when 'materials' then
      table_name := 'raw_material_item';
      fields := array['name','category_list_id','unit_of_measure_id','raw_material_supplier_list_id','description'];
    when 'materialSuppliers' then
      table_name := 'raw_material_supplier_list';
      fields := array['contacts_id','contact_purpose_id','preferred_transport_id'];
    when 'materialCategories' then
      table_name := 'category_list';
      fields := array['type','name','description','type_abbr','series'];
    when 'materialUnits' then
      table_name := 'unit_of_measure';
      fields := array['unit','description'];
    when 'materialIssueTypes' then
      table_name := 'check_out_type';
      fields := array['name','remarks'];
    when 'materialOrders' then
      table_name := 'raw_material_purchase_order';
      fields := array['raw_material_supplier_list_id','employee_id'];
    else raise exception 'Unknown Inventory setup screen';
  end case;

  if auth.uid() is null or not garments_access.has_screen_permission(
    p_resource, case when p_id is null then 'create' else 'edit' end
  ) then raise exception 'Inventory write permission required' using errcode = '42501'; end if;

  if jsonb_typeof(p_values) is distinct from 'object' or exists (
    select 1 from jsonb_object_keys(p_values) as keys(name) where not name = any(fields)
  ) then raise exception 'Invalid Inventory setup fields'; end if;

  if exists (
    select 1 from unnest(fields) as field(name)
    where name in ('name','unit') and nullif(btrim(p_values->>name),'') is null
  ) then raise exception 'A name is required'; end if;

  perform pg_advisory_xact_lock(741208531);
  if p_id is not null then
    execute format('select to_jsonb(row) from garments_erp.%I row where id=$1 for update',table_name)
      into previous using p_id;
    if previous is null or (previous->>'updated_at')::timestamptz is distinct from p_updated_at then
      raise exception 'Inventory record changed. Reload it before saving.' using errcode = '40001';
    end if;

    if p_resource = 'materials'
      and previous->>'unit_of_measure_id' is distinct from p_values->>'unit_of_measure_id'
      and (exists (select 1 from garments_erp.raw_material_check_in where raw_material_item_id=p_id)
        or exists (select 1 from garments_erp.raw_material_purchase_order_item where raw_material_item_id=p_id))
    then raise exception 'A material with stock or orders cannot change units'; end if;

    if p_resource = 'materialOrders'
      and previous->>'raw_material_supplier_list_id' is distinct from p_values->>'raw_material_supplier_list_id'
      and exists (
        select 1 from garments_erp.raw_material_check_in r
        join garments_erp.raw_material_purchase_order_item l on l.id=r.raw_material_purchase_order_item_id
        where l.raw_material_purchase_order_id=p_id
      )
    then raise exception 'An order with receipts cannot change suppliers'; end if;
  end if;

  select string_agg(format('%I',name),','), string_agg(format('input.%I',name),','),
    string_agg(format('%1$I=input.%1$I',name),',')
  into columns_sql, values_sql, updates_sql from unnest(fields) as field(name);

  if p_id is null then
    execute format(
      'insert into garments_erp.%1$I as saved (%2$s)
       select %3$s from jsonb_populate_record(null::garments_erp.%1$I,$1) input returning to_jsonb(saved)',
      table_name, columns_sql, values_sql
    ) into saved using p_values;
  else
    execute format(
      'update garments_erp.%1$I as saved set %2$s
       from jsonb_populate_record(null::garments_erp.%1$I,$1) input where saved.id=$2 returning to_jsonb(saved)',
      table_name, updates_sql
    ) into saved using p_values,p_id;
  end if;

  result := jsonb_build_object('row',garments_erp.fabric_json(table_name,saved));
  if p_resource <> 'materialOrders' then return result; end if;

  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 500 then
    raise exception 'Provide between 1 and 500 purchase order lines';
  end if;
  order_id := (saved->>'id')::bigint;
  for line in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(line) is distinct from 'object' or exists (
      select 1 from jsonb_object_keys(line) as keys(name)
      where name not in ('id','raw_material_item_id','quantity','price','description')
    ) or not coalesce((line->>'quantity')::numeric > 0 and (line->>'quantity')::numeric < 'Infinity'::numeric
      and (line->>'price')::numeric >= 0 and (line->>'price')::numeric < 'Infinity'::numeric,false)
    then raise exception 'Invalid purchase order line'; end if;

    line_id := (line->>'id')::bigint;
    if line_id is null then
      insert into garments_erp.raw_material_purchase_order_item(
        raw_material_purchase_order_id, raw_material_item_id, quantity, price, description
      ) values (order_id,(line->>'raw_material_item_id')::bigint,(line->>'quantity')::numeric,
        (line->>'price')::numeric,line->>'description') returning id into line_id;
    else
      if line_id = any(kept_ids) then raise exception 'Duplicate purchase order line identity'; end if;
      update garments_erp.raw_material_purchase_order_item set
        raw_material_item_id=(line->>'raw_material_item_id')::bigint,
        quantity=(line->>'quantity')::numeric,price=(line->>'price')::numeric,description=line->>'description'
      where id=line_id and raw_material_purchase_order_id=order_id;
      if not found then raise exception 'Purchase order line is outside this order'; end if;
    end if;
    kept_ids := array_append(kept_ids,line_id);
  end loop;

  delete from garments_erp.raw_material_purchase_order_item
  where raw_material_purchase_order_id=order_id and not id = any(kept_ids);

  -- Line-only edits also advance the optimistic revision of the order.
  update garments_erp.raw_material_purchase_order as orders
  set inventory_revision=orders.inventory_revision+1 where orders.id=order_id returning to_jsonb(orders) into saved;
  return jsonb_build_object(
    'row',garments_erp.fabric_json(table_name,saved),
    'lines',(select jsonb_agg(garments_erp.fabric_json('raw_material_purchase_order_item',to_jsonb(l)) order by l.id)
      from garments_erp.raw_material_purchase_order_item l where l.raw_material_purchase_order_id=order_id)
  );
end;
$$;

create or replace function garments_erp.save_raw_material_transaction(
  p_resource text, p_id bigint, p_updated_at timestamptz, p_values jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  receipt garments_erp.raw_material_check_in;
  old_receipt garments_erp.raw_material_check_in;
  issue garments_erp.raw_material_check_out;
  old_issue garments_erp.raw_material_check_out;
  issued numeric;
  available numeric;
  batch_quantity numeric;
  received numeric;
  allowed_fields text[];
  result jsonb;
begin
  case p_resource
    when 'materialReceipts' then
      allowed_fields := array['inward_date','billed_quantity','billed_price','raw_material_item_id',
        'dyed_fabric_item_id','raw_material_purchase_order_item_id','invoice_number','verified_by_employee_id','material_category_id','is_transferable','vendor_billed_item_name'];
    when 'materialIssues' then
      allowed_fields := array['raw_material_check_in_id','date','quantity','check_out_type_id',
        'issue_by_employee_id','variant_item_id','remarks','reconciliation','stage_id'];
    else raise exception 'Unknown Inventory transaction';
  end case;

  if auth.uid() is null or not garments_access.has_screen_permission(
    p_resource, case when p_id is null then 'create' else 'edit' end
  ) then
    raise exception 'Inventory write permission required' using errcode = '42501';
  end if;

  if jsonb_typeof(p_values) is distinct from 'object' or exists (
    select 1 from jsonb_object_keys(p_values) as fields(name) where not name = any(allowed_fields)
  ) then
    raise exception 'Invalid Inventory transaction fields';
  end if;

  perform pg_advisory_xact_lock(741208531);
  if p_resource = 'materialReceipts' then
    receipt := jsonb_populate_record(null::garments_erp.raw_material_check_in, p_values);
    receipt.vendor_billed_item_name := nullif(btrim(receipt.vendor_billed_item_name),'');
    receipt.is_transferable := coalesce(receipt.is_transferable,false);
    if receipt.inward_date is null or receipt.billed_quantity is null
      or not (receipt.billed_quantity > 0 and receipt.billed_quantity < 'Infinity'::numeric)
      or (receipt.billed_price is not null and not (
        receipt.billed_price >= 0 and receipt.billed_price < 'Infinity'::numeric
      ))
      or num_nonnulls(receipt.raw_material_item_id, receipt.dyed_fabric_item_id) <> 1
      or (receipt.raw_material_item_id is not null and receipt.raw_material_purchase_order_item_id is null)
      or (receipt.dyed_fabric_item_id is not null and receipt.raw_material_purchase_order_item_id is not null)
    then
      raise exception 'Receipt requires a valid source, date, quantity and price';
    end if;

    if p_id is not null then
      select * into old_receipt from garments_erp.raw_material_check_in where id = p_id for update;
      if not found or old_receipt.updated_at is distinct from p_updated_at then
        raise exception 'Receipt changed. Reload it before saving.' using errcode = '40001';
      end if;
      select sum(quantity) into issued from garments_erp.raw_material_check_out
        where raw_material_check_in_id = p_id;
      if issued is not null and (
        receipt.billed_quantity < issued
        or (receipt.raw_material_item_id, receipt.dyed_fabric_item_id, receipt.raw_material_purchase_order_item_id)
          is distinct from (old_receipt.raw_material_item_id, old_receipt.dyed_fabric_item_id,
            old_receipt.raw_material_purchase_order_item_id)
      ) then
        raise exception 'Receipt source or quantity conflicts with existing stock issues';
      end if;
      if receipt.billed_quantity is distinct from old_receipt.billed_quantity and exists (
        select 1 from garments_erp.raw_material_check_out
        where raw_material_check_in_id = p_id and reconciliation
      ) then
        raise exception 'Reconciled stock cannot be reopened by editing its receipt';
      end if;
    end if;

    if receipt.dyed_fabric_item_id is not null then
      select final_quantity into batch_quantity from garments_erp.dyed_fabric_item
        where id = receipt.dyed_fabric_item_id for update;
      select coalesce(sum(billed_quantity), 0) into received from garments_erp.raw_material_check_in
        where dyed_fabric_item_id = receipt.dyed_fabric_item_id and id is distinct from p_id;
      if batch_quantity is null or received + receipt.billed_quantity > batch_quantity then
        raise exception 'Stock receipts exceed the final dyed-fabric quantity';
      end if;
    end if;

    if p_id is null then
      receipt.id := nextval(pg_get_serial_sequence('garments_erp.raw_material_check_in', 'id'));
      insert into garments_erp.raw_material_check_in as saved (
        id, sku, inward_date, billed_quantity, billed_price, raw_material_item_id, dyed_fabric_item_id,
        raw_material_purchase_order_item_id, invoice_number, verified_by_employee_id, material_category_id, is_transferable, vendor_billed_item_name
      ) values (
        receipt.id, 'RCV-' || receipt.id::text, receipt.inward_date, receipt.billed_quantity,
        receipt.billed_price, receipt.raw_material_item_id, receipt.dyed_fabric_item_id,
        receipt.raw_material_purchase_order_item_id, receipt.invoice_number, receipt.verified_by_employee_id, receipt.material_category_id, receipt.is_transferable, receipt.vendor_billed_item_name
      ) returning to_jsonb(saved) into result;
    else
      update garments_erp.raw_material_check_in as saved set
        vendor_billed_item_name = case when p_values ? 'vendor_billed_item_name'
          then receipt.vendor_billed_item_name else saved.vendor_billed_item_name end,
        inward_date = receipt.inward_date, billed_quantity = receipt.billed_quantity,
        billed_price = receipt.billed_price, raw_material_item_id = receipt.raw_material_item_id,
        dyed_fabric_item_id = receipt.dyed_fabric_item_id,
        raw_material_purchase_order_item_id = receipt.raw_material_purchase_order_item_id,
        invoice_number = receipt.invoice_number, verified_by_employee_id = receipt.verified_by_employee_id,
        material_category_id = case when p_values ? 'material_category_id'
          then receipt.material_category_id else saved.material_category_id end,
        is_transferable = case when p_values ? 'is_transferable' then receipt.is_transferable else saved.is_transferable end
      where id = p_id returning to_jsonb(saved) into result;
    end if;
    return garments_erp.fabric_json('raw_material_check_in', result);
  end if;

  issue := jsonb_populate_record(null::garments_erp.raw_material_check_out, p_values);
  issue.reconciliation := coalesce(issue.reconciliation, false);
  if issue.date is null or issue.quantity is null
    or not (issue.quantity > 0 and issue.quantity < 'Infinity'::numeric)
    or (not issue.reconciliation and issue.check_out_type_id is null)
  then
    raise exception 'Issue requires a valid date, quantity and type';
  end if;

  if p_id is not null then
    select * into old_issue from garments_erp.raw_material_check_out where id = p_id for update;
    if not found or old_issue.updated_at is distinct from p_updated_at then
      raise exception 'Issue changed. Reload it before saving.' using errcode = '40001';
    end if;
    if old_issue.reconciliation or issue.reconciliation
      or old_issue.raw_material_check_in_id is distinct from issue.raw_material_check_in_id
    then
      raise exception 'Issue source and reconciliation records cannot change';
    end if;
  end if;

  select * into receipt from garments_erp.raw_material_check_in
    where id = issue.raw_material_check_in_id for update;
  if not found then
    raise exception 'Source receipt does not exist';
  end if;
  select receipt.billed_quantity - coalesce(sum(quantity), 0) into available
    from garments_erp.raw_material_check_out
    where raw_material_check_in_id = receipt.id and id is distinct from p_id;
  if issue.quantity > available or exists (
    select 1 from garments_erp.raw_material_check_out
    where raw_material_check_in_id = receipt.id and reconciliation
  ) then
    raise exception 'Issue exceeds available stock or receipt is closed';
  end if;
  if issue.reconciliation and (
    issue.quantity <> available or issue.issue_by_employee_id is null
    or nullif(btrim(issue.remarks), '') is null or issue.variant_item_id is not null
  ) then
    raise exception 'Reconciliation requires the remaining stock, issuing employee and reason';
  end if;

  if p_id is null then
    insert into garments_erp.raw_material_check_out as saved (
      raw_material_check_in_id, date, quantity, check_out_type_id,
      issue_by_employee_id, variant_item_id, remarks, reconciliation, stage_id
    ) values (
      receipt.id, issue.date, issue.quantity, issue.check_out_type_id,
      issue.issue_by_employee_id, issue.variant_item_id, issue.remarks, issue.reconciliation, issue.stage_id
    ) returning to_jsonb(saved) into result;
  else
    update garments_erp.raw_material_check_out as saved set
      date = issue.date, quantity = issue.quantity, check_out_type_id = issue.check_out_type_id,
      issue_by_employee_id = issue.issue_by_employee_id,
      variant_item_id = issue.variant_item_id, remarks = issue.remarks,
        stage_id = case when p_values ? 'stage_id' then issue.stage_id else saved.stage_id end
    where id = p_id returning to_jsonb(saved) into result;
  end if;
  return garments_erp.fabric_json('raw_material_check_out', result);
end;
$$;

commit;
