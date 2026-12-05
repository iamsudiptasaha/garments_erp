begin;
create schema if not exists supasheet;
create function supasheet.set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create function supasheet.set_updated_by() returns trigger language plpgsql as $$
begin if auth.uid() is not null then new.updated_by := auth.uid(); end if; return new; end $$;
create table supasheet.trigger_acceptance(id integer primary key, updated_at timestamptz, updated_by uuid);
create trigger stamp before insert or update on supasheet.trigger_acceptance
for each row execute function supasheet.set_updated_at();
create trigger actor before insert or update on supasheet.trigger_acceptance
for each row execute function supasheet.set_updated_by();
