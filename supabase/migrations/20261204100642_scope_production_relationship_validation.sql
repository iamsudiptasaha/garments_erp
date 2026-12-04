-- Same four production invariants, scoped to the old/new records' Jobs.
-- Forward only; no quantity rule, permission, identity or history change.
begin;
set local lock_timeout='10s';
lock table garments_erp.production,garments_erp.job,garments_erp.variant_item_per_job,
 garments_erp.stage_pieces,garments_erp.variant_item,garments_erp.item_part,
 garments_erp.item_size_list,garments_erp.stage,garments_erp.challan_job_item,
 garments_erp.challan_job_item_pieces in share row exclusive mode;

-- Fail on pre-existing invalid data; never hide it by narrowing validation.
do $$ begin
 if exists(select 1 from garments_erp.variant_item_per_job l join garments_erp.job j on j.id=l.job_id
  join garments_erp.production pr on pr.id=j.production_id join garments_erp.variant_item vi on vi.id=l.variant_item_id
  where pr.item_part_id<>vi.item_part_id)
 or exists(select 1 from garments_erp.stage_pieces p join garments_erp.variant_item_per_job l on l.id=p.variant_item_per_job_id
  join garments_erp.variant_item vi on vi.id=l.variant_item_id join garments_erp.item_part ip on ip.id=vi.item_part_id
  join garments_erp.item_size_list sz on sz.id=p.item_size_list_id where ip.item_id<>sz.item_id)
 or exists(select 1 from garments_erp.stage_pieces p join garments_erp.variant_item_per_job l on l.id=p.variant_item_per_job_id
  join garments_erp.job j on j.id=l.job_id join garments_erp.stage s on s.id=j.stage_id where s.pp_stage or not s.track_pieces)
 or exists(select 1 from garments_erp.challan_job_item_pieces p join garments_erp.challan_job_item c on c.id=p.challan_job_item_id
  join garments_erp.variant_item_per_job l on l.id=c.variant_item_per_job_id join garments_erp.variant_item vi on vi.id=l.variant_item_id
  join garments_erp.item_part ip on ip.id=vi.item_part_id join garments_erp.item_size_list sz on sz.id=p.item_size_list_id
  where ip.item_id<>sz.item_id)
 then raise exception 'Resolve invalid production relationships before scoped validation';end if;
end $$;

-- Existing unique keys cover the forward Job -> assignment -> quantity path.
-- These reverse indexes bound the existing Size/Variant mutation trigger paths.
create index stage_pieces_size_validation_idx on garments_erp.stage_pieces(item_size_list_id);
create index assignment_variant_validation_idx on garments_erp.variant_item_per_job(variant_item_id,job_id);
create index challan_piece_size_validation_idx on garments_erp.challan_job_item_pieces(item_size_list_id);

create or replace function garments_erp.check_production_variant_links() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
 o jsonb; n jsonb; ids bigint[]; jobs bigint[];
begin
 if tg_op<>'INSERT' then o:=to_jsonb(old);end if;
 if tg_op<>'DELETE' then n:=to_jsonb(new);end if;
 select array_agg(distinct (r->>'id')::bigint) into ids from (values(o),(n)) rows(r) where r->>'id' is not null;
 case tg_table_name
 when 'production' then
  select array_agg(j.id) into jobs from garments_erp.job j where j.production_id=any(ids);
 when 'job' then jobs:=ids;
 when 'variant_item_per_job' then
  select array_agg(distinct (r->>'job_id')::bigint) into jobs from (values(o),(n)) rows(r) where r->>'job_id' is not null;
 when 'variant_item' then
  select array_agg(distinct l.job_id) into jobs from garments_erp.variant_item_per_job l where l.variant_item_id=any(ids);
 when 'item_part' then
  select array_agg(j.id) into jobs from garments_erp.production pr join garments_erp.job j on j.production_id=pr.id where pr.item_part_id=any(ids);
 when 'stage' then
  select array_agg(j.id) into jobs from garments_erp.job j where j.stage_id=any(ids);
 when 'item_size_list' then
  select array_agg(distinct job_id) into jobs from (
   select l.job_id from garments_erp.stage_pieces p join garments_erp.variant_item_per_job l on l.id=p.variant_item_per_job_id where p.item_size_list_id=any(ids)
   union all
   select l.job_id from garments_erp.challan_job_item_pieces p join garments_erp.challan_job_item c on c.id=p.challan_job_item_id
    join garments_erp.variant_item_per_job l on l.id=c.variant_item_per_job_id where p.item_size_list_id=any(ids)
  ) affected;
 when 'stage_pieces' then
  select array_agg(distinct l.job_id) into jobs from garments_erp.variant_item_per_job l
   where l.id in ((o->>'variant_item_per_job_id')::bigint,(n->>'variant_item_per_job_id')::bigint);
 when 'challan_job_item' then
  select array_agg(distinct l.job_id) into jobs from garments_erp.variant_item_per_job l
   where l.id in ((o->>'variant_item_per_job_id')::bigint,(n->>'variant_item_per_job_id')::bigint);
 when 'challan_job_item_pieces' then
  select array_agg(distinct l.job_id) into jobs from garments_erp.challan_job_item c
   join garments_erp.variant_item_per_job l on l.id=c.variant_item_per_job_id
   where c.id in ((o->>'challan_job_item_id')::bigint,(n->>'challan_job_item_id')::bigint);
 else raise exception 'Unreviewed production relationship trigger source';
 end case;
 if coalesce(cardinality(jobs),0)=0 then return null;end if;
 if exists(select 1 from garments_erp.variant_item_per_job l join garments_erp.job j on j.id=l.job_id
   join garments_erp.production pr on pr.id=j.production_id join garments_erp.variant_item vi on vi.id=l.variant_item_id
   where l.job_id=any(jobs) and pr.item_part_id<>vi.item_part_id)
 then raise exception 'Job variants must belong to the production item part';end if;
 if exists(select 1 from garments_erp.variant_item_per_job l join garments_erp.stage_pieces p on p.variant_item_per_job_id=l.id
   join garments_erp.variant_item vi on vi.id=l.variant_item_id join garments_erp.item_part ip on ip.id=vi.item_part_id
   join garments_erp.item_size_list sz on sz.id=p.item_size_list_id where l.job_id=any(jobs) and ip.item_id<>sz.item_id)
 then raise exception 'Stage size must belong to the job item';end if;
 if exists(select 1 from garments_erp.variant_item_per_job l join garments_erp.stage_pieces p on p.variant_item_per_job_id=l.id
   join garments_erp.job j on j.id=l.job_id join garments_erp.stage s on s.id=j.stage_id
   where l.job_id=any(jobs) and (s.pp_stage or not s.track_pieces))
 then raise exception 'This stage does not track production pieces';end if;
 if exists(select 1 from garments_erp.variant_item_per_job l join garments_erp.challan_job_item c on c.variant_item_per_job_id=l.id
   join garments_erp.challan_job_item_pieces p on p.challan_job_item_id=c.id
   join garments_erp.variant_item vi on vi.id=l.variant_item_id join garments_erp.item_part ip on ip.id=vi.item_part_id
   join garments_erp.item_size_list sz on sz.id=p.item_size_list_id where l.job_id=any(jobs) and ip.item_id<>sz.item_id)
 then raise exception 'Challan size must belong to the line item';end if;
 return null;
end $$;
-- Production read latency is CPU dominated: compute each immutable snapshot
-- document once, then reuse that identical JSON for the established revision.
CREATE OR REPLACE FUNCTION garments_erp.production_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if not garments_access.has_screen_permission('productionJobs','view') then raise exception 'Production access required' using errcode='42501';end if;
 return jsonb_build_object('records',(with documents as materialized (select p.id,garments_erp.production_document(p.id) document from garments_erp.production p) select coalesce(jsonb_agg(document||jsonb_build_object('revision',md5(document::text)) order by id),'[]') from documents),
 'stages',(select coalesce(jsonb_agg(garments_erp.fabric_json('stage',to_jsonb(s)) order by sort_order),'[]') from garments_erp.stage s),
 'statuses',(select coalesce(jsonb_agg(garments_erp.fabric_json('item_status_list',to_jsonb(s)) order by id),'[]') from garments_erp.item_status_list s),
 'flags',(select coalesce(jsonb_agg(garments_erp.fabric_json('flags_list',to_jsonb(f)) order by id),'[]') from garments_erp.flags_list f),
 'employees',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id::text,'name',c.company_name,'code',e.employee_code) order by e.id),'[]')
   from garments_erp.employee_with_status e join garments_erp.contacts c on c.id=e.contacts_id where e.is_active),
 'verifiers',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id::text,'name',c.company_name,'email',a.email) order by e.id),'[]')
   from garments_erp.employee_with_status e join garments_erp.contacts c on c.id=e.contacts_id
   join garments_access.app_user u on u.employee_id=e.id join auth.users a on a.id=u.user_id
   where garments_access.production_user_allowed(u.user_id,'edit')));
end $function$;
commit;
