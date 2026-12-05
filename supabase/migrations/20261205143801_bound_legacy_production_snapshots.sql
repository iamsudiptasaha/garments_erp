-- Retain legacy endpoint identities and small-response contracts. This is a
-- transport bound for a measured memory-exhausting request, not a data limit.
begin;
do $$declare signature text;definition text;needle text;guard text:=$guard$
 if exists(select 1 from garments_erp.item_part offset 200 limit 1) or exists(select 1 from garments_erp.job offset 5000 limit 1) then
  raise exception 'Legacy whole-workspace response exceeds its safe transport bound. Reload the ERP to use paginated screens.' using errcode='54000';end if;
$guard$;begin
 foreach signature in array array['garments_erp.production_workspace()','garments_erp.production_snapshot()'] loop
  definition:=pg_get_functiondef(signature::regprocedure);
  needle:=case when signature='garments_erp.production_workspace()' then ' -- Closed table allowlist' else ' return jsonb_build_object(''records''' end;
  if position(needle in definition)=0 then raise exception 'Legacy snapshot boundary changed';end if;
  -- Existing caller authorization runs before this bound, and remains unchanged.
  execute replace(definition,needle,guard||needle);
 end loop;
end $$;
commit;
