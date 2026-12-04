create table erp_sandbox.future_record(id bigint generated always as identity primary key);
create function erp_sandbox.future_lookup() returns integer language sql as $$ select 1 $$;
do $$
declare browser_role text; operation text;
begin
  if (select count(*) from erp_sandbox.item)<>1 or
     (select count(*) from erp_sandbox.item_part)<>1 then
    raise exception 'Retirement lost data';
  end if;
  if (select name from erp_sandbox.item where id=1)<>'synthetic retained item' then
    raise exception 'Retirement changed data';
  end if;
  if not (select relrowsecurity from pg_class where oid='erp_sandbox.item'::regclass) then
    raise exception 'Retired table has no RLS';
  end if;
  foreach browser_role in array array['anon','authenticated'] loop
    if has_schema_privilege(browser_role,'erp_sandbox','USAGE') or
       has_table_privilege(browser_role,'erp_sandbox.item','SELECT,INSERT,UPDATE,DELETE') or
       has_sequence_privilege(browser_role,'erp_sandbox.item_id_seq','USAGE,SELECT,UPDATE') or
       has_function_privilege(browser_role,'erp_sandbox.test_lookup()','EXECUTE') or
       has_table_privilege(browser_role,'erp_sandbox.future_record','SELECT,INSERT,UPDATE,DELETE') or
       has_sequence_privilege(browser_role,'erp_sandbox.future_record_id_seq','USAGE,SELECT,UPDATE') then
      raise exception 'Retired privileges remain for %',browser_role;
    end if;
    execute format('set local role %I',browser_role);
    foreach operation in array array[
      'select * from erp_sandbox.item',
      'insert into erp_sandbox.item(name) values(''unauthorized'')',
      'update erp_sandbox.item set name=''unauthorized''',
      'delete from erp_sandbox.item',
      'select erp_sandbox.test_lookup()',
      'select erp_sandbox.future_lookup()',
      'select nextval(''erp_sandbox.item_id_seq'')'
    ] loop
      begin
        execute operation;
        raise exception 'Unexpected successful sandbox operation';
      exception when insufficient_privilege then null;
      end;
    end loop;
    reset role;
  end loop;
  set local role service_role;
  perform id from erp_sandbox.item;
  reset role;
  -- FK semantics and owner maintenance remain; no object is dropped.
  begin
    insert into erp_sandbox.item_part values(2,999);
    raise exception 'Retirement removed FK enforcement';
  exception when foreign_key_violation then null;
  end;
end $$;
rollback;
