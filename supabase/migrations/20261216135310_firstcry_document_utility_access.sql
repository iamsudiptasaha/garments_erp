begin;
-- Configuration only. No processing tables, role grants, history or business data.
insert into garments_access.app_resource(key,name,resource_type,sort_order,admin_only)
values ('section:processDocuments','Process Documents','section',100,false)
on conflict(key) do update set name=excluded.name,resource_type=excluded.resource_type,admin_only=false;
insert into garments_access.app_resource(key,name,resource_type,parent_resource_id,route,sort_order,admin_only)
select 'firstcryPOValidator','Firstcry PO Validator','screen',id,'/fabric.html#firstcryPOValidator',101,false
from garments_access.app_resource where key='section:processDocuments'
on conflict(key) do update set name=excluded.name,parent_resource_id=excluded.parent_resource_id,route=excluded.route,admin_only=false;

commit;
