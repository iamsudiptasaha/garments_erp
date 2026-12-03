-- Shared Item Parts; one permanent Item-wide design lock at Ready for Production.
-- Forward only. Never infer colour quantities, merge identities or fabricate history.
begin;
set local lock_timeout='10s';
lock table garments_erp.item, garments_erp.variant, garments_erp.item_part,
 garments_erp.variant_item, garments_erp.item_part_fabric in share row exclusive mode;
do $$ declare conflicts jsonb; begin
 select jsonb_agg(x) into conflicts from (
  select item_id,part_list_id,array_agg(id order by id) part_ids
  from garments_erp.item_part group by item_id,part_list_id having count(*)>1
 ) x;
 if conflicts is not null then raise exception 'Shared Part migration requires explicit legacy Part reconciliation'
  using detail=conflicts::text,hint='Preserve every historical Part, Job, stock, challan and costing identity; resolve conflicts before retrying.';end if;
 select jsonb_agg(x) into conflicts from (
  select distinct p.item_id,p.id item_part_id,v.id variant_id
  from garments_erp.item_part p join garments_erp.variant v on v.item_id=p.item_id
  join garments_erp.item i on i.id=p.item_id
  where not exists(select 1 from garments_erp.variant_item vi where vi.item_part_id=p.id and vi.variant_id=v.id)
  and (i.is_locked or exists(select 1 from garments_erp.production pr where pr.item_part_id=p.id)
   or exists(select 1 from garments_erp.variant_item vi join garments_erp.raw_material_check_out o on o.variant_item_id=vi.id where vi.item_part_id=p.id)
   or exists(select 1 from garments_erp.variant_item vi join garments_erp.item_part_fabric f on f.variant_item_id=vi.id join garments_erp.fabric_plan_dyeing_link l on l.item_part_fabric_id=f.id where vi.item_part_id=p.id))
 ) x;
 if conflicts is not null then raise exception 'Shared Part migration cannot invent historical Variant membership'
  using detail=conflicts::text,hint='Review and reconcile these historical Item/Part/Variant identities explicitly before rollout.';end if;
 if (select count(*) from garments_erp.stage where abbr='RFP' and track_pieces and not pp_stage)<>1
 then raise exception 'Expected exactly one tracked Ready for Production stage (RFP)';end if;
end $$;
alter table garments_erp.variant_item drop constraint variant_item_exclusive_part;
alter table garments_erp.item_part add constraint item_part_unique_type unique(item_id,part_list_id) deferrable initially deferred;
alter table garments_erp.item add column structure_revision bigint not null default 0 check(structure_revision>=0);
alter table garments_erp.stage add column locks_item_structure boolean not null default false;
create unique index one_structure_lock_stage on garments_erp.stage(locks_item_structure) where locks_item_structure;
update garments_erp.stage set locks_item_structure=true where abbr='RFP';

create or replace function garments_erp.item_structure_owners(t text,o jsonb,n jsonb)
returns bigint[] language sql stable set search_path='' as $$
 select array_agg(distinct owner order by owner) from (
 select (r->>'item_id')::bigint owner from (values(o),(n)) rows(r)
 where t in ('item_part','variant','item_produced','item_size_list')
 union all select (r->>'id')::bigint from (values(o),(n)) rows(r) where t='item'
 union all select p.item_id from garments_erp.item_part p
 where t='variant_item' and p.id in ((o->>'item_part_id')::bigint,(n->>'item_part_id')::bigint)
 union all select v.item_id from garments_erp.variant v
 where t='variant_item' and v.id in ((o->>'variant_id')::bigint,(n->>'variant_id')::bigint)
 union all select p.item_id from garments_erp.variant_item vi join garments_erp.item_part p on p.id=vi.item_part_id
 where t='item_part_fabric' and vi.id in ((o->>'variant_item_id')::bigint,(n->>'variant_item_id')::bigint)
 union all select s.item_id from garments_erp.item_size_list s
 where t='item_cut_ratio' and s.id in ((o->>'item_size_list_id')::bigint,(n->>'item_size_list_id')::bigint)
 ) owners where owner is not null;
$$;

create or replace function garments_erp.guard_finished_item() returns trigger language plpgsql set search_path='' as $$
declare design_changed boolean;
begin
 if tg_op='DELETE' then
  if old.is_locked then raise exception 'Item structure is permanently locked';end if;return old;
 end if;
 design_changed:=(to_jsonb(old)-array['updated_at','base_price','is_locked','structure_revision'])
  is distinct from (to_jsonb(new)-array['updated_at','base_price','is_locked','structure_revision']);
 if old.is_locked and (not new.is_locked or design_changed) then raise exception 'Item structure is permanently locked';end if;
 if design_changed then
  new.structure_revision:=old.structure_revision+1;
  perform id from garments_erp.attachments where id=new.image_attachment for share;
  perform id from garments_erp.brand_list where id=new.brand_id for share;
  perform id from garments_erp.product_type_list where id=new.product_type_list_id for share;
  perform g.id from garments_erp.gender g join garments_erp.product_type_list pt on pt.gender_id=g.id where pt.id=new.product_type_list_id for share of g;
 end if;
 return new;
end $$;

create or replace function garments_erp.guard_finished_item_child() returns trigger
language plpgsql security definer set search_path='' as $$
declare owners bigint[]; parent record; o jsonb:=to_jsonb(old);n jsonb:=to_jsonb(new); permitted text[]:=array['updated_at']; changed boolean;
begin
 owners:=garments_erp.item_structure_owners(tg_table_name,o,n);
 if tg_table_name='item_cut_ratio' then permitted:=permitted||array['pieces'];end if;
 if tg_table_name='item_part_fabric' then permitted:=permitted||array['consumption_per_piece_kg','item_part_fabric_status_id'];end if;
 -- Cached Part type follows the protected Part FK and is never independently editable.
 if tg_table_name='variant_item' then permitted:=permitted||array['part_list_id'];end if;
 changed:=tg_op<>'UPDATE' or (o-permitted) is distinct from (n-permitted);
 for parent in select id,is_locked from garments_erp.item where id=any(owners) order by id for update loop
  if parent.is_locked and changed then raise exception 'Item structure is permanently locked';end if;
  if changed then update garments_erp.item set structure_revision=structure_revision+1 where id=parent.id;end if;
 end loop;
 -- Coordinate requirement design references with catalogue mutations, including
 -- concurrent writers that cannot yet see this new relationship.
 if tg_table_name='item_part_fabric' and tg_op<>'DELETE' then
  perform id from garments_erp.fabric_type where id=new.fabric_type_id for share;
  perform id from garments_erp.sub_part_list where id=new.sub_part_list_id for share;
  perform l.id from garments_erp.lab_dip l where l.id=new.lab_dip_id for share;
  perform cm.id from garments_erp.color_map_by_brand cm join garments_erp.lab_dip l on l.color_map_by_brand_id=cm.id where l.id=new.lab_dip_id for share of cm;
  perform c.id from garments_erp.color_map c join garments_erp.color_map_by_brand cm on cm.color_map_id=c.id join garments_erp.lab_dip l on l.color_map_by_brand_id=cm.id where l.id=new.lab_dip_id for share of c;
  perform lv.id from garments_erp.lab_dip_version lv where lv.lab_dip_id=new.lab_dip_id order by lv.id for share;
  perform a.id from garments_erp.attachments a where exists(select 1 from garments_erp.lab_dip_version lv where lv.lab_dip_id=new.lab_dip_id and lv.shade_card_image_attachment=a.id) order by a.id for share;
 elsif tg_table_name='item_part' and tg_op<>'DELETE' then
  perform id from garments_erp.part_list where id=new.part_list_id for share;
 elsif tg_table_name='item_size_list' and tg_op<>'DELETE' then
  perform id from garments_erp.size_list where id=new.size_list_id for share;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
drop trigger guard_finished_variant on garments_erp.variant;
drop function garments_erp.guard_owned_variant();
create trigger guard_finished_variant before insert or update or delete on garments_erp.variant
 for each row execute function garments_erp.guard_finished_item_child();
create trigger guard_finished_requirement before insert or update or delete on garments_erp.item_part_fabric
 for each row execute function garments_erp.guard_finished_item_child();

-- Deferred materialization permits existing reviewed setup commands to supply
-- association IDs for new requirements. Missing pairs are generated server-side.
create function garments_erp.sync_item_variant_membership(owner bigint) returns void
language plpgsql set search_path='' as $$
declare locked boolean;
begin
 select is_locked into locked from garments_erp.item where id=owner for update;
 if not found then return;end if;
 if exists(select 1 from garments_erp.variant_item vi join garments_erp.item_part p on p.id=vi.item_part_id
  join garments_erp.variant v on v.id=vi.variant_id where (p.item_id=owner or v.item_id=owner) and p.item_id<>v.item_id)
 then raise exception 'Variants and Parts must belong to the same Item';end if;
 if locked and exists(select 1 from garments_erp.item_part p join garments_erp.variant v on v.item_id=p.item_id
  where p.item_id=owner and not exists(select 1 from garments_erp.variant_item vi where vi.item_part_id=p.id and vi.variant_id=v.id))
 then raise exception 'Locked Item requires complete shared Variant membership';end if;
 insert into garments_erp.variant_item(item_part_id,variant_id)
 select p.id,v.id from garments_erp.item_part p join garments_erp.variant v on v.item_id=p.item_id
 where p.item_id=owner and not exists(select 1 from garments_erp.variant_item vi where vi.item_part_id=p.id and vi.variant_id=v.id);
 -- A draft Variant may be added while Parts are still in untracked preparation.
 -- Add only current untracked assignments; never create past quantities/history.
 insert into garments_erp.variant_item_per_job(job_id,variant_item_id)
 select j.id,vi.id from garments_erp.variant_item vi join garments_erp.item_part p on p.id=vi.item_part_id
 join garments_erp.production pr on pr.item_part_id=p.id join garments_erp.job j on j.production_id=pr.id and j.latest
 join garments_erp.stage s on s.id=j.stage_id
 where p.item_id=owner and (not s.track_pieces or s.pp_stage)
 and not exists(select 1 from garments_erp.variant_item_per_job vj where vj.job_id=j.id and vj.variant_item_id=vi.id);
end $$;
-- Deferred triggers also run at commit after a service-role Files request has
-- left its privileged RPC. Keep private membership helpers behind this trigger.
create or replace function garments_erp.check_item_variant_ownership() returns trigger language plpgsql security definer set search_path='' as $$
declare owner bigint;
begin
 foreach owner in array coalesce(garments_erp.item_structure_owners(tg_table_name,to_jsonb(old),to_jsonb(new)),array[]::bigint[]) loop
  perform garments_erp.sync_item_variant_membership(owner);
 end loop;
 return null;
end $$;
-- Safe draft-only expansion preserves every existing association identity.
-- This existing deferred checker also reads the private ownership graph at
-- service-role commit, after the enclosing editor/Files RPC has returned.
alter function garments_erp.check_lab_dip_traceability() security definer;
do $$ declare owner bigint;begin
 for owner in select id from garments_erp.item order by id loop perform garments_erp.sync_item_variant_membership(owner);end loop;
end $$;
-- Existing Ready-or-later history locks the whole Item, even after rectification.
update garments_erp.item i set is_locked=true where not i.is_locked and exists(
 select 1 from garments_erp.item_part p join garments_erp.production pr on pr.item_part_id=p.id
 join garments_erp.job j on j.production_id=pr.id join garments_erp.stage s on s.id=j.stage_id
 where p.item_id=i.id and s.sort_order>=(select sort_order from garments_erp.stage where locks_item_structure));

create function garments_erp.guard_structure_stage() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' and old.locks_item_structure then raise exception 'Ready for Production boundary is permanent';end if;
 if tg_op='UPDATE' and (old.locks_item_structure is distinct from new.locks_item_structure
  or ((old.locks_item_structure or exists(select 1 from garments_erp.job where stage_id=old.id)) and
   (old.sort_order,old.track_pieces,old.pp_stage,old.stage_type_id) is distinct from (new.sort_order,new.track_pieces,new.pp_stage,new.stage_type_id)))
 then raise exception 'Production stage boundaries cannot change during production';end if;
 if tg_op='UPDATE' and old.locks_item_structure and (old.id,old.name,old.abbr) is distinct from (new.id,new.name,new.abbr) then raise exception 'Ready for Production boundary is permanent';end if;
 if tg_op='INSERT' and new.locks_item_structure then raise exception 'Ready for Production boundary already exists';end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger guard_structure_stage before insert or update or delete on garments_erp.stage
 for each row execute function garments_erp.guard_structure_stage();
create function garments_erp.guard_job_structure_lock() returns trigger language plpgsql set search_path='' as $$
begin
 if exists(select 1 from garments_erp.stage s where s.id=new.stage_id and s.sort_order>=(select sort_order from garments_erp.stage where locks_item_structure))
 and exists(select 1 from garments_erp.production pr join garments_erp.item_part p on p.id=pr.item_part_id
  join garments_erp.item i on i.id=p.item_id where pr.id=new.production_id and not i.is_locked)
 then raise exception 'Ready for Production requires the permanent Item structure lock';end if;
 return new;
end $$;
create trigger guard_job_structure_lock before insert or update of stage_id,production_id on garments_erp.job
 for each row execute function garments_erp.guard_job_structure_lock();

CREATE OR REPLACE FUNCTION garments_erp.move_production(p_payload jsonb, p_proof uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare action text:=p_payload->>'action'; pid bigint; source garments_erp.job; dest bigint;
 target_stage garments_erp.stage; current_stage garments_erp.stage; verifier bigint; expected_visit bigint; actual_visit bigint; quantities jsonb; expected_count integer;
 path bigint[]; part bigint; handoff_source bigint; owning_item bigint;
 ready garments_erp.stage; locked boolean; revision bigint;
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
     where not k=any(array['action','production_id','item_part_id','from_job_id','to_job_id','to_stage_id','start_date','due_date','job_worker_id','item_status_list_id','reason','verified_by','expected_transition_id','pieces','confirm_structure_lock','expected_structure_revision']))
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
 perform garments_erp.sync_item_variant_membership(owning_item);
 select * into ready from garments_erp.stage where locks_item_structure for share;
 if ready.id is null then raise exception 'Ready for Production boundary is missing';end if;
 if action='start' then
  if jsonb_array_length(quantities)<>0 then raise exception 'Starting production does not submit output';end if;
  part:=(p_payload->>'item_part_id')::bigint;
  perform 1 from garments_erp.item_part where id=part for update;
  if not found then raise exception 'Select an existing item part';end if;
  insert into garments_erp.production(item_part_id) values(part) returning id into pid;
  insert into garments_erp.task_board_data(production_id) values(pid);
  select * into target_stage from garments_erp.stage order by sort_order limit 1 for share;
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
   select count(*) into expected_count from garments_erp.variant v cross join garments_erp.item_size_list sz where v.item_id=owning_item and sz.item_id=owning_item;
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
   select * into target_stage from garments_erp.stage where id=(p_payload->>'to_stage_id')::bigint and sort_order>current_stage.sort_order for share;
   if target_stage.id is null or target_stage.id is distinct from (p_payload->>'to_stage_id')::bigint
     then raise exception 'Select a later stage';end if;
   if current_stage.sort_order<ready.sort_order and target_stage.sort_order>ready.sort_order
    then raise exception 'Enter Ready for Production before advancing beyond it';end if;
   update garments_erp.job set latest=false,complete_date=coalesce(complete_date,current_date) where id=source.id;
  end if;
 end if;
 if action in ('start','advance') then
  select is_locked,structure_revision into locked,revision from garments_erp.item where id=owning_item for update;
  if not locked and target_stage.sort_order>=ready.sort_order then
   if target_stage.id<>ready.id then raise exception 'Enter Ready for Production before advancing beyond it';end if;
   if p_payload->'confirm_structure_lock' is distinct from 'true'::jsonb then raise exception 'Explicit irreversible Item structure lock confirmation is required';end if;
   if p_payload->>'expected_structure_revision' is null or (p_payload->>'expected_structure_revision')::bigint<>revision
    then raise exception 'Item structure changed. Reload and confirm the irreversible lock again.' using errcode='40001';end if;
   if not exists(select 1 from garments_erp.variant where item_id=owning_item)
    or not exists(select 1 from garments_erp.item_size_list where item_id=owning_item)
    or exists(select 1 from garments_erp.item_size_list sz where sz.item_id=owning_item and not exists(select 1 from garments_erp.item_cut_ratio cr where cr.item_size_list_id=sz.id))
    then raise exception 'Configure Variants and planned Item sizes before locking';end if;
   update garments_erp.item set is_locked=true where id=owning_item;
   insert into garments_access.app_activity_log(actor_user_id,action,target_type,target_id,details)
   values(auth.uid(),'Permanently locked Item structure','item',owning_item::text,jsonb_build_object('structure_revision',revision::text,'production_id',pid::text));
  end if;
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
end $function$;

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
  if not exists(select 1 from garments_erp.item where id=p_item_id and is_locked) then raise exception 'Item must already be structurally locked at Ready for Production';end if;
  set constraints all immediate;
  return receipt_id::text;
end;
$function$;

create or replace view garments_erp.item_costing_job_reference with (security_invoker = true) as
select part.item_id,
  link.id as variant_item_per_job_id,
  pieces.reference_quantity,
  billing.rate as reference_rate,
  pieces.reference_quantity * billing.rate as reference_amount
from garments_erp.variant_item_per_job link
join garments_erp.variant_item variant on variant.id = link.variant_item_id
join garments_erp.item_part part on part.id = variant.item_part_id
cross join lateral (
  select sum(stage_pieces.pieces_stock_out) as reference_quantity
  from garments_erp.stage_pieces
  where stage_pieces.variant_item_per_job_id = link.id
) pieces
cross join lateral (
  select sum(bill_item.billed_rate) as rate
  from garments_erp.variant_item_per_job assignment
  join garments_erp.challan_job_item line on line.variant_item_per_job_id = assignment.id
  join garments_erp.job_worker_bill_items bill_item on bill_item.challan_job_item_id = line.id
  where assignment.id = link.id
) billing;



-- Shared catalogue changes must not change a locked design through an FK.
-- Approval progression lives in lab_dip_version_item and is deliberately untouched.
create function garments_erp.guard_referenced_item_design() returns trigger
language plpgsql set search_path='' as $$
declare o jsonb:=to_jsonb(old); n jsonb:=to_jsonb(new); ref bigint; parent record;
begin
 if tg_op='UPDATE' and (o-array['updated_at','created_at']) is not distinct from (n-array['updated_at','created_at']) then return new;end if;
 -- A Repeatable Read/Serializable snapshot can predate a newly committed FK
 -- relationship, even when the catalogue tuple itself has never changed.
 -- Normal portal commands use Read Committed. Reject stale-snapshot catalogue
 -- design writes rather than silently mutating an unseen locked design.
 if current_setting('transaction_isolation')<>'read committed' then
  raise exception 'Catalogue design edits require a fresh Read Committed transaction' using errcode='40001';
 end if;
 ref:=coalesce((o->>'id')::bigint,(n->>'id')::bigint);
 for parent in select i.id,i.is_locked from garments_erp.item i where
  (tg_table_name='brand_list' and i.brand_id=ref)
  or (tg_table_name='product_type_list' and i.product_type_list_id=ref)
  or (tg_table_name='gender' and exists(select 1 from garments_erp.product_type_list pt where pt.id=i.product_type_list_id and pt.gender_id=ref))
  or (tg_table_name='size_list' and exists(select 1 from garments_erp.item_size_list sz where sz.item_id=i.id and sz.size_list_id=ref))
  or (tg_table_name='part_list' and exists(select 1 from garments_erp.item_part p where p.item_id=i.id and p.part_list_id=ref))
  or (tg_table_name='attachments' and i.image_attachment=ref)
  or exists(select 1 from garments_erp.item_part p join garments_erp.variant_item vi on vi.item_part_id=p.id
   join garments_erp.item_part_fabric f on f.variant_item_id=vi.id
   left join garments_erp.lab_dip l on l.id=f.lab_dip_id
   left join garments_erp.color_map_by_brand cm on cm.id=l.color_map_by_brand_id
   where p.item_id=i.id and (
    (tg_table_name='fabric_type' and f.fabric_type_id=ref)
    or (tg_table_name='sub_part_list' and f.sub_part_list_id=ref)
    or (tg_table_name='lab_dip' and f.lab_dip_id=ref)
    or (tg_table_name='color_map_by_brand' and l.color_map_by_brand_id=ref)
    or (tg_table_name='color_map' and cm.color_map_id=ref)
    or (tg_table_name='lab_dip_version' and f.lab_dip_id in ((o->>'lab_dip_id')::bigint,(n->>'lab_dip_id')::bigint))
    or (tg_table_name='attachments' and exists(select 1 from garments_erp.lab_dip_version lv where lv.lab_dip_id=f.lab_dip_id and lv.shade_card_image_attachment=ref))))
  order by i.id for update of i loop
  if parent.is_locked then raise exception 'Referenced design belongs to a permanently locked Item';end if;
  update garments_erp.item set structure_revision=structure_revision+1 where id=parent.id;
 end loop;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
do $$ declare t text;begin
 foreach t in array array['part_list','sub_part_list','fabric_type','color_map','color_map_by_brand','lab_dip','brand_list','product_type_list','gender','size_list','attachments'] loop
  execute format('create trigger guard_referenced_item_design before update or delete on garments_erp.%I for each row execute function garments_erp.guard_referenced_item_design()',t);
 end loop;
end $$;
create trigger guard_referenced_item_design before insert or update or delete on garments_erp.lab_dip_version
 for each row execute function garments_erp.guard_referenced_item_design();

revoke all on function garments_erp.sync_item_variant_membership(bigint),
 garments_erp.guard_structure_stage(),garments_erp.guard_job_structure_lock(),
 garments_erp.guard_referenced_item_design() from public,anon,authenticated,service_role;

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
        'id', vi.id::text, 'item_id', i.id::text, 'style_code', i.style_code, 'is_locked', i.is_locked,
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
end $function$;

create or replace function garments_erp.production_part_details(p_part bigint) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare owning_item bigint;pid bigint;result jsonb;
begin
 if auth.uid() is null or not garments_access.has_screen_permission('productionJobs','view') then
  raise exception 'Production access required' using errcode='42501';end if;
 select item_id into owning_item from garments_erp.item_part where id=p_part;
 if not found then raise exception 'Item Part does not exist';end if;
 select id into pid from garments_erp.production where item_part_id=p_part;
 select jsonb_build_object(
 'employee',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id::text,'name',c.company_name,'employee_code',e.employee_code,'is_active',e.is_active) order by e.id),'[]'::jsonb)
 from garments_erp.employee_with_status e join garments_erp.contacts c on c.id=e.contacts_id
 where e.is_active or exists(select 1 from garments_erp.job_assignees a where a.production_id=pid and a.assigned_employees_id=e.id)),
 'item',(select jsonb_agg(garments_erp.fabric_json('item',to_jsonb(i))) from garments_erp.item i where i.id=owning_item),
 'production',(select coalesce(jsonb_agg(garments_erp.fabric_json('production',to_jsonb(p))),'[]'::jsonb) from garments_erp.production p where p.id=pid),
 'variant',(select coalesce(jsonb_agg(garments_erp.fabric_json('variant',to_jsonb(v))),'[]'::jsonb) from garments_erp.variant v where v.item_id=owning_item),
 'variant_item',(select coalesce(jsonb_agg(garments_erp.fabric_json('variant_item',to_jsonb(v))),'[]'::jsonb) from garments_erp.variant_item v where v.item_part_id=p_part),
 'item_size_list',(select coalesce(jsonb_agg(garments_erp.fabric_json('item_size_list',to_jsonb(sz))),'[]'::jsonb) from garments_erp.item_size_list sz where sz.item_id=owning_item),
 'item_cut_ratio',(select coalesce(jsonb_agg(garments_erp.fabric_json('item_cut_ratio',to_jsonb(cr))),'[]'::jsonb) from garments_erp.item_cut_ratio cr join garments_erp.item_size_list sz on sz.id=cr.item_size_list_id where sz.item_id=owning_item),
 'variant_item_per_job',(select coalesce(jsonb_agg(garments_erp.fabric_json('variant_item_per_job',to_jsonb(vj))),'[]'::jsonb) from garments_erp.variant_item_per_job vj join garments_erp.job j on j.id=vj.job_id where j.production_id=pid),
 'stage_pieces',(select coalesce(jsonb_agg(garments_erp.fabric_json('stage_pieces',to_jsonb(sp))),'[]'::jsonb) from garments_erp.stage_pieces sp join garments_erp.variant_item_per_job vj on vj.id=sp.variant_item_per_job_id join garments_erp.job j on j.id=vj.job_id where j.production_id=pid),
 'item_part',(select jsonb_agg(garments_erp.fabric_json('item_part',to_jsonb(p))) from garments_erp.item_part p where p.id=p_part),
 'production_records',case when pid is null then '[]'::jsonb else jsonb_build_array(garments_erp.production_document(pid)||jsonb_build_object('revision',md5(garments_erp.production_document(pid)::text))) end,
 'details',jsonb_build_object(
 'variants',(select coalesce(jsonb_agg(jsonb_build_object('id',vi.id::text,'name',v.variant_name) order by v.id),'[]'::jsonb) from garments_erp.variant_item vi join garments_erp.variant v on v.id=vi.variant_id where vi.item_part_id=p_part),
 'hierarchy',(select coalesce(jsonb_agg(jsonb_build_object('id',v.id::text,'name',v.variant_name,
 'parts',(select coalesce(jsonb_agg(jsonb_build_object('id',ip.id::text,'name',pl.part) order by pl.part,ip.id),'[]'::jsonb)
 from garments_erp.variant_item vi join garments_erp.item_part ip on ip.id=vi.item_part_id
 join garments_erp.part_list pl on pl.id=ip.part_list_id where vi.variant_id=v.id)) order by v.variant_name,v.id),'[]'::jsonb)
 from garments_erp.variant v where v.item_id=owning_item),
 'sizes',(select coalesce(jsonb_agg(jsonb_build_object('id',sz.id::text,'name',sl.size,'planned',cr.pieces) order by sl.sort_order,sz.id),'[]'::jsonb)
 from garments_erp.item_size_list sz join garments_erp.size_list sl on sl.id=sz.size_list_id
 left join garments_erp.item_cut_ratio cr on cr.item_size_list_id=sz.id where sz.item_id=owning_item),
 'fabrics',(select coalesce(jsonb_agg(jsonb_build_object('id',f.id::text,'name',v.variant_name||' · '||coalesce(nullif(f.sub_part_name,''),sp.part,'Fabric Sub Part'),
 'fabric',ft.name,'consumption',f.consumption_per_piece_kg,'labDipId',f.lab_dip_id::text,
 'edition',ls.edition,'version',ls.version,'status',ls.lab_dip_status) order by f.id),'[]'::jsonb)
 from garments_erp.item_part_fabric f join garments_erp.variant_item vi on vi.id=f.variant_item_id
 join garments_erp.variant v on v.id=vi.variant_id
 join garments_erp.fabric_type ft on ft.id=f.fabric_type_id left join garments_erp.sub_part_list sp on sp.id=f.sub_part_list_id
 left join garments_erp.view_item_part_fabric_labdip_status ls on ls.item_part_fabric_id=f.id where vi.item_part_id=p_part),
 'visits',(select coalesce(jsonb_agg(jsonb_build_object('id',l.id::text,'jobId',j.id::text,'code',j.job_code,
 'stageId',j.stage_id::text,'stage',s.name,'sequence',s.sort_order,'tracked',s.track_pieces and not s.pp_stage,
 'incoming',l.handover_stock_in,'outgoing',case when l.handover_pieces is null then null else
 (select coalesce(jsonb_agg(q||jsonb_build_object('variant_item_id',q->>'variant_item_id',
 'item_size_list_id',q->>'item_size_list_id') order by n),'[]'::jsonb)
 from jsonb_array_elements(l.handover_pieces) with ordinality snapshot(q,n)) end,'current',false) order by l.id),'[]'::jsonb)
 from garments_erp.job_transition_log l join garments_erp.job j on j.id=l.from_job_id
 join garments_erp.stage s on s.id=j.stage_id where l.production_id=pid)
 || (select coalesce(jsonb_agg(jsonb_build_object('id','current','jobId',j.id::text,'code',j.job_code,
 'stageId',j.stage_id::text,'stage',s.name,'sequence',s.sort_order,'tracked',s.track_pieces and not s.pp_stage,
 'incoming',(select coalesce(jsonb_agg(jsonb_build_object('item_size_list_id',sp.item_size_list_id::text,
 'variant_item_id',vj.variant_item_id::text,'pieces_stock_in',sp.pieces_stock_in)),'[]'::jsonb)
 from garments_erp.variant_item_per_job vj join garments_erp.stage_pieces sp on sp.variant_item_per_job_id=vj.id where vj.job_id=j.id),
 'outgoing',null,'current',true)),'[]'::jsonb) from garments_erp.job j join garments_erp.stage s on s.id=j.stage_id where j.production_id=pid and j.latest)
 )) into result;
 return result;
end $$;

create or replace function public.erp_finished_goods_summary(p_sku text, p_limit integer, p_offset integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  warehouse jsonb;
begin
  if not garments_access.has_screen_permission('finishedProducts', 'view') then
    raise exception 'Finished Goods view access required' using errcode = '42501';
  end if;
  warehouse := garments_erp.finished_stock(null, p_sku, null, p_limit, p_offset);
  return jsonb_build_object(
    'sizes', coalesce((
      select jsonb_agg(row || jsonb_build_object('style_code', i.style_code, 'size', sl.size,
        'total_produced', coalesce(output.pieces, 0), 'held', coalesce(billing.held, 0),
        'sold', coalesce(billing.sold, 0), 'returned',
        (row->>'available')::numeric - (row->>'produced')::numeric - (row->>'adjusted')::numeric
          + coalesce(billing.held, 0) + coalesce(billing.sold, 0)) order by i.id, sl.sort_order, sz.id)
      from jsonb_array_elements(warehouse->'sizes') row
      join garments_erp.item_size_list sz on sz.id = (row->>'size_id')::bigint
      join garments_erp.item i on i.id = sz.item_id
      join garments_erp.size_list sl on sl.id = sz.size_list_id
      left join garments_erp.billing_quantities_by_size billing on billing.item_size_list_id = sz.id
      left join lateral (
        select min(m.completed_pieces) as pieces
        from garments_erp.item_completed_matrix(i.id) m
        where m.item_size_list_id=sz.id
      ) output on true
    ), '[]'::jsonb),
    'variations', coalesce((
      select jsonb_agg(row || jsonb_build_object('style_code', product.style_code, 'size', recipe.sizes,
        'item_type', orders.types, 'ordered', coalesce(orders.remaining, 0),
        'held', coalesce(invoices.held, 0), 'sold', coalesce(invoices.sold, 0),
        'delivered', coalesce(invoices.delivered, 0), 'available_percent',
        round(100 * (row->>'capacity')::numeric / nullif((row->>'produced_sets')::numeric, 0), 2)
      ) order by product.id)
      from jsonb_array_elements(warehouse->'variations') row
      join garments_erp.sellable_product product on product.id = (row->>'id')::bigint
      left join lateral (
        select string_agg(size.size, '-' order by size.sort_order, size.id) as sizes
        from garments_erp.size_list size
        where exists (
          select 1 from garments_erp.sellable_unit u
          join garments_erp.item_size_list sz on sz.id = u.item_size_list_id
          where u.sellable_product_id = product.id and sz.size_list_id = size.id
        )
      ) recipe on true
      left join lateral (
        select sum(line.billed_units) filter (where status.type = 'draft') as held,
          sum(line.billed_units) filter (where status.type in ('finalized', 'dispatched')) as sold,
          sum(line.billed_units) filter (where status.type = 'dispatched') as delivered
        from garments_erp.billing_item line
        join garments_erp.billing bill on bill.id = line.billing_id
        join garments_erp.billing_status_type status on status.id = bill.billing_status_type_id
        where line.sellable_product_id = product.id
      ) invoices on true
      left join lateral (
        select string_agg(distinct kind.product_type, ', ' order by kind.product_type) as types,
          sum(greatest(po.ordered_units - coalesce(dispatched.units, 0), 0))
            filter (where header.cancelled_at is null and header.po_source_type_id = garments_erp.formal_po_source_id()) as remaining
        from garments_erp.po_item po
        join garments_erp.buyer_po header on header.id = po.buyer_po_id
        left join garments_erp.product_type_list kind on kind.id = po.product_type_list_id
        left join lateral (
          select sum(line.billed_units) as units
          from garments_erp.billing_item line
          join garments_erp.billing bill on bill.id = line.billing_id
          join garments_erp.billing_status_type status on status.id = bill.billing_status_type_id
          where line.po_item_id = po.id and status.type = 'dispatched'
        ) dispatched on true
        where po.sellable_product_id = product.id
      ) orders on true
    ), '[]'::jsonb)
  );
end;
$$;
set constraints all immediate;
commit;
