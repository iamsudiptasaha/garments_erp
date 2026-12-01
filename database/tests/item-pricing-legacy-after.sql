-- Historical prices remain intact and receive no invented costing references.
do $$declare saved_price bigint;begin
 select v.id into strict saved_price from garments_erp.item_in_store_price v join garments_erp.sellable_product p on p.id=v.sellable_product_id where p.sku='HIERARCHY-LEGACY-MIGRATION' and v.version='historical-v1' and v.price_per_piece=120 and v.date=date '2026-11-01';
 if exists(select 1 from garments_erp.sellable_product_price_costing where item_in_store_price_id=saved_price) then raise exception 'TEST: fabricated legacy costing association';end if;
 delete from garments_erp.item_in_store_price where id=saved_price;
 delete from garments_erp.sellable_product where sku='HIERARCHY-LEGACY-MIGRATION';
 delete from garments_erp.price_type where name='Hierarchy legacy migration';
end $$;
