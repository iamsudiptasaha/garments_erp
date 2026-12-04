select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001"}',true);
set local search_path=pg_temp,public;
insert into supasheet.trigger_acceptance(id) values(1);
do $$ begin
  if not exists(select 1 from supasheet.trigger_acceptance where updated_at=now()
    and updated_by='00000000-0000-4000-8000-000000000001') then
    raise exception 'Legacy trigger attribution or timestamp changed';
  end if;
  if (select count(*) from pg_proc where oid in ('supasheet.set_updated_at()'::regprocedure,
      'supasheet.set_updated_by()'::regprocedure) and proconfig @> array['search_path=""'] and not prosecdef) <>2 then
    raise exception 'Search path not pinned or invoker semantics changed';
  end if;
end $$;
rollback;
