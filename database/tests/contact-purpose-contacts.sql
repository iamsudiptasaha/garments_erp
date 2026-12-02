begin;
insert into garments_erp.contact_purpose(id,type) values (987321,'CI linked Contacts audit');
insert into garments_erp.yarn_supplier(id,contact_purpose_id,contacts_id)
select 987321+n,987321,900001 from generate_series(1,52) n;
insert into garments_erp.knitter(id,contact_purpose_id,contacts_id) values (987321,987321,900001);
update garments_erp.employee set contact_purpose_id=987321,contact_purpose_emergency_id=987321,
  contacts_emergency_id=900002 where id=900001;
insert into garments_erp.brand_list(id,brand,contact_purpose_id,contacts_id) values (987321,'CI relationship brand',987321,900001);
insert into garments_erp.buyer_list(id,buyer_name,brand_list_id,contact_purpose_id,contacts_id) values (987321,'CI relationship buyer',987321,987321,900001);
insert into garments_erp.job_worker(id,contact_purpose_id,contacts_id) values (987321,987321,900001);
insert into garments_erp.transporter(id,contact_purpose_id,contacts_id) values (987321,987321,900001);
insert into garments_erp.contact_purpose(id,type) values(987322,'CI paged unique Contacts');
insert into garments_erp.contacts(id,company_name,is_company)
select 989000+n,'Server Contact '||lpad(n::text,2,'0'),true from generate_series(1,51) n;
insert into garments_erp.yarn_supplier(id,contact_purpose_id,contacts_id)
select 989000+n,987322,989000+n from generate_series(1,51) n;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000001"}',true);
do $$
declare result jsonb; second jsonb; workspace jsonb;
begin
  result := public.erp_contact_purpose_contacts(987321);
  if (result->>'role_records')::int<>58 or (result->>'relationships')::int<>59
    or (result->>'contacts')::int<>2 or (result->>'total')::int<>59
    or jsonb_array_length(result->'records')<>50 then raise exception 'Role/link/Contact counts or page limit incorrect: %',result; end if;
  second := public.erp_contact_purpose_contacts(987321,'{}',50);
  if jsonb_array_length(second->'records')<>9 or exists (
    select from jsonb_array_elements(result->'records') a join jsonb_array_elements(second->'records') b on a->>'id'=b->>'id'
  ) then raise exception 'Pagination overlaps or lost relationships'; end if;
  select value into workspace from jsonb_array_elements(public.erp_contact_purpose_workspace()) where value->>'id'='987321';
  if workspace->>'uses'<>result->>'role_records' then raise exception 'Workspace role count differs'; end if;
  result := public.erp_contact_purpose_contacts(987321,'{"filters":[{"id":"relationship","operator":"is","value":"Emergency contact"}]}');
  if (result->>'total')::int<>1 or result#>>'{records,0,contact_id}'<>'900002' then raise exception 'Emergency FK lost or joined to primary Contact'; end if;
  result := public.erp_contact_purpose_contacts(987321,'{"search":"CI relationship buyer"}');
  if (result->>'total')::int<>1 or result#>>'{records,0,relationship}'<>'Buyer' then raise exception 'Global server search failed'; end if;
  result := public.erp_contact_purpose_contacts(987321,'{"sorting":[{"id":"relationship","desc":true}]}');
  if result#>>'{records,0,relationship}'<>'Yarn supplier' then raise exception 'Server sorting failed'; end if;
  result := public.erp_contact_purpose_contacts(987321,'{"sorting":[{"id":"relationship","desc":false}]}');
  if result#>>'{records,0,relationship}'<>'Brand' then raise exception 'Ascending server sorting failed'; end if;
  result := public.erp_contact_purpose_contacts(987321,'{"view":"contacts","sorting":[{"id":"name","desc":false},{"id":"alias","desc":true}]}');
  if result->>'total'<>'2' or result->>'role_records'<>'58' or result->>'relationships'<>'59'
    or jsonb_array_length(result->'records')<>2 or not (result#>'{records,0}' ?& array['name','is_company','gst','alias','people','details']) then
    raise exception 'Contacts projection or counts incorrect: %',result; end if;
  second := public.erp_contact_purpose_contacts(987321,'{"view":"contacts"}',1);
  if jsonb_array_length(second->'records')<>1 then raise exception 'Contacts offset ignored'; end if;
  result := public.erp_contact_purpose_contacts(987321,'{"view":"contacts","search":"no-such-contact-pr99"}');
  if result->>'total'<>'0' or result->>'role_records'<>'0' or result->>'relationships'<>'0' or result->>'contacts'<>'0' then
    raise exception 'Filtered counts not scoped: %',result; end if;
  result := public.erp_contact_purpose_contacts(987322,'{"view":"contacts","sorting":[{"id":"name","desc":true},{"id":"alias","desc":false}]}');
  second := public.erp_contact_purpose_contacts(987322,'{"view":"contacts","sorting":[{"id":"name","desc":true},{"id":"alias","desc":false}]}',50);
  if result->>'total'<>'51' or jsonb_array_length(result->'records')<>50 or jsonb_array_length(second->'records')<>1
    or result#>>'{records,0,name}'<>'Server Contact 51' or second#>>'{records,0,name}'<>'Server Contact 01' then
    raise exception 'Global Contacts sort/pagination failed'; end if;
  result := public.erp_contact_purpose_contacts(987322,'{"view":"contacts","filters":[{"id":"name","operator":"contains","value":"Server Contact 05"},{"id":"is_company","operator":"is","value":"Yes"}]}');
  if result->>'total'<>'1' or result->>'relationships'<>'1' or result#>>'{records,0,name}'<>'Server Contact 05' then
    raise exception 'Contacts AND filters/count scope failed'; end if;
  begin perform public.erp_contact_purpose_contacts(987321,'{"sorting":[{"id":"secret;drop table contacts","desc":false}]}');
    raise exception 'Unknown sort accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.erp_contact_purpose_contacts(987321,'{}',-1);
    raise exception 'Negative offset accepted'; exception when invalid_parameter_value then null; end;
end $$;
reset role;
insert into garments_access.app_role_resource_permission(app_role_id,app_resource_id,can_view)
select role.id,r.id,true from garments_access.app_role role,garments_access.app_resource r
where role.key='ci_viewer' and r.key in ('contactCategories','materialContacts')
on conflict(app_role_id,app_resource_id) do update set can_view=true;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000002"}',true);
do $$ begin
  if public.erp_contact_purpose_contacts(987321)->>'total'<>'0' then raise exception 'Restricted role relationships leaked'; end if;
end $$;
reset role;
insert into garments_access.app_role_resource_permission(app_role_id,app_resource_id,can_view)
select role.id,r.id,true from garments_access.app_role role,garments_access.app_resource r
where role.key='ci_viewer' and r.key='suppliers' on conflict(app_role_id,app_resource_id) do update set can_view=true;
set local role authenticated;
do $$ declare result jsonb; begin
  result:=public.erp_contact_purpose_contacts(987321);
  if result->>'total'<>'53' or result->>'contacts'<>'1' then raise exception 'Supplier-only permission scope incorrect: %',result; end if;
  result:=public.erp_contact_purpose_contacts(987321,'{"view":"contacts"}');
  if result->>'total'<>'1' or result->>'role_records'<>'53' or result->>'relationships'<>'53' then raise exception 'Restricted Contacts scope incorrect: %',result; end if;
  begin perform garments_erp.contact_purpose_links(); raise exception 'Internal helper exposed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
update garments_access.app_role_resource_permission set can_view=false where app_role_id=(select id from garments_access.app_role where key='ci_viewer') and app_resource_id=(select id from garments_access.app_resource where key='materialContacts');
set local role authenticated;
do $$ begin
  begin perform public.erp_contact_purpose_contacts(987321); raise exception 'Missing Contacts permission accepted'; exception when insufficient_privilege then null; end;
end $$;
set local role anon;
do $$ begin
  begin perform public.erp_contact_purpose_contacts(987321); raise exception 'Anonymous request accepted'; exception when insufficient_privilege then null; end;
end $$;
rollback;
