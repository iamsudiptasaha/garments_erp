begin;
set local lock_timeout = '10s';
-- Reconcile titles entered by legacy editors after the original backfill. Existing
-- FK choices take precedence. Historical text and every attachment remain intact.
insert into garments_erp.supporting_document_type(name)
select title from (
 select supporting_document_1_title title from garments_erp.employee where supporting_document_type_id_1 is null
 union select supporting_document_2_title from garments_erp.employee where supporting_document_type_id_2 is null
) legacy where nullif(btrim(title),'') is not null
on conflict(name) do nothing;
alter table garments_erp.employee disable trigger guard_archived_employee;
alter table garments_erp.employee disable trigger "00_stamp_employee_operator";
alter table garments_erp.employee disable trigger zz_stamp_updated_at;
update garments_erp.employee e set
 supporting_document_type_id_1=coalesce(e.supporting_document_type_id_1,(select id from garments_erp.supporting_document_type where name=e.supporting_document_1_title)),
 supporting_document_type_id_2=coalesce(e.supporting_document_type_id_2,(select id from garments_erp.supporting_document_type where name=e.supporting_document_2_title))
where (supporting_document_type_id_1 is null and nullif(btrim(supporting_document_1_title),'') is not null)
 or (supporting_document_type_id_2 is null and nullif(btrim(supporting_document_2_title),'') is not null);
alter table garments_erp.employee enable trigger guard_archived_employee;
alter table garments_erp.employee enable trigger "00_stamp_employee_operator";
alter table garments_erp.employee enable trigger zz_stamp_updated_at;
comment on column garments_erp.employee.supporting_document_1_title is 'Historical text only; not writable through Employee commands. Display the linked supporting_document_type name.';
comment on column garments_erp.employee.supporting_document_2_title is 'Historical text only; not writable through Employee commands. Display the linked supporting_document_type name.';

CREATE OR REPLACE FUNCTION garments_erp.save_employee(p_payload jsonb, p_proof uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare eid bigint:=nullif(p_payload->>'id','')::bigint; v bigint; row garments_erp.employee; proof garments_erp.employee_attestation; d jsonb:=p_payload->'draft'; expected text:=p_payload->>'expected'; action text:=case when eid is null then 'create' else 'edit' end; e garments_erp.employee;
begin
 if not garments_access.has_screen_permission('employees',action) then raise exception 'Employee write access required' using errcode='42501';end if;
 if pg_column_size(p_payload)>100000 or jsonb_typeof(d)<>'object' then raise exception 'Invalid employee document';end if;
 if exists(select 1 from jsonb_object_keys(d) k where k<>'employee') or jsonb_typeof(d->'employee')<>'object'
 or exists(select 1 from jsonb_object_keys(d->'employee') k where not k=any(array['contacts_id','contact_purpose_id','contacts_emergency_id','contact_purpose_emergency_id','date_of_joining','date_of_birth','gender_id','blood_group_id','type_of_employment_id','supporting_document_type_id_1','supporting_document_type_id_2'])) then raise exception 'Unsupported employee field';end if;
 if nullif(d->'employee'->>'contacts_id','') is null or nullif(d->'employee'->>'contact_purpose_id','') is null then raise exception 'Select employee contact and purpose';end if;
 if nullif(d->'employee'->>'contact_purpose_emergency_id','') is not null and nullif(d->'employee'->>'contacts_emergency_id','') is null then raise exception 'Select an emergency contact before its purpose';end if;
 if eid is not null then
  select * into row from garments_erp.employee where id=eid for update;
  if not found then raise exception 'Employee no longer exists';end if;
  if md5(garments_erp.employee_document(eid)::text) is distinct from expected then raise exception 'Employee changed. Reload before saving.' using errcode='40001';end if;
 end if;
 select employee_id into v from garments_access.app_user where user_id=auth.uid();
 if v is null then raise exception 'An operator employee link is required' using errcode='42501';end if;
 select * into e from jsonb_populate_record(null::garments_erp.employee,(select jsonb_object_agg(k,case when val='""'::jsonb then 'null'::jsonb else val end) from jsonb_each(d->'employee') x(k,val)));
 if e.date_of_birth>current_date then raise exception 'Date of birth cannot be in the future';end if;
 if e.supporting_document_type_id_1 is not null and not exists(select 1 from garments_erp.supporting_document_type where id=e.supporting_document_type_id_1) then
  raise exception 'Document 1 type is unavailable. Reload employees.' using errcode='23503';
 end if;
 if e.supporting_document_type_id_2 is not null and not exists(select 1 from garments_erp.supporting_document_type where id=e.supporting_document_type_id_2) then
  raise exception 'Document 2 type is unavailable. Reload employees.' using errcode='23503';
 end if;
 if eid is null then
  insert into garments_erp.employee(contacts_id,contact_purpose_id) values(e.contacts_id,e.contact_purpose_id) returning id into eid;
 end if;
 update garments_erp.employee set contacts_id=e.contacts_id,contact_purpose_id=e.contact_purpose_id,contacts_emergency_id=e.contacts_emergency_id,contact_purpose_emergency_id=e.contact_purpose_emergency_id,
 date_of_joining=e.date_of_joining,date_of_birth=e.date_of_birth,gender_id=e.gender_id,blood_group_id=e.blood_group_id,type_of_employment_id=e.type_of_employment_id,
 supporting_document_type_id_1=case when d->'employee' ? 'supporting_document_type_id_1' then e.supporting_document_type_id_1 else row.supporting_document_type_id_1 end,
 supporting_document_type_id_2=case when d->'employee' ? 'supporting_document_type_id_2' then e.supporting_document_type_id_2 else row.supporting_document_type_id_2 end where id=eid;

 insert into garments_access.app_activity_log(actor_user_id,action,target_type,target_id,details) values(auth.uid(),'Saved employee','employee',eid::text,jsonb_build_object('verified_by_employee_id',v::text));
 return garments_erp.employee_snapshot() || jsonb_build_object('_saved_id', eid::text);
end $function$;

commit;
