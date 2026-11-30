begin;
set local lock_timeout='10s';

-- Internal, shared source for all new eligibility calculations. Missing cells remain zero.
create function garments_erp.item_completed_matrix(p_item bigint)
returns table(variant_item_id bigint,variant_id bigint,item_part_id bigint,item_size_list_id bigint,job_id bigint,completed_pieces numeric,eligible_pieces numeric)
language sql stable set search_path='' as $$
 select x.*,min(x.completed_pieces) over(partition by x.item_size_list_id) eligible_pieces from (
 select vi.id as variant_item_id,vi.variant_id,ip.id as item_part_id,sz.id as item_size_list_id,j.id as job_id,
 case when lower(typ.name)='complete' then coalesce(sp.pieces_stock_in,0) else 0 end / v.share_weight as completed_pieces
 from garments_erp.item_part ip join garments_erp.variant_item vi on vi.item_part_id=ip.id
 join garments_erp.variant v on v.id=vi.variant_id and v.item_id=ip.item_id
 join garments_erp.item_size_list sz on sz.item_id=ip.item_id
 left join garments_erp.production p on p.item_part_id=ip.id
 left join garments_erp.job j on j.production_id=p.id and j.latest
 left join garments_erp.stage st on st.id=j.stage_id
 left join garments_erp.stage_type typ on typ.id=st.stage_type_id
 left join garments_erp.variant_item_per_job vj on vj.job_id=j.id and vj.variant_item_id=vi.id
 left join garments_erp.stage_pieces sp on sp.variant_item_per_job_id=vj.id and sp.item_size_list_id=sz.id
 where ip.item_id=p_item
 ) x;
$$;
revoke all on function garments_erp.item_completed_matrix(bigint) from public,anon,authenticated,service_role;
create table garments_erp.item_produced_variant(
 id bigint generated always as identity primary key,
 item_produced_id bigint not null references garments_erp.item_produced(id),
 variant_id bigint not null references garments_erp.variant(id),
 variant_name_snapshot text not null,
 share_weight_snapshot numeric not null check(share_weight_snapshot=1),
 created_at timestamptz not null default now(),
 unique(item_produced_id,variant_id)
);
alter table garments_erp.item_produced_variant enable row level security;
revoke all on garments_erp.item_produced_variant from public,anon,authenticated;
create function garments_erp.check_produced_variant_snapshot() returns trigger language plpgsql set search_path='' as $$
begin
 if not exists(select 1 from garments_erp.item_produced r join garments_erp.variant v on v.item_id=r.item_id
 where r.id=new.item_produced_id and v.id=new.variant_id and v.variant_name=new.variant_name_snapshot and v.share_weight=new.share_weight_snapshot)
 then raise exception 'Snapshot must identify a current variant owned by the produced Item';end if;
 return new;
end $$;
create trigger check_produced_variant_snapshot before insert on garments_erp.item_produced_variant for each row execute function garments_erp.check_produced_variant_snapshot();
revoke all on function garments_erp.check_produced_variant_snapshot() from public,anon,authenticated;
create trigger immutable_item_produced_variant before update or delete on garments_erp.item_produced_variant for each row execute function garments_erp.reject_finished_edit();
create function garments_erp.snapshot_produced_variants() returns trigger language plpgsql set search_path='' as $$
begin
 insert into garments_erp.item_produced_variant(item_produced_id,variant_id,variant_name_snapshot,share_weight_snapshot)
 select new.id,v.id,v.variant_name,v.share_weight from garments_erp.variant v where v.item_id=new.item_id;
 return new;
end $$;
create trigger snapshot_produced_variants after insert on garments_erp.item_produced for each row execute function garments_erp.snapshot_produced_variants();
-- Enforce quantity eligibility even for trusted writes outside the public RPC.
create function garments_erp.check_produced_eligibility() returns trigger language plpgsql set search_path='' as $$
declare owner bigint;receipt bigint;
begin
 receipt:=case when tg_table_name='item_produced' then (to_jsonb(new)->>'id')::bigint else (to_jsonb(new)->>'item_produced_id')::bigint end;
 select item_id into owner from garments_erp.item_produced where id=receipt;
 perform id from garments_erp.item where id=owner for update;
 if not exists(select 1 from garments_erp.item_produced_pieces where item_produced_id=receipt and pieces>0)
 or exists(select 1 from garments_erp.item_produced_pieces pp left join garments_erp.item_size_list sz on sz.id=pp.item_size_list_id and sz.item_id=owner
 left join (select distinct item_size_list_id,eligible_pieces from garments_erp.item_completed_matrix(owner)) e on e.item_size_list_id=pp.item_size_list_id
 where pp.item_produced_id=receipt and (sz.id is null or pp.pieces<0 or pp.pieces>coalesce(e.eligible_pieces,0))) then raise exception 'Declared pieces must be positive in total and cannot exceed completed eligibility';end if;
 return null;
end $$;
create constraint trigger check_produced_eligibility after insert on garments_erp.item_produced deferrable initially deferred for each row execute function garments_erp.check_produced_eligibility();
create constraint trigger check_produced_eligibility after insert on garments_erp.item_produced_pieces deferrable initially deferred for each row execute function garments_erp.check_produced_eligibility();
revoke all on function garments_erp.snapshot_produced_variants(),garments_erp.check_produced_eligibility() from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.erp_item_costing_start(p_item_id bigint)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  costing_id bigint;
  accepted numeric;
begin
  if not garments_access.has_screen_permission('finishedProducts', 'create') then
    raise exception 'Finished Products create access required' using errcode = '42501';
  end if;
  perform id from garments_erp.item where id = p_item_id for update;
  if not exists (select 1 from garments_erp.costing_ready_items() where id = p_item_id) then
    raise exception 'Every item part must have a current job with stage type Complete';
  end if;

  select c.id into costing_id
  from garments_erp.item_costing c join garments_erp.item_costing_status s on s.id = c.item_costing_status_id
  where c.item_id = p_item_id and s.name = 'draft' order by c.version desc limit 1;
  if found then return costing_id::text; end if;

  select sum(eligible_pieces) into accepted from
    (select distinct item_size_list_id,eligible_pieces from garments_erp.item_completed_matrix(p_item_id)) e;
  if coalesce(accepted, 0) <= 0 then raise exception 'No accepted production pieces available'; end if;

  insert into garments_erp.item_costing
    (item_id, item_produced_id, version, item_costing_status_id, completed_units)
  select p_item_id,
    (select id from garments_erp.item_produced where item_id = p_item_id order by id limit 1),
    (select coalesce(max(version), 0) + 1 from garments_erp.item_costing where item_id = p_item_id),
    id, accepted
  from garments_erp.item_costing_status where name = 'draft'
  returning id into costing_id;

  insert into garments_erp.item_costing_item
    (item_costing_id, item_costing_section_id, variant_item_per_job_id,
     item_costing_origin_type_id, item_costing_calculation_method_id, description,
     reference_quantity, reference_rate, reference_amount)
  select costing_id, section.id, link.id, origin.id, method.id, stage.name || ' · ' || job.job_code,
    sum(sp.pieces_stock_out), sum(sp.pieces_stock_in) * reference.reference_rate /
      nullif(sum(sp.pieces_stock_out), 0), sum(sp.pieces_stock_in) * reference.reference_rate
  from garments_erp.variant_item_per_job link
  join garments_erp.variant_item v on v.id = link.variant_item_id
  join garments_erp.item_part p on p.id = v.item_part_id
  join garments_erp.job job on job.id = link.job_id
  join garments_erp.stage stage on stage.id = job.stage_id
  join garments_erp.stage_pieces sp on sp.variant_item_per_job_id = link.id
  join garments_erp.item_costing_job_reference reference on reference.variant_item_per_job_id = link.id
  cross join garments_erp.item_costing_section section
  cross join garments_erp.item_costing_origin_type origin
  cross join garments_erp.item_costing_calculation_method method
  where p.item_id = p_item_id and stage.track_pieces and reference.reference_rate is not null
    and section.section = 'Production' and origin.name = 'job' and method.name = 'erp'
  group by section.id, link.id, origin.id, method.id, stage.name, job.job_code, reference.reference_rate;

  insert into garments_erp.item_costing_item
    (item_costing_id, item_costing_section_id, raw_material_check_out_id,
     item_costing_origin_type_id, item_costing_calculation_method_id, description,
     reference_quantity, reference_rate, reference_amount)
  select costing_id, section.id, issue.id, origin.id, method.id,
    coalesce(material.name, dyed.description, 'Material issue ' || issue.id),
    accepted, issue.quantity * receipt.billed_price / accepted, issue.quantity * receipt.billed_price
  from garments_erp.raw_material_check_out issue
  join garments_erp.raw_material_check_in receipt on receipt.id = issue.raw_material_check_in_id
  join garments_erp.variant_item v on v.id = issue.variant_item_id
  join garments_erp.item_part part on part.id = v.item_part_id
  left join garments_erp.raw_material_item material on material.id = receipt.raw_material_item_id
  left join garments_erp.dyed_fabric_item dyed on dyed.id = receipt.dyed_fabric_item_id
  left join garments_erp.category_list category
    on category.id = coalesce(receipt.material_category_id, material.category_list_id)
  join garments_erp.item_costing_section section on section.section = case
    when lower(category.type) in ('fabric', 'fabrics') then 'Fabrics'
    when lower(category.type) in ('trim', 'trims', 'accessory', 'accessories', 'trims and accessories')
      then 'Trims and Accessories'
    when dyed.id is not null then 'Fabrics'
  end
  cross join garments_erp.item_costing_origin_type origin
  cross join garments_erp.item_costing_calculation_method method
  where part.item_id = p_item_id and not coalesce(issue.reconciliation, false)
    and origin.name = 'material' and method.name = 'erp';

  if exists (
    select 1 from garments_erp.raw_material_check_out issue
    join garments_erp.variant_item v on v.id = issue.variant_item_id
    join garments_erp.item_part part on part.id = v.item_part_id
    where part.item_id = p_item_id and not coalesce(issue.reconciliation, false)
      and not exists (
        select 1 from garments_erp.item_costing_item line
        where line.item_costing_id = costing_id and line.raw_material_check_out_id = issue.id
      )
  ) then
    raise exception 'Classify linked material receipts as Fabrics or Trims and Accessories before costing';
  end if;

  insert into garments_erp.item_costing_item
    (item_costing_id, item_costing_section_id, item_costing_peripherals_type_id,
     item_costing_origin_type_id, item_costing_calculation_method_id, description, approved_rate)
  select costing_id, section.id, peripheral.id, origin.id, method.id, initcap(peripheral.type), 0
  from garments_erp.item_costing_peripherals_type peripheral
  cross join garments_erp.item_costing_section section
  cross join garments_erp.item_costing_origin_type origin
  cross join garments_erp.item_costing_calculation_method method
  where section.section = 'Peripherals' and origin.name = 'manual' and method.name = 'formula';

  insert into garments_erp.item_costing_item
    (item_costing_id, item_costing_section_id, item_costing_origin_type_id,
     item_costing_calculation_method_id, description, approved_quantity)
  select costing_id, section.id, origin.id, method.id, expense.description, accepted
  from (values ('Logistics estimate'), ('Photography'), ('Miscellaneous')) expense(description)
  cross join garments_erp.item_costing_section section
  cross join garments_erp.item_costing_origin_type origin
  cross join garments_erp.item_costing_calculation_method method
  where section.section = 'After production' and origin.name = 'manual' and method.name = 'manual';

  return costing_id::text;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.erp_finished_goods_choices(p_adjustment boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not garments_access.has_screen_permission('finishedProducts', 'create') then
    raise exception 'Finished Products create access required' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'employees', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id::text, 'label', e.employee_code) order by e.employee_code)
      from garments_erp.employee_with_status e where e.is_active
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id::text, 'label', coalesce(i.style_code, i.id::text),
        'completion_matrix', (select coalesce(jsonb_agg(to_jsonb(m)||jsonb_build_object('variant_item_id',m.variant_item_id::text,'variant_id',m.variant_id::text,'item_part_id',m.item_part_id::text,'item_size_list_id',m.item_size_list_id::text,'job_id',m.job_id::text,'variant',v.variant_name,'part',pl.part)),'[]') from garments_erp.item_completed_matrix(i.id) m join garments_erp.variant v on v.id=m.variant_id join garments_erp.item_part ip on ip.id=m.item_part_id join garments_erp.part_list pl on pl.id=ip.part_list_id),
        'costing_finalized', exists (
          select 1 from garments_erp.item_costing c
          join garments_erp.item_costing_status s on s.id = c.item_costing_status_id
          where c.item_id = i.id and s.name = 'finalized'
        ),
        'sizes', coalesce((
          select jsonb_agg(jsonb_build_object('id', sz.id::text, 'label', sl.size, 'eligible_pieces', (select max(m.eligible_pieces) from garments_erp.item_completed_matrix(i.id) m where m.item_size_list_id=sz.id)) order by sl.sort_order, sz.id)
          from garments_erp.item_size_list sz join garments_erp.size_list sl on sl.id = sz.size_list_id
          where sz.item_id = i.id
        ), '[]'::jsonb),
        'jobs', coalesce((
          select jsonb_agg(jsonb_build_object('id', j.id::text, 'label', coalesce(j.job_code, j.id::text)) order by j.id)
          from garments_erp.item_part ip
          join garments_erp.production p on p.item_part_id = ip.id
          join garments_erp.job j on j.production_id = p.id and j.latest
          join garments_erp.stage st on st.id = j.stage_id
          join garments_erp.stage_type typ on typ.id = st.stage_type_id
          where ip.item_id = i.id and lower(typ.name) = 'complete'
        ), '[]'::jsonb)
      ) order by i.style_code, i.id)
      from garments_erp.item i
      where case when p_adjustment then
        exists (select 1 from garments_erp.item_produced r where r.item_id = i.id)
      else exists (select 1 from garments_erp.costing_ready_items() ready where ready.id = i.id)
        and not exists (select 1 from garments_erp.item_produced r where r.item_id = i.id)
      end
    ), '[]'::jsonb)
  );
end;
$function$
;
CREATE OR REPLACE FUNCTION garments_erp.create_finished_stock(p_item_id bigint, p_job_id bigint, p_employee_id bigint, p_pieces jsonb, p_request_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  receipt_id bigint;
  prior garments_erp.item_produced%rowtype;
  saved_pieces jsonb;
begin
  set constraints garments_erp.check_produced_eligibility deferred;
  if not garments_access.has_screen_permission('finishedProducts', 'create') then
    raise exception 'Finished Products create access required' using errcode = '42501';
  end if;
  if p_request_id is null or jsonb_typeof(p_pieces) is distinct from 'object'
     or p_pieces = '{}'::jsonb then raise exception 'A request ID and size quantities are required'; end if;
  perform 1 from garments_erp.item where id = p_item_id for update;
  if not found then raise exception 'Manufactured item not found'; end if;
  select * into prior from garments_erp.item_produced where request_id = p_request_id;
  if found then
    select jsonb_object_agg(item_size_list_id::text, pieces) into saved_pieces
    from garments_erp.item_produced_pieces where item_produced_id = prior.id;
    if (prior.item_id, prior.completed_job_id, prior.verified_by, saved_pieces)
      is distinct from (p_item_id, p_job_id, p_employee_id, p_pieces) then
      raise exception 'Request ID already used with different stock-in details';
    end if;
    return prior.id::text;
  end if;
  if not exists (select 1 from garments_erp.employee_with_status where id = p_employee_id and is_active)
  then raise exception 'Select an active employee'; end if;
  perform p.id from garments_erp.item_part ip join garments_erp.production p on p.item_part_id = ip.id
    where ip.item_id = p_item_id order by p.id for update of p;
  if not exists (
    select 1 from garments_erp.item_part ip join garments_erp.production p on p.item_part_id = ip.id
    join garments_erp.job j on j.production_id = p.id and j.latest
    where ip.item_id = p_item_id and j.id = p_job_id
  ) or exists (
    select 1 from garments_erp.item_part ip
    where ip.item_id = p_item_id and not exists (
      select 1 from garments_erp.production p
      join garments_erp.job j on j.production_id = p.id and j.latest
      join garments_erp.stage s on s.id = j.stage_id
      join garments_erp.stage_type st on st.id = s.stage_type_id
      where p.item_part_id = ip.id and lower(st.name) = 'complete'
    )
  ) then raise exception 'Every item part must have a current completed job'; end if;

  perform z.id from garments_erp.size_list z join garments_erp.item_size_list s on s.size_list_id = z.id
    where s.item_id = p_item_id order by z.id for update of z;
  if exists (
    select 1 from jsonb_each(p_pieces) q
    left join garments_erp.item_size_list s on s.id::text = q.key and s.item_id = p_item_id
    where s.id is null or case when jsonb_typeof(q.value) = 'number' then
      q.value::numeric < 0 or q.value::numeric > 2147483647 or q.value::numeric <> trunc(q.value::numeric)
      else true end
  ) or not exists (select 1 from jsonb_each(p_pieces) q where q.value > '0'::jsonb)
  then raise exception 'Enter valid whole quantities for this item, including at least one positive quantity'; end if;

  -- Lock the exact completion evidence before checking it. One receipt consumes the lifecycle.
  perform j.id from garments_erp.job j join garments_erp.production p on p.id=j.production_id join garments_erp.item_part ip on ip.id=p.item_part_id where ip.item_id=p_item_id order by j.id for update of j;
  perform sp.id from garments_erp.stage_pieces sp join garments_erp.variant_item_per_job vj on vj.id=sp.variant_item_per_job_id join garments_erp.job j on j.id=vj.job_id join garments_erp.production p on p.id=j.production_id join garments_erp.item_part ip on ip.id=p.item_part_id where ip.item_id=p_item_id order by sp.id for update of sp;
  if exists(select 1 from jsonb_each(p_pieces) q left join (select distinct item_size_list_id,eligible_pieces from garments_erp.item_completed_matrix(p_item_id)) e on e.item_size_list_id::text=q.key where q.value::numeric>coalesce(e.eligible_pieces,0)) then raise exception 'Declared pieces exceed completed eligibility';end if;
  insert into garments_erp.item_produced (item_id, completed_job_id, verified_by, request_id)
  values (p_item_id, p_job_id, p_employee_id, p_request_id) returning id into receipt_id;
  insert into garments_erp.item_produced_pieces (item_produced_id, item_size_list_id, pieces)
  select receipt_id, q.key::bigint, q.value::numeric::integer from jsonb_each(p_pieces) q;
  update garments_erp.item set is_locked = true where id = p_item_id and not is_locked;
  set constraints all immediate;
  return receipt_id::text;
end;
$function$
;

commit;
