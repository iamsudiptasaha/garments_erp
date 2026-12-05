-- Preserve legacy trigger bodies, signatures, security mode and consumers.
-- The two inspected bodies use built-ins and qualified auth.uid(); empty paths
-- keep implicit pg_catalog resolution without trusting caller-created relations.
do $paths$
begin
  if to_regprocedure('supasheet.set_updated_at()') is not null then
    alter function supasheet.set_updated_at() set search_path = '';
  end if;
  if to_regprocedure('supasheet.set_updated_by()') is not null then
    alter function supasheet.set_updated_by() set search_path = '';
  end if;
end
$paths$;
