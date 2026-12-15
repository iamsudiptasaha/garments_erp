-- Disposable database only. Calendar substitution is rolled back with the fixture.
begin;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000001"}',true);
do $$
declare source text; number text;
begin
  source:=pg_get_functiondef('garments_erp.generate_raw_material_po_number()'::regprocedure);
  execute replace(source,'CURRENT_DATE','date ''2079-03-31''');
  number:=garments_erp.generate_raw_material_po_number();
  if number <> 'SCPO/0001/78-79' then raise exception 'March financial year failed: %',number; end if;
  execute replace(source,'CURRENT_DATE','date ''2079-04-01''');
  number:=garments_erp.generate_raw_material_po_number();
  if number <> 'SCPO/0001/79-80' then raise exception 'April rollover failed: %',number; end if;
  if garments_erp.generate_raw_material_po_number() <> 'SCPO/0002/79-80' then raise exception 'Sequence increment failed'; end if;
  execute source;
end;
$$;
-- Existing rows remain nullable without an invented invoice description.
do $$ begin
 if exists(select 1 from garments_erp.raw_material_check_in where vendor_billed_item_name is not null) then
  raise exception 'Legacy vendor description must remain NULL in fresh fixture';
 end if;
 if has_function_privilege('authenticated','garments_erp.generate_raw_material_po_number()','execute') then
  raise exception 'Clients must not reserve PO numbers';
 end if;
end $$;
rollback;
