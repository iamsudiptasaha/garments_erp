-- Old-model data must stop the forward migration without being rewritten.
begin;
insert into garments_erp.item(id,style_code) values(984001,'Hierarchy migration A'),(984002,'Hierarchy migration B');
insert into garments_erp.part_list(id,part) values(984001,'Hierarchy migration part');
insert into garments_erp.item_part(id,item_id,part_list_id,parent_item_part_id) values(984001,984001,984001,null),(984002,984001,984001,984001),(984003,984002,984001,null);
insert into garments_erp.variant(id,variant_name) values(984001,'Shared migration variant');
insert into garments_erp.variant_item(id,item_part_id,variant_id) values(984001,984001,984001),(984002,984003,984001);
commit;
