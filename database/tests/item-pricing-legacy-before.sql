-- Disposable migration fixture: pricing history before associations existed.
insert into garments_erp.sellable_product(sku,name) values('HIERARCHY-LEGACY-MIGRATION','Historical pricing fixture');
insert into garments_erp.price_type(name) values('Hierarchy legacy migration');
insert into garments_erp.item_in_store_price(sellable_product_id,price_type_id,version,price_per_piece,date)
select p.id,t.id,'historical-v1',120,date '2026-11-01' from garments_erp.sellable_product p cross join garments_erp.price_type t where p.sku='HIERARCHY-LEGACY-MIGRATION' and t.name='Hierarchy legacy migration';
