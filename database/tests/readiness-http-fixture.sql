-- Disposable localhost fixture only; constraints/triggers remain enabled.
-- 5,000 single-part styles, ten sizes each = 50,000 linked sellable SKUs.
-- Two jobs per style spread over 60 months model history plus an active job.
begin;
analyze;
insert into garments_erp.stage_type(id,name) overriding system value values(100000000,'Load cutting');
analyze;
insert into garments_erp.stage(id,name,abbr,sort_order,stage_type_id,track_pieces) overriding system value values(100000000,'Load cutting','LCT',-10000,100000000,true);
analyze;
insert into garments_erp.part_list(id,part) overriding system value values(100000000,'Load Body');
analyze;
insert into garments_erp.size_list(id,size,sort_order) overriding system value
select 100000000+n,'Load size '||n,n from generate_series(1,10) n;
analyze;
insert into garments_erp.item(id,style_code,product_description) overriding system value
select 100000000+n,'LOAD-STYLE-'||n,'Synthetic single-part style' from generate_series(1,5000) n;
analyze;
insert into garments_erp.variant(id,item_id,variant_name) overriding system value
select 100000000+n,100000000+n,'Load variant' from generate_series(1,5000) n;
analyze;
insert into garments_erp.item_part(id,item_id,part_list_id) overriding system value
select 100000000+n,100000000+n,100000000 from generate_series(1,5000) n;
analyze;
insert into garments_erp.variant_item(id,item_part_id,variant_id) overriding system value
select 100000000+n,100000000+n,100000000+n from generate_series(1,5000) n;
analyze;
insert into garments_erp.item_size_list(id,item_id,size_list_id) overriding system value
select 100000000+(i-1)*10+s,100000000+i,100000000+s
from generate_series(1,5000) i cross join generate_series(1,10) s;
analyze;
insert into garments_erp.item_cut_ratio(item_size_list_id,pieces)
select id,100 from garments_erp.item_size_list where id>100000000;
analyze;
insert into garments_erp.sellable_product(id,sku,name) overriding system value
select 100000000+n,'LOAD-SKU-'||n,'Synthetic size SKU '||n from generate_series(1,50000) n;
analyze;
insert into garments_erp.sellable_unit(id,sellable_product_id,item_id,item_size_list_id,share_weight) overriding system value
select id,id,item_id,id,1 from garments_erp.item_size_list where id>100000000;
analyze;
insert into garments_erp.production(id,item_part_id) overriding system value
select 100000000+n,100000000+n from generate_series(1,5000) n;
analyze;
insert into garments_erp.task_board_data(production_id)
select id from garments_erp.production where id>100000000;
analyze;
insert into garments_erp.job(id,production_id,stage_id,job_code,latest,start_date,complete_date) overriding system value
select 100000000+n,100000000+n,100000000,
 'LOAD-HISTORY-'||n,true,current_date-((n%60+1)||' months')::interval,
 current_date-((n%60+1)||' months')::interval+interval '3 days'
from generate_series(1,5000) n;
analyze;
insert into garments_erp.job_item_status_list(job_id)
select id from garments_erp.job where id>100000000;
analyze;
insert into garments_erp.variant_item_per_job(id,job_id,variant_item_id) overriding system value
select id,id,production_id from garments_erp.job where id>100000000;
analyze;
insert into garments_erp.stage_pieces(variant_item_per_job_id,item_size_list_id,pieces_stock_in,pieces_stock_out)
select j.id,s.id,100,100 from garments_erp.job j join garments_erp.item_size_list s on s.item_id=j.production_id where j.id>100000000;
analyze;
update garments_erp.job set latest=false where id>100000000;
analyze;
insert into garments_erp.job(id,production_id,stage_id,job_code,latest,start_date) overriding system value
select 100005000+n,100000000+n,100000000,
 'LOAD-ACTIVE-'||n,true,current_date-((n%60)||' months')::interval
from generate_series(1,5000) n;
analyze;
insert into garments_erp.job_item_status_list(job_id)
select id from garments_erp.job where id>100005000;
analyze;
insert into garments_erp.variant_item_per_job(id,job_id,variant_item_id) overriding system value
select id,id,production_id from garments_erp.job where id>100005000;
analyze;
insert into garments_erp.stage_pieces(variant_item_per_job_id,item_size_list_id,pieces_stock_in,pieces_stock_out)
select j.id,s.id,100,0 from garments_erp.job j join garments_erp.item_size_list s on s.item_id=j.production_id where j.id>100005000;
-- Bulk fixture setup is not ordinary application traffic. Parent statistics
-- are refreshed between batches so triggers do not reuse empty-table plans. Refresh statistics
-- before validating deferred ownership checks, retaining every trigger/constraint.
analyze;
set constraints all immediate;
commit;
analyze;
