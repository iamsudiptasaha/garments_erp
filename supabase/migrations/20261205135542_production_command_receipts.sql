-- A receipt and its existing business command commit in the same transaction.
begin;
create table garments_erp.production_command_receipt(
 actor uuid not null references auth.users(id),request_id uuid not null,
 command text not null,request_hash text not null,part_id bigint not null references garments_erp.item_part(id),
 created_at timestamptz not null default now(),primary key(actor,request_id));
alter table garments_erp.production_command_receipt enable row level security;
revoke all on garments_erp.production_command_receipt from public,anon,authenticated;
-- Keep receipts compact: no duplicate workspace JSON or submitted quantity matrix.
-- Replay returns a fresh record projection under current permissions.
create function garments_erp.production_receipt_response(p_part bigint) returns jsonb
language sql stable security invoker set search_path='' as $$select garments_erp.production_workspace_scope(array[p_part])$$;
revoke all on function garments_erp.production_receipt_response(bigint) from public,anon,authenticated;
create function public.erp_production_command(p_request uuid,p_command text,p_args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare previous garments_erp.production_command_receipt; result jsonb;part bigint;request_hash text:=encode(extensions.digest(p_args::text,'sha256'),'hex');
begin
 if p_request is null or p_command is null or p_command not in ('board','task','move') or p_args is null or pg_column_size(p_args)>1000000 then raise exception 'Invalid Production request';end if;
 if not garments_access.has_screen_permission('productionJobs','view') then raise exception 'Production access required' using errcode='42501';end if;
 if p_command='board' and (not p_args?&array['p_id','p_expected','p_assignees','p_flags'] or jsonb_typeof(p_args->'p_assignees') is distinct from 'array' or jsonb_typeof(p_args->'p_flags') is distinct from 'array') then raise exception 'Invalid board request';end if;
 if p_command='task' and (not p_args?&array['p_id','p_expected','p_job','p_status','p_due','p_assignees','p_flags','p_checklist','p_expected_checklist'] or jsonb_typeof(p_args->'p_assignees') is distinct from 'array' or jsonb_typeof(p_args->'p_flags') is distinct from 'array') then raise exception 'Invalid task request';end if;
 -- Concurrent retries wait for the original transaction, then return its receipt.
 perform pg_catalog.pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||p_request::text,7351));
 select * into previous from garments_erp.production_command_receipt where actor=auth.uid() and request_id=p_request;
 if found then
  if previous.command<>p_command or previous.request_hash is distinct from request_hash then raise exception 'Request identity already used for another command' using errcode='22023';end if;
  return garments_erp.production_receipt_response(previous.part_id);
 end if;
 -- A committed retry is a read; new mutations still require current write access.
 if not garments_access.has_screen_permission('productionJobs',case when p_command='move' and p_args->'p_payload'->>'action'='start' then 'create' else 'edit' end) then raise exception 'Production write access required' using errcode='42501';end if;
 if p_command='board' then
  result:=garments_erp.save_production_board((p_args->>'p_id')::bigint,p_args->>'p_expected',array(select value::bigint from jsonb_array_elements_text(p_args->'p_assignees')),array(select value::bigint from jsonb_array_elements_text(p_args->'p_flags')));
 elsif p_command='task' then
  result:=garments_erp.edit_production_task((p_args->>'p_id')::bigint,p_args->>'p_expected',(p_args->>'p_job')::bigint,(p_args->>'p_status')::bigint,(p_args->>'p_due')::date,
   array(select value::bigint from jsonb_array_elements_text(p_args->'p_assignees')),array(select value::bigint from jsonb_array_elements_text(p_args->'p_flags')),p_args->'p_checklist',p_args->'p_expected_checklist');
 else
  result:=garments_erp.move_production(p_args->'p_payload',(p_args->>'p_proof')::uuid);
  select item_part_id into part from garments_erp.production where id=(result->>'production_id')::bigint;
  result:=garments_erp.production_workspace_scope(array[part]);
 end if;
 part:=(result->'item_part'->0->>'id')::bigint;
 insert into garments_erp.production_command_receipt(actor,request_id,command,request_hash,part_id) values(auth.uid(),p_request,p_command,request_hash,part);
 return result;
end $$;
create function public.erp_production_request_status(p_request uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;begin
 if not garments_access.has_screen_permission('productionJobs','view') then raise exception 'Production access required' using errcode='42501';end if;
 select jsonb_build_object('status','committed','response',garments_erp.production_receipt_response(part_id)) into result from garments_erp.production_command_receipt where actor=auth.uid() and request_id=p_request;
 -- Absence does not assert rollback: an original request may still be running.
 return coalesce(result,jsonb_build_object('status','unknown','requestId',p_request));
end $$;
revoke all on function public.erp_production_command(uuid,text,jsonb),public.erp_production_request_status(uuid) from public,anon;
grant execute on function public.erp_production_command(uuid,text,jsonb),public.erp_production_request_status(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
