begin;
set local lock_timeout='10s';
-- Fail rather than infer ambiguous ownership or split protected production history.
do $$ begin
 if exists(select 1 from garments_erp.variant v left join garments_erp.variant_item vi on vi.variant_id=v.id left join garments_erp.item_part p on p.id=vi.item_part_id group by v.id having count(distinct p.item_id)<>1)
 or exists(select 1 from garments_erp.item_part p left join garments_erp.variant_item vi on vi.item_part_id=p.id group by p.id having count(vi.id)<>1)
 or exists(select 1 from garments_erp.item_part where parent_item_part_id is not null)
 then raise exception 'Resolve orphan/shared variants, nonexclusive parts or production parents before migrating';end if;
end $$;
alter table garments_erp.variant add column item_id bigint references garments_erp.item(id);
update garments_erp.variant v set item_id=p.item_id from garments_erp.variant_item vi join garments_erp.item_part p on p.id=vi.item_part_id where vi.variant_id=v.id;
alter table garments_erp.variant alter column item_id set not null;
alter table garments_erp.variant add constraint variant_nonblank_name check(variant_name is not null and btrim(variant_name)<>'');
create unique index variant_item_name on garments_erp.variant(item_id,btrim(variant_name));
alter table garments_erp.variant_item add constraint variant_item_exclusive_part unique(item_part_id) deferrable initially deferred;
-- A production identity cannot be moved to a different variant or catalogue part.
create function garments_erp.guard_variant_part_identity() returns trigger language plpgsql set search_path='' as $$
declare part bigint;
begin
 if tg_op='UPDATE' and (new.item_part_id,new.variant_id) is not distinct from (old.item_part_id,old.variant_id) then return new;end if;
 part:=old.item_part_id;
 perform i.id from garments_erp.item i join garments_erp.item_part p on p.item_id=i.id where p.id=part for update of i;
 if exists(select 1 from garments_erp.production p where p.item_part_id=part)
 or exists(select 1 from garments_erp.raw_material_check_out where variant_item_id=old.id)
 or exists(select 1 from garments_erp.item_part_fabric f join garments_erp.fabric_plan_dyeing_link l on l.item_part_fabric_id=f.id where f.variant_item_id=old.id)
 then raise exception 'A used variant-part association cannot change identity or be removed';end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger guard_variant_part_identity before update of item_part_id,variant_id or delete on garments_erp.variant_item for each row execute function garments_erp.guard_variant_part_identity();
create function garments_erp.guard_production_part_identity() returns trigger language plpgsql set search_path='' as $$
begin
 if (new.item_id,new.part_list_id) is distinct from (old.item_id,old.part_list_id) then
  perform id from garments_erp.item where id=old.item_id for update;
  if exists(select 1 from garments_erp.production where item_part_id=old.id) then raise exception 'A production Item Part cannot change its owning Item or part type';end if;
 end if;
 return new;
end $$;
create trigger guard_production_part_identity before update of item_id,part_list_id on garments_erp.item_part for each row execute function garments_erp.guard_production_part_identity();
revoke all on function garments_erp.guard_variant_part_identity(),garments_erp.guard_production_part_identity() from public,anon,authenticated;
create function garments_erp.check_item_variant_ownership() returns trigger language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(741208532);
 if exists(select 1 from garments_erp.item_part p left join garments_erp.variant_item vi on vi.item_part_id=p.id left join garments_erp.variant v on v.id=vi.variant_id group by p.id,p.item_id having count(vi.id)<>1 or bool_or(v.item_id<>p.item_id)) then raise exception 'Each production part requires exactly one variant owned by the same Item';end if;
 return null;
end $$;
create constraint trigger check_item_variant_ownership after insert or update or delete on garments_erp.variant_item deferrable initially deferred for each row execute function garments_erp.check_item_variant_ownership();
create constraint trigger check_item_variant_ownership after insert or update or delete on garments_erp.item_part deferrable initially deferred for each row execute function garments_erp.check_item_variant_ownership();
create constraint trigger check_item_variant_ownership after insert or update or delete on garments_erp.variant deferrable initially deferred for each row execute function garments_erp.check_item_variant_ownership();
create function garments_erp.guard_owned_variant() returns trigger language plpgsql set search_path='' as $$
declare owner bigint;
begin
 if tg_op='UPDATE' and (new.item_id,new.share_weight) is not distinct from (old.item_id,old.share_weight) then return new;end if;
 owner:=case when tg_op='DELETE' then old.item_id else new.item_id end;
 perform id from garments_erp.item where id=owner for update;
 if exists(select 1 from garments_erp.item where id=owner and is_locked) then raise exception 'Verified Item variant structure is immutable';end if;
 if tg_op='UPDATE' and exists(select 1 from garments_erp.variant_item vi join garments_erp.production p on p.item_part_id=vi.item_part_id where vi.variant_id=old.id) then raise exception 'Production variant ownership is immutable';end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger guard_finished_variant before insert or update or delete on garments_erp.variant for each row execute function garments_erp.guard_owned_variant();
revoke all on function garments_erp.guard_owned_variant() from public,anon,authenticated;
CREATE OR REPLACE FUNCTION garments_erp.production_setup_contract()
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select '{"productionItems": {"item": ["style_code", "brand_id", "story", "season", "product_type_list_id", "product_description", "base_price", "batch_number"], "variant": ["item_id", "variant_name", "share_weight"], "item_part": ["item_id", "part_list_id"], "item_size_list": ["item_id", "size_list_id"], "item_cut_ratio": ["item_size_list_id", "pieces"], "variant_item": ["item_part_id", "variant_id"], "item_part_fabric": ["variant_item_id", "fabric_type_id", "sub_part_list_id", "sub_part_name", "lab_dip_id", "consumption_per_piece_kg", "item_part_fabric_status_id"], "production_checklist": ["item_id", "fpt_gpt_status_id", "photoshoot_sample_status_id", "shipment_sample_status_id", "techpack_aqcuired_status_id", "ordersheet_acquired_status_id"]}, "productionWorkers": {"job_worker": ["contacts_id", "contact_purpose_id"]}, "productionDesigns": {"variant": ["item_id", "variant_name", "share_weight"]}, "productionStages": {"stage": ["name", "abbr", "sort_order", "stage_type_id", "track_pieces", "pp_stage"]}, "productionStageTypes": {"stage_type": ["name"]}, "productionPartTypes": {"part_list": ["part"]}, "productionSizes": {"size_list": ["size", "sort_order"]}, "productionProductTypes": {"product_type_list": ["product_type", "gender_id"]}, "productionStatuses": {"item_status_list": ["status"]}, "productionFlags": {"flags_list": ["name"]}, "productionGenders": {"gender": ["name"]}}'::jsonb
$function$
;
CREATE OR REPLACE FUNCTION garments_erp.production_row_owned(t text, r jsonb, root_table text, root_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
 if t=root_table then return r->>'id'=root_id;end if;
 if root_table<>'item' then return false;end if;
 if t in ('variant','item_part','item_size_list','production_checklist') then return r->>'item_id'=root_id;end if;
 if t='item_cut_ratio' then return exists(select 1 from garments_erp.item_size_list s where s.id::text=r->>'item_size_list_id' and s.item_id::text=root_id);end if;
 if t='variant_item' then return exists(select 1 from garments_erp.item_part p where p.id::text=r->>'item_part_id' and p.item_id::text=root_id);end if;
 if t='item_part_fabric' then return exists(select 1 from garments_erp.variant_item v
  join garments_erp.item_part p on p.id=v.item_part_id where v.id::text=r->>'variant_item_id' and p.item_id::text=root_id);end if;
 return false;
end $function$
;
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
 perform pg_catalog.pg_advisory_xact_lock(741208532);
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
CREATE OR REPLACE FUNCTION garments_erp.move_production(p_payload jsonb, p_proof uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare action text:=p_payload->>'action'; pid bigint; source garments_erp.job; dest bigint;
 target_stage garments_erp.stage; current_stage garments_erp.stage; verifier bigint; expected_visit bigint; actual_visit bigint; quantities jsonb; expected_count integer;
 path bigint[]; part bigint; handoff_source bigint; owning_item bigint;
 operation text:=case when action='start' then 'create' else 'edit' end;
begin
 select ip.item_id into owning_item from garments_erp.item_part ip where ip.id=case when action='start' then (p_payload->>'item_part_id')::bigint else (select item_part_id from garments_erp.production where id=(p_payload->>'production_id')::bigint) end;
 perform owner.id from garments_erp.item owner where owner.id=owning_item for update;
 -- A previous command in the same transaction may have flushed constraints.
 -- Allow the atomic switch to pass through zero current jobs, then validate
 -- again before returning from this guarded command.
 set constraints all deferred;
 if p_payload is null or jsonb_typeof(p_payload)<>'object' or pg_column_size(p_payload)>1000000
   or action is null or action not in ('start','advance','rectify') or exists(select 1 from jsonb_object_keys(p_payload) k
     where not k=any(array['action','production_id','item_part_id','from_job_id','to_job_id','to_stage_id','start_date','due_date','job_worker_id','item_status_list_id','reason','verified_by','expected_transition_id','pieces']))
   then raise exception 'Invalid production command';end if;
 if not garments_access.has_screen_permission('productionJobs',operation)
   then raise exception 'Production write access required' using errcode='42501';end if;
 -- The selected employee is a recorded MVP attribution, not a password proof.
 -- Portal session/role authorization remains mandatory and supplies the actor.
 if p_proof is not null then raise exception 'Password proofs are no longer used for Production';end if;
 verifier := (p_payload->>'verified_by')::bigint;
 if verifier is null or not exists(select 1 from garments_erp.employee_with_status where id=verifier and is_active)
   then raise exception 'Select an active employee';end if;
 quantities := coalesce(p_payload->'pieces','[]'::jsonb);
 if jsonb_typeof(quantities)<>'array' or jsonb_array_length(quantities)>10000
   then raise exception 'Invalid handover quantities';end if;
 if action='start' then
  if jsonb_array_length(quantities)<>0 then raise exception 'Starting production does not submit output';end if;
  part:=(p_payload->>'item_part_id')::bigint;
  perform 1 from garments_erp.item_part where id=part for update;
  if not found then raise exception 'Select an existing item part';end if;
  insert into garments_erp.production(item_part_id) values(part) returning id into pid;
  insert into garments_erp.task_board_data(production_id) values(pid);
  select * into target_stage from garments_erp.stage order by sort_order limit 1;
  if target_stage.id is null or (p_payload->>'to_stage_id')::bigint is distinct from target_stage.id
    then raise exception 'Production must start at the first stage';end if;
 else
  pid:=(p_payload->>'production_id')::bigint;
  select item_part_id into part from garments_erp.production where id=pid for update;
  if not found then raise exception 'Production does not exist';end if;
  select * into source from garments_erp.job where production_id=pid and latest for update;
  if source.id is null or source.id is distinct from (p_payload->>'from_job_id')::bigint
    then raise exception 'Current job changed. Reload before moving production.' using errcode='40001';end if;
  -- Current job plus latest transition identifies a visit, even after Rectify
  -- reopens an original job. Replaying an old visit cannot hand it over twice.
  select coalesce(max(id),0) into actual_visit from garments_erp.job_transition_log where production_id=pid;
  expected_visit:=(p_payload->>'expected_transition_id')::bigint;
  if expected_visit is null or expected_visit<>actual_visit
    then raise exception 'Current visit changed. Reload before handing over.' using errcode='40001';end if;
  path:=garments_erp.production_path(pid);
  select * into current_stage from garments_erp.stage where id=source.stage_id;
  if current_stage.track_pieces and not current_stage.pp_stage then
   -- Every current part variant x Item size must be submitted exactly once.
   select ip.item_id into owning_item from garments_erp.item_part ip where ip.id=part;
   select count(*) into expected_count from garments_erp.variant_item vi
    cross join garments_erp.item_size_list sz where vi.item_part_id=part and sz.item_id=owning_item;
   if expected_count=0 or jsonb_array_length(quantities)<>expected_count then
    raise exception 'Fill pieces for every variant and size before handover';end if;
   if exists(select 1 from jsonb_array_elements(quantities) q
    where jsonb_typeof(q)<>'object' or (select count(*) from jsonb_object_keys(q))<>3
     or not q ?& array['variant_item_id','item_size_list_id','pieces_stock_out']
     or jsonb_typeof(q->'pieces_stock_out') is distinct from 'number'
     or (q->>'pieces_stock_out')::numeric<0
     or (q->>'pieces_stock_out')::numeric<>trunc((q->>'pieces_stock_out')::numeric)
     or (q->>'pieces_stock_out')::numeric>= 'Infinity'::numeric
     or not exists(select 1 from garments_erp.variant_item vi
      join garments_erp.variant_item_per_job vj on vj.variant_item_id=vi.id and vj.job_id=source.id
      join garments_erp.item_size_list sz on sz.id=(q->>'item_size_list_id')::bigint and sz.item_id=owning_item
      join garments_erp.stage_pieces sp on sp.variant_item_per_job_id=vj.id and sp.item_size_list_id=sz.id
      where vi.id=(q->>'variant_item_id')::bigint and vi.item_part_id=part))
    or (select count(distinct ((q->>'variant_item_id')::bigint,(q->>'item_size_list_id')::bigint)) from jsonb_array_elements(quantities) q)<>expected_count
    then raise exception 'Fill valid whole pieces once for every linked variant and size';end if;
   update garments_erp.stage_pieces sp set pieces_stock_out=(q->>'pieces_stock_out')::numeric
    from jsonb_array_elements(quantities) q, garments_erp.variant_item_per_job vj
    where vj.job_id=source.id and vj.variant_item_id=(q->>'variant_item_id')::bigint
     and sp.variant_item_per_job_id=vj.id and sp.item_size_list_id=(q->>'item_size_list_id')::bigint;
  elsif jsonb_array_length(quantities)<>0 then
   raise exception 'This stage does not track pieces';
  end if;
  if action='rectify' then
   dest:=(p_payload->>'to_job_id')::bigint;
   if dest is null or dest=source.id or not dest=any(path)
     then raise exception 'Select an earlier job on the current path';end if;
   if nullif(btrim(p_payload->>'reason'),'') is null then raise exception 'Rectification requires a reason';end if;
   update garments_erp.job set latest=false where id=source.id;
   update garments_erp.job set latest=true,complete_date=null where id=dest and production_id=pid;
  else
   select * into target_stage from garments_erp.stage where id=(p_payload->>'to_stage_id')::bigint and sort_order>current_stage.sort_order;
   if target_stage.id is null or target_stage.id is distinct from (p_payload->>'to_stage_id')::bigint
     then raise exception 'Select a later stage';end if;
   update garments_erp.job set latest=false,complete_date=coalesce(complete_date,current_date) where id=source.id;
  end if;
 end if;
 if action in ('start','advance') then
  insert into garments_erp.job(production_id,stage_id,job_code,start_date,due_date,job_worker_id,latest)
  values(pid,target_stage.id,garments_erp.generate_job_code(target_stage.id),
    coalesce((p_payload->>'start_date')::date,current_date),(p_payload->>'due_date')::date,
    (p_payload->>'job_worker_id')::bigint,true) returning id into dest;
  insert into garments_erp.job_item_status_list(job_id,date,item_status_list_id)
  values(dest,current_date,(p_payload->>'item_status_list_id')::bigint);
  insert into garments_erp.variant_item_per_job(job_id,variant_item_id)
  select dest,id from garments_erp.variant_item where item_part_id=part;
  if target_stage.track_pieces and not target_stage.pp_stage then
   select j.id into handoff_source from unnest(path) with ordinality route(jid,n)
   join garments_erp.job j on j.id=route.jid join garments_erp.stage s on s.id=j.stage_id
   where s.track_pieces and not s.pp_stage order by route.n desc limit 1;
   if handoff_source is not null then
    -- Only the actual source attempt supplies output; abandoned attempts are
    -- neither aggregated nor reused, and challans are never copied.
    insert into garments_erp.stage_pieces(variant_item_per_job_id,item_size_list_id,pieces_stock_in,pieces_stock_out)
    select nl.id,p.item_size_list_id,p.pieces_stock_out,0
    from garments_erp.variant_item_per_job oldlink join garments_erp.stage_pieces p on p.variant_item_per_job_id=oldlink.id
    join garments_erp.variant_item_per_job nl on nl.job_id=dest and nl.variant_item_id=oldlink.variant_item_id
    where oldlink.job_id=handoff_source;
   else
    -- Every required variant-part receives the full Item quantity independently per size.
    select item_id into owning_item from garments_erp.item_part where id=part;
    insert into garments_erp.stage_pieces(variant_item_per_job_id,item_size_list_id,pieces_stock_in,pieces_stock_out)
    select vl.id,sz.id,cr.pieces,0 from garments_erp.variant_item_per_job vl
    join garments_erp.item_size_list sz on sz.item_id=owning_item
    join garments_erp.item_cut_ratio cr on cr.item_size_list_id=sz.id where vl.job_id=dest;
   end if;
  end if;
 end if;
 if action<>'start' then
  insert into garments_erp.job_transition_log(production_id,from_job_id,to_job_id,action,verified_by,actor_user_id,reason,handover_pieces)
  values(pid,source.id,dest,action,verifier,auth.uid(),p_payload->>'reason',quantities);
 end if;
 insert into garments_access.app_activity_log(actor_user_id,action,target_type,target_id,details)
 values(auth.uid(),'Production '||action,'production',pid::text,jsonb_build_object('job_id',dest::text,'verified_by',verifier::text));
 -- Validate while still inside the guarded owner context, as Fabric commands
 -- already do. Browser roles deliberately have no direct table privileges.
 set constraints all immediate;
 return jsonb_build_object('production_id',pid::text,'job_id',dest::text,'current_path',
   (select jsonb_agg(x::text order by n) from unnest(garments_erp.production_path(pid)) with ordinality a(x,n)),
   'transition_id',(select coalesce(max(id),0)::text from garments_erp.job_transition_log where production_id=pid),
   'stale_job_ids',(select coalesce(jsonb_agg(j.id::text order by j.id),'[]') from garments_erp.job j
     where j.production_id=pid and not j.id=any(garments_erp.production_path(pid))));
end $function$
;
CREATE OR REPLACE FUNCTION garments_erp.fabric_planner_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or not garments_access.has_screen_permission('productionItems', 'view')
      or not garments_access.has_screen_permission('programs', 'view') then
    raise exception 'Fabric planner requires item and dyeing program access' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'variants', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', vi.id::text, 'item_id', i.id::text, 'style_code', i.style_code,
        'variant', v.variant_name,
        'part_id', part.id::text, 'part', name.part,
        'brand_id', i.brand_id::text
      ) order by i.style_code, part.id, vi.id), '[]')
      from garments_erp.variant_item vi
      join garments_erp.item_part part on part.id = vi.item_part_id
      join garments_erp.part_list name on name.id = part.part_list_id
      join garments_erp.item i on i.id = part.item_id
      join garments_erp.variant v on v.id = vi.variant_id
    ),
    'sub_parts',(select coalesce(jsonb_agg(jsonb_build_object('id',id::text,'part',part) order by part),'[]') from garments_erp.sub_part_list),
    'statuses',(select jsonb_agg(jsonb_build_object('id',id::text,'type',type) order by id) from garments_erp.item_part_fabric_status),
    'lab_dips',(select coalesce(jsonb_agg(jsonb_build_object('id',l.id::text,'name',c.name||' · Edition '||l.edition,'colour',c.name,'color_map_by_brand_id',m.id::text,'dyer_id',l.dyer_id::text,'edition',l.edition,'brand',brand.brand,'brand_id',m.brand_list_id::text) order by c.name,l.id),'[]')
      from garments_erp.lab_dip l join garments_erp.color_map_by_brand m on m.id=l.color_map_by_brand_id join garments_erp.color_map c on c.id=m.color_map_id join garments_erp.brand_list brand on brand.id=m.brand_list_id),
    'actual_consumption',(select coalesce(jsonb_agg(jsonb_build_object('variant_item_id',x.variant_item_id::text,'fabric_type_id',x.fabric_type_id::text,'consumed_kg',x.kg)),'[]') from (
      select o.variant_item_id,p.fabric_type_id,sum(o.quantity) as kg from garments_erp.raw_material_check_out o
      join garments_erp.raw_material_check_in r on r.id=o.raw_material_check_in_id
      join garments_erp.dyed_fabric_item d on d.id=r.dyed_fabric_item_id
      join garments_erp.dyeing_program_item p on p.id=d.dyeing_program_item_id
      where not o.reconciliation and o.variant_item_id is not null group by o.variant_item_id,p.fabric_type_id
    ) x),
    'fabric_types', (
      select coalesce(jsonb_agg(jsonb_build_object('id', f.id::text, 'name', f.name)
        order by f.name, f.id), '[]')
      from garments_erp.fabric_type f
    ),
    'requirements', (
      select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object(
        'revision',(select garments_erp.fabric_json('item_part_fabric',to_jsonb(f)) from garments_erp.item_part_fabric f where f.id=r.id),'id', r.id::text, 'variant_item_id', r.variant_item_id::text,
        'fabric_type_id', r.fabric_type_id::text, 'item_part_id', r.item_part_id::text,
        'item_id', r.item_id::text, 'variant_id', r.variant_id::text,
        'sub_part_list_id',r.sub_part_list_id::text,'manual_status_id',r.manual_status_id::text,
        'item_part_fabric_status_id',r.item_part_fabric_status_id::text,'lab_dip_id', r.lab_dip_id::text,
        'production_id', r.production_id::text
      ) order by r.id), '[]')
      from garments_erp.fabric_plan_estimates r
    ),
    'program_items', (
      select coalesce(jsonb_agg(to_jsonb(q) || jsonb_build_object(
        'dyeing_program_item_id', p.id::text, 'dyeing_program_id', program.id::text,
        'fabric_type_id', p.fabric_type_id::text, 'lab_dip_id', version.lab_dip_id::text,
        'lab_dip_version', version.version, 'program_number', program.program_number,
        'program_status',coalesce(status.type,'Unclassified'),'quantity',p.quantity,
        'program_revision',garments_erp.fabric_json('dyeing_program',to_jsonb(program)),
        'linked_required_kg',garments_erp.fabric_linked_required_kg(p.id)
      ) order by program.id, p.id), '[]')
      from garments_erp.fabric_plan_dyeing_surplus q
      join garments_erp.dyeing_program_item p on p.id = q.dyeing_program_item_id
      join garments_erp.dyeing_program program on program.id = p.dyeing_program_id
      join garments_erp.dyeing_program_lab_dip edition_group on edition_group.id=p.dyeing_program_lab_dip_id
      join garments_erp.lab_dip_version version on version.id = edition_group.lab_dip_version_id
      left join garments_erp.dyeing_program_status status on status.id=program.dyeing_program_status_id
    ),
    'links', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'item_part_fabric_id', l.item_part_fabric_id::text,
        'dyeing_program_item_id', l.dyeing_program_item_id::text
      ) order by l.item_part_fabric_id, l.dyeing_program_item_id), '[]')
      from garments_erp.fabric_plan_dyeing_link l
    )
  );
end $function$
;

-- Replace dependent projections explicitly; never use CASCADE against unrelated consumers.
drop view garments_erp.fabric_plan_estimates;
drop view garments_erp.fabric_plan_requirements;
create view garments_erp.fabric_plan_requirements with(security_invoker=true) as WITH planned_pieces AS (select vi.id,coalesce(sum(cr.pieces),0) pieces from garments_erp.variant_item vi join garments_erp.item_part ip on ip.id=vi.item_part_id left join garments_erp.item_size_list sz on sz.item_id=ip.item_id left join garments_erp.item_cut_ratio cr on cr.item_size_list_id=sz.id group by vi.id)  SELECT f.id,
    f.variant_item_id,
    f.fabric_type_id,
    f.consumption_per_piece_kg,
    v.item_part_id,
    item_part.item_id,
    v.variant_id,
    f.lab_dip_id,

    production.id AS production_id,
    plan.pieces AS planned_pieces,
    (plan.pieces * f.consumption_per_piece_kg) AS required_kg,
    NULL::numeric AS consumed_kg,
    f.sub_part_list_id,
    f.sub_part_name,
    f.item_part_fabric_status_id AS manual_status_id
   FROM ((((garments_erp.item_part_fabric f
     JOIN garments_erp.variant_item v ON ((v.id = f.variant_item_id)))
     JOIN garments_erp.item_part item_part ON ((item_part.id = v.item_part_id)))
     LEFT JOIN garments_erp.production production ON ((production.item_part_id = v.item_part_id)))
     JOIN planned_pieces plan ON ((plan.id = v.id)));;
create view garments_erp.fabric_plan_estimates with(security_invoker=true) as  WITH ordered AS (
         SELECT fabric_plan_coverage.item_part_fabric_id,
            sum(fabric_plan_coverage.estimated_kg) AS kg
           FROM garments_erp.fabric_plan_coverage(false) fabric_plan_coverage(item_part_fabric_id, dyeing_program_item_id, estimated_kg)
          GROUP BY fabric_plan_coverage.item_part_fabric_id
        ), received AS (
         SELECT fabric_plan_coverage.item_part_fabric_id,
            sum(fabric_plan_coverage.estimated_kg) AS kg
           FROM garments_erp.fabric_plan_coverage(true) fabric_plan_coverage(item_part_fabric_id, dyeing_program_item_id, estimated_kg)
          GROUP BY fabric_plan_coverage.item_part_fabric_id
        )
 SELECT r.id,
    r.variant_item_id,
    r.fabric_type_id,
    r.consumption_per_piece_kg,
    r.item_part_id,
    r.item_id,
    r.variant_id,
    r.lab_dip_id,
    r.production_id,
    r.planned_pieces,
    r.required_kg,
    r.consumed_kg,
    COALESCE(o.kg, (0)::numeric) AS estimated_ordered_kg,
    COALESCE(a.kg, (0)::numeric) AS estimated_received_kg,
    (r.required_kg - COALESCE(o.kg, (0)::numeric)) AS order_shortage_kg,
    (r.required_kg - COALESCE(a.kg, (0)::numeric)) AS receipt_shortage_kg,
    r.sub_part_list_id,
    r.sub_part_name,
    r.manual_status_id,
    COALESCE(r.manual_status_id, (
        CASE
            WHEN (EXISTS ( SELECT 1
               FROM ((garments_erp.fabric_plan_dyeing_link l
                 JOIN garments_erp.dyed_fabric_item d ON ((d.dyeing_program_item_id = l.dyeing_program_item_id)))
                 JOIN garments_erp.dyed_fabric_bill b ON ((b.id = d.dyed_fabric_bill_id)))
              WHERE ((l.item_part_fabric_id = r.id) AND (b.verified_by_employee_id IS NOT NULL) AND (d.final_quantity > (0)::numeric) AND (d.final_quantity < 'Infinity'::numeric)))) THEN 3
            WHEN (EXISTS ( SELECT 1
               FROM ((garments_erp.fabric_plan_dyeing_link l
                 JOIN garments_erp.dyeing_program_item p ON ((p.id = l.dyeing_program_item_id)))
                 JOIN garments_erp.dyeing_program program ON ((program.id = p.dyeing_program_id)))
              WHERE ((l.item_part_fabric_id = r.id) AND (program.dyeing_program_status_id = 2)))) THEN 2
            ELSE 1
        END)::bigint) AS item_part_fabric_status_id
   FROM ((garments_erp.fabric_plan_requirements r
     LEFT JOIN ordered o ON ((o.item_part_fabric_id = r.id)))
     LEFT JOIN received a ON ((a.item_part_fabric_id = r.id)));;
revoke all on garments_erp.fabric_plan_requirements,garments_erp.fabric_plan_estimates from public,anon,authenticated;
drop view garments_erp.item_part_production_root;
drop trigger check_item_part_production_root on garments_erp.item_part;
drop trigger check_item_part_production_root on garments_erp.production;
drop function garments_erp.check_item_part_production_root();
alter table garments_erp.item_part drop column parent_item_part_id;
alter table garments_erp.item_part drop constraint item_part_item_identity;
update garments_access.app_resource_table m set relation_type='detail',can_create=true,can_edit=true,can_delete=true from garments_access.app_resource r,garments_access.app_db_table t where m.app_resource_id=r.id and m.app_db_table_id=t.id and r.key='productionItems' and t.schema_name='garments_erp' and t.table_name='variant';
update garments_access.app_resource_table m set relation_type='lookup',can_create=false,can_edit=false,can_delete=false from garments_access.app_resource r,garments_access.app_db_table t where m.app_resource_id=r.id and m.app_db_table_id=t.id and r.key='productionDesigns' and t.schema_name='garments_erp' and t.table_name='variant';
revoke all on function garments_erp.check_item_variant_ownership() from public,anon,authenticated;

commit;
