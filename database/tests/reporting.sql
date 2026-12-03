begin;
-- Fresh replay has empty input; populated clones retain all existing business rows.
do $$
declare purpose bigint; contact bigint; brand bigint; dyer bigint; c bigint; mapping bigint; edition bigint; version bigint; failed bigint; initial bigint; result jsonb;
begin
 if not exists(select 1 from garments_erp.color_map) and public.get_lab_dip_report()<>'[]'::jsonb then raise exception 'Empty reporting source mismatch'; end if;
 insert into garments_erp.contact_purpose(type) values('Reporting synthetic') returning id into purpose;
 insert into garments_erp.contacts(company_name) values('Reporting synthetic') returning id into contact;
 insert into garments_erp.brand_list(contacts_id,contact_purpose_id,brand) values(contact,purpose,'Example Brand') returning id into brand;
 insert into garments_erp.dyer(contacts_id,contact_purpose_id) values(contact,purpose) returning id into dyer;
 insert into garments_erp.color_map(name) values('REPORT_CI A Unlinked');
 insert into garments_erp.color_map(name,pantone_code) values('REPORT_CI B Linked','19-4052') returning id into c;
 insert into garments_erp.color_map_by_brand(color_map_id,brand_list_id) values(c,brand) returning id into mapping;
 -- Insert editions in reverse display order to assert aggregate ordering.
 insert into garments_erp.lab_dip(edition,color_map_by_brand_id,dyer_id) values(2,mapping,dyer);
 insert into garments_erp.lab_dip(edition,color_map_by_brand_id,dyer_id) values(1,mapping,dyer) returning id into edition;
 insert into garments_erp.lab_dip_version_status(status,sort_order) values('At Dyer',1),('Failed',3) on conflict(sort_order) do nothing;
 select id into initial from garments_erp.lab_dip_version_status where sort_order=1;
 select id into failed from garments_erp.lab_dip_version_status where sort_order=3;
 insert into garments_erp.lab_dip_version(lab_dip_id,version) values(edition,1) returning id into version;
 insert into garments_erp.lab_dip_version_item(lab_dip_version_id,lab_dip_status_id) values(version,initial),(version,failed);
 insert into garments_erp.lab_dip_version(lab_dip_id,version) values(edition,2) returning id into version;
 insert into garments_erp.lab_dip_version_item(lab_dip_version_id,lab_dip_status_id) values(version,initial);
 insert into garments_erp.color_map(name) values('REPORT_CI C Brand only') returning id into c;
 insert into garments_erp.color_map_by_brand(color_map_id,brand_list_id) values(c,brand);
 select jsonb_agg(value order by ordinality) into result from jsonb_array_elements(public.get_lab_dip_report()) with ordinality where value->>'colour' like 'REPORT_CI %';
 if jsonb_array_length(result)<>5
 or result->0<>jsonb_build_object('colour','REPORT_CI A Unlinked','pantone_code',null,'brand',null,'edition',null,'version',null,'current_status',null)
 or result->1<>jsonb_build_object('colour','REPORT_CI B Linked','pantone_code','19-4052','brand','Example Brand','edition',1,'version',1,'current_status',(select status from garments_erp.lab_dip_version_status where id=failed))
 or result->2<>jsonb_build_object('colour','REPORT_CI B Linked','pantone_code','19-4052','brand','Example Brand','edition',1,'version',2,'current_status',(select status from garments_erp.lab_dip_version_status where id=initial))
 or result->3<>jsonb_build_object('colour','REPORT_CI B Linked','pantone_code','19-4052','brand','Example Brand','edition',2,'version',null,'current_status',null)
 or result->4<>jsonb_build_object('colour','REPORT_CI C Brand only','pantone_code',null,'brand','Example Brand','edition',null,'version',null,'current_status',null)
 then raise exception 'Reporting left joins, current statuses, columns or ordering mismatch: %',result; end if;
end $$;
rollback;
