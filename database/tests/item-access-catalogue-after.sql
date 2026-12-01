-- The hierarchy transfer changes metadata ceilings, never role grants or RLS.
do $$
declare actual jsonb;
begin
 select jsonb_object_agg(r.key,jsonb_build_array(m.relation_type,m.can_view,m.can_create,m.can_edit,m.can_delete)) into actual
 from garments_access.app_resource_table m
 join garments_access.app_resource r on r.id=m.app_resource_id
 join garments_access.app_db_table t on t.id=m.app_db_table_id
 where r.key in ('productionItems','productionDesigns') and t.schema_name='garments_erp' and t.table_name='variant';
 if actual is distinct from '{"productionItems":["detail",true,true,true,true],"productionDesigns":["lookup",true,false,false,false]}'::jsonb
 then raise exception 'TEST: Item-owned Variant detail/lookup ceilings differ: %',actual;end if;
 if not exists(select 1 from pg_constraint where conrelid='garments_access.app_resource_table'::regclass
   and conname='app_resource_table_relation_type_check' and convalidated
   and pg_get_constraintdef(oid) = 'CHECK ((relation_type = ANY (ARRAY[''primary''::text, ''detail''::text, ''lookup''::text, ''report_source''::text])))')
 then raise exception 'TEST: production relation-type constraint changed';end if;
 if has_table_privilege('authenticated','garments_access.app_resource_table','insert,update,delete')
 or not (select relrowsecurity from pg_class where oid='garments_access.app_resource_table'::regclass)
 then raise exception 'TEST: access catalogue boundary weakened';end if;
end $$;
