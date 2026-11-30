begin;
do $$begin
 if exists(select 1 from information_schema.columns where table_schema='garments_erp' and table_name='variant' and column_name='item_id')
 or not exists(select 1 from garments_erp.item_part where id=984002 and parent_item_part_id=984001)
 or (select count(*) from garments_erp.variant_item where variant_id=984001)<>2
 then raise exception 'TEST: failed hierarchy migration changed legacy data or schema';end if;
end $$;
delete from garments_erp.variant_item where variant_id=984001;
delete from garments_erp.variant where id=984001;
delete from garments_erp.item_part where id=984002;
delete from garments_erp.item_part where id in(984001,984003);
delete from garments_erp.item where id in(984001,984002);
delete from garments_erp.part_list where id=984001;
commit;
