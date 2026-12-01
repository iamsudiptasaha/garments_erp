begin;
set local lock_timeout = '10s';

-- The part-type key makes uniqueness an actual constraint, including at
-- REPEATABLE READ. The composite FK prevents the cached key from drifting.
-- No duplicate is deleted or merged: conflicting legacy data stops rollout.
alter table garments_erp.item_part add constraint item_part_type_key unique(id,part_list_id);
alter table garments_erp.variant_item add column part_list_id bigint;
CREATE OR REPLACE FUNCTION garments_erp.guard_finished_item_child()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  old_parent bigint;
  new_parent bigint;
  parent record;
begin
  -- Adding/backfilling the constrained catalogue key changes no Item structure.
  -- All existing identity, ownership and manufactured-record guards still run.
  if tg_table_name='variant_item' and tg_op='UPDATE'
    and (to_jsonb(new)-'part_list_id') is not distinct from (to_jsonb(old)-'part_list_id')
    and exists(select 1 from garments_erp.item_part p where p.id=(to_jsonb(new)->>'item_part_id')::bigint
      and p.part_list_id=(to_jsonb(new)->>'part_list_id')::bigint)
  then return new;end if;
  if tg_op <> 'INSERT' then old_parent := (to_jsonb(old)->>tg_argv[0])::bigint; end if;
  if tg_op <> 'DELETE' then new_parent := (to_jsonb(new)->>tg_argv[0])::bigint; end if;
  for parent in
    select i.id, i.is_locked from garments_erp.item i
    where case tg_argv[0]
      when 'item_part_id' then exists (
        select 1 from garments_erp.item_part p where p.item_id = i.id and p.id in (old_parent, new_parent))
      when 'item_size_list_id' then exists (
        select 1 from garments_erp.item_size_list s where s.item_id = i.id and s.id in (old_parent, new_parent))
      else i.id in (old_parent, new_parent)
    end
    order by i.id for update
  loop
    if parent.is_locked then raise exception 'Verified manufactured item structure is immutable'; end if;
  end loop;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;

update garments_erp.variant_item vi set part_list_id=p.part_list_id
from garments_erp.item_part p where p.id=vi.item_part_id;
set constraints all immediate;
set constraints all deferred;
alter table garments_erp.variant_item alter column part_list_id set not null;
alter table garments_erp.variant_item add constraint variant_item_part_type_fk
 foreign key(item_part_id,part_list_id) references garments_erp.item_part(id,part_list_id) on update cascade;
alter table garments_erp.variant_item add constraint variant_item_unique_type
 unique(variant_id,part_list_id) deferrable initially deferred;
create function garments_erp.set_variant_part_type() returns trigger language plpgsql set search_path='' as $$
begin
 select part_list_id into new.part_list_id from garments_erp.item_part where id=new.item_part_id;
 return new;
end $$;
create trigger set_variant_part_type before insert or update on garments_erp.variant_item
 for each row execute function garments_erp.set_variant_part_type();

-- All membership/name changes and receipt snapshots serialize on their Item,
-- rather than serializing unrelated Items behind one global advisory lock.
create function garments_erp.item_structure_owners(t text,o jsonb,n jsonb)
returns bigint[] language sql stable set search_path='' as $$
 select array_agg(distinct owner order by owner) from (
 select (r->>'item_id')::bigint owner from (values(o),(n)) rows(r)
 where t in ('item_part','variant','item_produced')
 union all
 select (r->>'id')::bigint from (values(o),(n)) rows(r) where t='item'
 union all
 select p.item_id from garments_erp.item_part p
 where t='variant_item' and p.id in ((o->>'item_part_id')::bigint,(n->>'item_part_id')::bigint)
 union all
 select v.item_id from garments_erp.variant v
 where t='variant_item' and v.id in ((o->>'variant_id')::bigint,(n->>'variant_id')::bigint)
 ) owners where owner is not null;
$$;
create function garments_erp.lock_item_structure() returns trigger language plpgsql set search_path='' as $$
declare owners bigint[];
begin
 owners:=garments_erp.item_structure_owners(tg_table_name,to_jsonb(old),to_jsonb(new));
 perform id from garments_erp.item
 where id=any(owners)
 order by id for update;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger a00_lock_item_structure before insert or update or delete on garments_erp.variant
 for each row execute function garments_erp.lock_item_structure();
create trigger a00_lock_item_structure before insert or update or delete on garments_erp.item_part
 for each row execute function garments_erp.lock_item_structure();
create trigger a00_lock_item_structure before insert or update or delete on garments_erp.variant_item
 for each row execute function garments_erp.lock_item_structure();
create trigger a00_lock_item_structure before insert on garments_erp.item_produced
 for each row execute function garments_erp.lock_item_structure();
create or replace function garments_erp.check_item_variant_ownership() returns trigger language plpgsql set search_path='' as $$
declare owners bigint[];
begin
 owners:=garments_erp.item_structure_owners(tg_table_name,to_jsonb(old),to_jsonb(new));
 if exists(select 1 from garments_erp.item_part p
 left join garments_erp.variant_item vi on vi.item_part_id=p.id
 left join garments_erp.variant v on v.id=vi.variant_id
 where p.item_id=any(owners)
 group by p.id,p.item_id having count(vi.id)<>1 or bool_or(v.item_id<>p.item_id))
 then raise exception 'Each production part requires exactly one variant owned by the same Item';end if;
 return null;
end $$;
create index variant_owned_item on garments_erp.variant(item_id);
create index item_part_owned_item on garments_erp.item_part(item_id);

-- Measured Item-save bottleneck: avoid unrelated Fabric graph validation for
-- each Item row, retaining its requirement/brand check and all Fabric paths.
CREATE OR REPLACE FUNCTION garments_erp.check_lab_dip_traceability()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare owners bigint[];affected_program bigint; j jsonb:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
 -- Item structure can only affect requirement ownership/brand compatibility,
 -- not program editions, batches or reuse cycles. Retain those existing full
 -- checks for every Fabric mutation; scope Item mutations to both old/new owners.
 if tg_table_name in ('item','item_part','variant_item') then
  owners:=garments_erp.item_structure_owners(tg_table_name,to_jsonb(old),to_jsonb(new));
  if exists(select 1 from garments_erp.item_part_fabric f
   join garments_erp.variant_item vi on vi.id=f.variant_item_id
   join garments_erp.item_part ip on ip.id=vi.item_part_id
   join garments_erp.item it on it.id=ip.item_id
   join garments_erp.lab_dip l on l.id=f.lab_dip_id
   join garments_erp.color_map_by_brand cm on cm.id=l.color_map_by_brand_id
   where ip.item_id=any(owners) and it.brand_id is distinct from cm.brand_list_id)
  then raise exception 'Selected fabric requirement lab dip must match the item brand';end if;
  return null;
 end if;
 -- Scope the high-volume program/group/item path. Other ownership changes keep
 -- the existing complete-graph checks. Global locking is intentionally retained.
 if tg_table_name='dyeing_program' then affected_program:=(j->>'id')::bigint;
 elsif tg_table_name in ('dyeing_program_lab_dip','dyeing_program_item') then affected_program:=(j->>'dyeing_program_id')::bigint;end if;
 if tg_op='UPDATE' and tg_table_name='dyeing_program_item' then
  if old.dyeing_program_id is distinct from new.dyeing_program_id then affected_program:=null;end if;
 end if;

 if exists(select 1 from garments_erp.dyeing_program_lab_dip where affected_program is null or dyeing_program_id=affected_program group by dyeing_program_id having count(*)>6) then raise exception 'A dyeing program permits at most six edition groups' using errcode='23514';end if;
 if exists(select 1 from garments_erp.dyed_fabric_item d left join garments_erp.batch_no_lab_dip_version_map b on b.dyed_fabric_item_id=d.id where b.id is null and (affected_program is null or exists(select 1 from garments_erp.dyeing_program_item i where i.id=d.dyeing_program_item_id and i.dyeing_program_id=affected_program))) then raise exception 'Every dyed-fabric item requires one batch mapping';end if;
 if exists(select 1 from garments_erp.batch_no_lab_dip_version_map b
  join garments_erp.dyed_fabric_item d on d.id=b.dyed_fabric_item_id
  join garments_erp.dyeing_program_item i on i.id=d.dyeing_program_item_id
  join garments_erp.dyeing_program_lab_dip g on g.id=i.dyeing_program_lab_dip_id
  where (affected_program is null or g.dyeing_program_id=affected_program) and g.lab_dip_version_id<>b.lab_dip_version_id)
 then raise exception 'Batch and originating program must reference the same lab-dip version';end if;
 if exists(select 1 from garments_erp.dyeing_program_lab_dip g
  join garments_erp.dyeing_program p on p.id=g.dyeing_program_id
  join garments_erp.lab_dip l on l.id=g.lab_dip_id where (affected_program is null or p.id=affected_program) and p.dyer_id is distinct from l.dyer_id)
 then raise exception 'Lab-dip dyer must match the program dyer';end if;
 if exists(select 1 from garments_erp.dyeing_program_lab_dip g
  join garments_erp.batch_no_lab_dip_version_map b on b.id=g.batch_no
  join garments_erp.lab_dip_version v on v.id=b.lab_dip_version_id where (affected_program is null or g.dyeing_program_id=affected_program) and v.lab_dip_id<>g.lab_dip_id)
 then raise exception 'Previous batch must use the same lab-dip edition';end if;
 if exists(select 1 from garments_erp.dyeing_program_lab_dip g
  join garments_erp.batch_no_lab_dip_version_map b on b.id=g.batch_no
  join garments_erp.dyed_fabric_item d on d.id=b.dyed_fabric_item_id
  join garments_erp.dyeing_program_item i on i.id=d.dyeing_program_item_id where (affected_program is null or g.dyeing_program_id=affected_program) and i.dyeing_program_id=g.dyeing_program_id)
 then raise exception 'A program cannot use its own output as a previous batch';end if;
 if exists(select 1 from garments_erp.item_part_fabric f
  join garments_erp.variant_item vi on vi.id=f.variant_item_id
  join garments_erp.item_part ip on ip.id=vi.item_part_id
  join garments_erp.item it on it.id=ip.item_id
  join garments_erp.lab_dip l on l.id=f.lab_dip_id
  join garments_erp.color_map_by_brand cm on cm.id=l.color_map_by_brand_id
  where affected_program is null and it.brand_id is distinct from cm.brand_list_id)
 then raise exception 'Selected fabric requirement lab dip must match the item brand';end if;
 if exists(select 1 from garments_erp.dyeing_program p where p.dyeing_program_status_id is distinct from 1
  and (affected_program is null or p.id=affected_program)
  and (not exists(select 1 from garments_erp.dyeing_program_lab_dip g where g.dyeing_program_id=p.id)
   or exists(select 1 from garments_erp.dyeing_program_lab_dip g where g.dyeing_program_id=p.id
    and not exists(select 1 from garments_erp.dyeing_program_item i where i.dyeing_program_lab_dip_id=g.id))))
 then raise exception 'Final programs require a fabric item in every edition group' using errcode='23514';end if;
 if exists(with recursive reuse as (
   select g.dyeing_program_id origin,g.lab_dip_id,g.source_dyeing_program_id source,array[g.dyeing_program_id] path,false cycle
   from garments_erp.dyeing_program_lab_dip g where g.source_dyeing_program_id is not null and (affected_program is null or g.dyeing_program_id=affected_program)
   union all select r.origin,r.lab_dip_id,g.source_dyeing_program_id,r.path||r.source,r.source=any(r.path)
   from reuse r join garments_erp.dyeing_program_lab_dip g on g.dyeing_program_id=r.source and g.lab_dip_id=r.lab_dip_id where not r.cycle
  ) select 1 from reuse where cycle)
 then raise exception 'Previous Program reuse cannot contain a cycle' using errcode='23514';end if;
 return null;
end $function$;

-- Empty Item-owned Variants are editable, but contribute zero eligibility for
-- every Item size. A left join retains the empty Variant in the shared matrix.
create or replace function garments_erp.item_completed_matrix(p_item bigint)
returns table(variant_item_id bigint,variant_id bigint,item_part_id bigint,item_size_list_id bigint,job_id bigint,completed_pieces numeric,eligible_pieces numeric)
language sql stable set search_path='' as $$
 select x.*,min(x.completed_pieces) over(partition by x.item_size_list_id) eligible_pieces from (
 select vi.id,v.id,ip.id,sz.id,j.id,
 case when lower(typ.name)='complete' then coalesce(sp.pieces_stock_in,0) else 0 end / v.share_weight as completed_pieces
 from garments_erp.variant v
 join garments_erp.item_size_list sz on sz.item_id=v.item_id
 left join garments_erp.variant_item vi on vi.variant_id=v.id
 left join garments_erp.item_part ip on ip.id=vi.item_part_id and ip.item_id=v.item_id
 left join garments_erp.production p on p.item_part_id=ip.id
 left join garments_erp.job j on j.production_id=p.id and j.latest
 left join garments_erp.stage st on st.id=j.stage_id
 left join garments_erp.stage_type typ on typ.id=st.stage_type_id
 left join garments_erp.variant_item_per_job vj on vj.job_id=j.id and vj.variant_item_id=vi.id
 left join garments_erp.stage_pieces sp on sp.variant_item_per_job_id=vj.id and sp.item_size_list_id=sz.id
 where v.item_id=p_item
 ) x(variant_item_id,variant_id,item_part_id,item_size_list_id,job_id,completed_pieces);
$$;

create or replace function garments_erp.costing_ready_items()
returns table (id bigint, label text)
language sql stable set search_path = ''
as $$
  select i.id, i.style_code
  from garments_erp.item i
  where exists (select 1 from garments_erp.item_completed_matrix(i.id) m where m.eligible_pieces > 0)
    and not exists (
      select 1 from garments_erp.item_part ip where ip.item_id = i.id
      and not exists (
        select 1 from garments_erp.production p
        join garments_erp.job j on j.production_id = p.id and j.latest
        join garments_erp.stage st on st.id = j.stage_id
        join garments_erp.stage_type typ on typ.id = st.stage_type_id
        where p.item_part_id = ip.id and lower(typ.name) = 'complete'
      )
    );
$$;


-- Historic prices are append-only, whether or not they have been billed.
-- Existing billed-price guards and legacy unknown costing references remain.
create trigger immutable_price_version before update or delete on garments_erp.item_in_store_price
 for each row execute function garments_erp.reject_finished_edit();

-- Guarded production commands already lock the Item. Apply that same boundary
-- to trusted direct evidence writes, so concurrent receipts cannot inspect a
-- half-edited Job/stage quantity. No quantity or stage rule changes here.
create function garments_erp.lock_item_completion_evidence() returns trigger language plpgsql set search_path='' as $$
declare owners bigint[];
begin
 if tg_table_name='production' then
  select array_agg(distinct ip.item_id) into owners from garments_erp.item_part ip
  where ip.id in ((to_jsonb(old)->>'item_part_id')::bigint,(to_jsonb(new)->>'item_part_id')::bigint);
 elsif tg_table_name='job' then
  select array_agg(distinct ip.item_id) into owners from garments_erp.production p join garments_erp.item_part ip on ip.id=p.item_part_id
  where p.id in ((to_jsonb(old)->>'production_id')::bigint,(to_jsonb(new)->>'production_id')::bigint);
 elsif tg_table_name='variant_item_per_job' then
  select array_agg(distinct ip.item_id) into owners from garments_erp.job j join garments_erp.production p on p.id=j.production_id join garments_erp.item_part ip on ip.id=p.item_part_id
  where j.id in ((to_jsonb(old)->>'job_id')::bigint,(to_jsonb(new)->>'job_id')::bigint);
 else
  select array_agg(distinct ip.item_id) into owners from garments_erp.variant_item_per_job vj join garments_erp.job j on j.id=vj.job_id join garments_erp.production p on p.id=j.production_id join garments_erp.item_part ip on ip.id=p.item_part_id
  where vj.id in ((to_jsonb(old)->>'variant_item_per_job_id')::bigint,(to_jsonb(new)->>'variant_item_per_job_id')::bigint);
 end if;
 perform id from garments_erp.item where id=any(owners) order by id for update;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger a00_lock_completion before insert or update or delete on garments_erp.production for each row execute function garments_erp.lock_item_completion_evidence();
create trigger a00_lock_completion before insert or update or delete on garments_erp.job for each row execute function garments_erp.lock_item_completion_evidence();
create trigger a00_lock_completion before insert or update or delete on garments_erp.variant_item_per_job for each row execute function garments_erp.lock_item_completion_evidence();
create trigger a00_lock_completion before insert or update or delete on garments_erp.stage_pieces for each row execute function garments_erp.lock_item_completion_evidence();
revoke all on function garments_erp.lock_item_completion_evidence() from public,anon,authenticated,service_role;

-- Finalization must validate the same authoritative evidence as new drafts and
-- receipts. Direct DML cannot bypass this finalization guard.
create function garments_erp.check_costing_completion() returns trigger language plpgsql set search_path='' as $$
declare accepted numeric;
begin
 if exists(select 1 from garments_erp.item_costing_status where id=new.item_costing_status_id and name='finalized')
 and (tg_op='INSERT' or new.item_costing_status_id is distinct from old.item_costing_status_id) then
  perform id from garments_erp.item where id=new.item_id for update;
  select sum(eligible_pieces) into accepted from
   (select distinct item_size_list_id,eligible_pieces from garments_erp.item_completed_matrix(new.item_id)) e;
  if coalesce(accepted,0)<=0 or new.completed_units is distinct from accepted
   or not exists(select 1 from garments_erp.costing_ready_items() where id=new.item_id)
  then raise exception 'Completion changed. Save draft, review the refreshed completed pieces and unit cost, then finalize.';end if;
 end if;
 return new;
end $$;
create trigger a00_check_costing_completion before insert or update on garments_erp.item_costing
 for each row execute function garments_erp.check_costing_completion();
revoke all on function garments_erp.set_variant_part_type(),
 garments_erp.item_structure_owners(text,jsonb,jsonb),garments_erp.lock_item_structure(),
 garments_erp.check_costing_completion() from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION garments_erp.save_production_setup(p_resource text, p_root jsonb, p_action text, p_changes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare contract jsonb:=garments_erp.production_setup_contract();root_table text;root_id text:=p_root->>'id';original_id text:=p_root->>'id';t text;rid text;vals jsonb;actual jsonb;oldrow jsonb;fields jsonb;c jsonb;entry record;mapped jsonb:='{}';created_id text;cols text;sels text;assignments text;deleting boolean;
begin
 set constraints all deferred;
 if p_action is null or p_action not in ('create','edit') or not contract ? p_resource or jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 500 or pg_column_size(p_changes)>1000000 then raise exception 'Invalid Production setup command';end if;
 if not garments_access.has_screen_permission(p_resource,p_action) then raise exception 'Production setup permission required' using errcode='42501';end if;
 if p_resource='productionDesigns' then raise exception 'Edit variants within their owning Item';end if;
 root_table:=case when p_resource='productionItems' then 'item' else (select jsonb_object_keys(contract->p_resource) limit 1) end;
 if p_root->>'table' is distinct from root_table or root_id is null then raise exception 'Invalid setup root';end if;
 if p_action='edit' then
  if root_id!~'^[0-9]+$' then raise exception 'Invalid identity';end if;
  execute format('select garments_erp.fabric_json(%L,to_jsonb(x)) from garments_erp.%I x where id=$1::bigint for update',root_table,root_table) into actual using root_id;
  if actual is null or actual is distinct from p_root->'before' then raise exception 'Setup changed. Reload before saving.' using errcode='40001';end if;
 elsif root_id!~'^[0-9a-f-]{36}$' then raise exception 'New records require a temporary identity';end if;
 foreach deleting in array array[false,true] loop
 for c in select value from jsonb_array_elements(p_changes) with ordinality x(value,n) where (value->'values'='null'::jsonb)=deleting order by case when deleting then -n else n end loop
  t:=c->>'table';rid:=c->>'id';vals:=c->'values';oldrow:=c->'before';fields:=contract->p_resource->t;
  if fields is null or rid is null or not c ?& array['table','id','before','values'] then raise exception 'Row outside setup contract';end if;
  if not deleting then
   if jsonb_typeof(vals) is distinct from 'object' or vals='{}' or exists(select 1 from jsonb_object_keys(vals) k where not fields ? k) then raise exception 'Field outside setup contract';end if;
   for entry in select key,value from jsonb_each_text(vals) loop
    if mapped ? entry.value then vals:=jsonb_set(vals,array[entry.key],mapped->entry.value);end if;
   end loop;
   if t='item_cut_ratio' and ((vals->>'pieces')::numeric<0 or (vals->>'pieces')::numeric<>trunc((vals->>'pieces')::numeric) or (vals->>'pieces')::numeric>9007199254740991) then raise exception 'Enter whole non-negative planned pieces';end if;
  end if;
  if oldrow<>'null'::jsonb then
   if rid!~'^[0-9]+$' then raise exception 'Invalid existing identity';end if;
   execute format('select garments_erp.fabric_json(%L,to_jsonb(x)) from garments_erp.%I x where id=$1::bigint for update',t,t) into actual using rid;
   if actual is null or actual is distinct from oldrow then raise exception 'Linked setup changed. Reload before saving.' using errcode='40001';end if;
   if not coalesce(garments_erp.production_row_owned(t,actual,root_table,root_id),false) then raise exception 'Row belongs to another item';end if;
   if deleting then
    if t=root_table then raise exception 'Cannot delete setup root here';end if;
    execute format('delete from garments_erp.%I where id=$1::bigint',t) using rid;
   else
    if not coalesce(garments_erp.production_row_owned(t,actual||vals,root_table,root_id),false) then raise exception 'Cannot reparent setup rows';end if;
    select string_agg(format('%I=v.%I',key,key),',') into assignments from jsonb_object_keys(vals) key;
    execute format('update garments_erp.%I x set %s from jsonb_populate_record(null::garments_erp.%I,$1) v where x.id=$2::bigint',t,assignments,t) using vals,rid;
   end if;
  else
   if deleting or rid!~'^[0-9a-f-]{36}$' or mapped ? rid then raise exception 'Invalid temporary identity';end if;
   if not coalesce(garments_erp.production_row_owned(t,vals||jsonb_build_object('id',rid),root_table,case when t=root_table then original_id else root_id end),false) then raise exception 'New row outside item';end if;
   select string_agg(format('%I',key),','),string_agg(format('v.%I',key),',') into cols,sels from jsonb_object_keys(vals) key;
   execute format('insert into garments_erp.%I (%s) select %s from jsonb_populate_record(null::garments_erp.%I,$1) v returning id::text',t,cols,sels,t) into created_id using vals;
   mapped:=mapped||jsonb_build_object(rid,created_id);if t=root_table then root_id:=created_id;end if;
  end if;
 end loop;
 end loop;
 if p_action='create' and not mapped ? original_id then raise exception 'Missing new root';end if;
 set constraints all immediate;
 insert into garments_access.app_activity_log(actor_user_id,app_resource_id,action,target_type,target_id,details) values(auth.uid(),(select id from garments_access.app_resource where key=p_resource),'Saved '||p_action||' document',root_table,root_id,jsonb_build_object('screen',p_resource,'changed_rows',jsonb_array_length(p_changes)));
 return garments_erp.production_workspace() || jsonb_build_object('_saved_id', root_id);
end $function$
;

create or replace function public.erp_item_costing_save(
  p_id bigint, p_updated_at timestamptz, p_lines jsonb, p_finalize boolean
) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  costing garments_erp.item_costing%rowtype;
  entry record;
  updated_count integer;
  amount numeric;
  next_amount numeric;
  peripheral record;
  accepted numeric;
begin
  if not garments_access.has_screen_permission('finishedProducts', 'create') then
    raise exception 'Finished Products create access required' using errcode = '42501';
  end if;
  perform i.id from garments_erp.item i join garments_erp.item_costing c on c.item_id=i.id where c.id=p_id for update of i;
  select * into strict costing from garments_erp.item_costing where id = p_id for update;
  if costing.updated_at is distinct from p_updated_at or not exists (
    select 1 from garments_erp.item_costing_status where id = costing.item_costing_status_id and name = 'draft'
  ) then raise exception 'Costing changed. Reload before saving.'; end if;

  select sum(eligible_pieces) into accepted from
    (select distinct item_size_list_id,eligible_pieces from garments_erp.item_completed_matrix(costing.item_id)) e;
  if p_finalize and (coalesce(accepted,0)<=0 or costing.completed_units is distinct from accepted
    or not exists(select 1 from garments_erp.costing_ready_items() where id=costing.item_id)) then
    raise exception 'Completion changed. Save draft, review the refreshed completed pieces and unit cost, then finalize.';
  end if;
  if not p_finalize then
    update garments_erp.item_costing set completed_units=coalesce(accepted,0) where id=p_id;
  end if;

  if jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'Expected costing lines'; end if;
  if (select count(distinct x.id) from jsonb_to_recordset(p_lines) x(id bigint)) <>
     (select count(*) from garments_erp.item_costing_item where item_costing_id = p_id)
     or jsonb_array_length(p_lines) <> (select count(*) from garments_erp.item_costing_item where item_costing_id = p_id)
  then raise exception 'Expected each costing line exactly once'; end if;

  for entry in select * from jsonb_to_recordset(p_lines) x(id bigint, approved_quantity numeric, approved_rate numeric)
  loop
    if entry.approved_quantity <> trunc(entry.approved_quantity) then raise exception 'Enter whole approved pieces'; end if;
    update garments_erp.item_costing_item line
      set approved_quantity = entry.approved_quantity, approved_rate = entry.approved_rate,
          approved_amount = entry.approved_quantity * entry.approved_rate
      where line.id = entry.id and line.item_costing_id = p_id;
    get diagnostics updated_count = row_count;
    if updated_count <> 1 then raise exception 'Costing line is outside this version'; end if;
  end loop;

  select coalesce(sum(approved_amount), 0) into amount
    from garments_erp.item_costing_item where item_costing_id = p_id and item_costing_peripherals_type_id is null;
  for peripheral in
    select line.id, line.approved_rate, t.type
    from garments_erp.item_costing_item line
    join garments_erp.item_costing_peripherals_type t on t.id = line.item_costing_peripherals_type_id
    where line.item_costing_id = p_id
    order by array_position(array['overhead','rejection','discount','profit'], t.type)
  loop
    next_amount := case when peripheral.type = 'discount' then amount * (1 - peripheral.approved_rate / 100)
      else amount / (1 - peripheral.approved_rate / 100) end;
    update garments_erp.item_costing_item
    set approved_amount = next_amount - amount where id = peripheral.id;
    amount := next_amount;
  end loop;

  if p_finalize then
    update garments_erp.item_costing_item line set
      reference_amount = issue.quantity * receipt.billed_price,
      reference_rate = issue.quantity * receipt.billed_price / nullif(costing.completed_units, 0)
    from garments_erp.raw_material_check_out issue
    join garments_erp.raw_material_check_in receipt on receipt.id = issue.raw_material_check_in_id
    where line.item_costing_id = p_id and line.raw_material_check_out_id = issue.id;

    update garments_erp.item_costing
      set item_costing_status_id = (select id from garments_erp.item_costing_status where name = 'finalized')
      where id = p_id;
  else
    update garments_erp.item_costing set updated_at = clock_timestamp() where id = p_id;
  end if;
  return p_id::text;
end;
$$;

commit;
