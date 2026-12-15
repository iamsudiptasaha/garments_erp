#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
export TEST_DATABASE_URL="${TEST_DATABASE_URL:-postgresql://postgres:postgres@127.0.0.1:55422/postgres}"
node scripts/ci/assert-test-db.mjs
node --input-type=module <<'JS' | docker exec -i "${ITEM_HIERARCHY_TEST_CONTAINER:-supabase_db_garments-erp-ci}" psql -U postgres -d "$(node -p 'new URL(process.env.TEST_DATABASE_URL).pathname.slice(1)')" -v ON_ERROR_STOP=1
import { readFileSync } from 'node:fs';
const migration=readFileSync('supabase/migrations/20261215081401_inventory_category_help_po_number_vendor_name.sql','utf8').replace(/^begin;\s*/,'').replace(/commit;\s*$/,'');
console.log(`begin;
insert into garments_erp.raw_material_supplier_list(id,contacts_id,contact_purpose_id) values(989401,900001,900001);
insert into garments_erp.raw_material_purchase_order(id,purchase_order_number,raw_material_supplier_list_id) values(989401,'SCPO/0042/75-76',989401);
${migration}
${migration}
do $$ begin
 if (select purchase_order_number from garments_erp.raw_material_purchase_order where id=989401) <> 'SCPO/0042/75-76'
 or (select raw_material_supplier_list_id from garments_erp.raw_material_purchase_order where id=989401) <> 989401
 or (select last_number from garments_erp.document_number_counter where document_type='SCPO' and financial_year='75-76') <> 42 then
  raise exception 'Replay must preserve legacy number/relationship and synchronize its counter';
 end if;
end $$;
rollback;`);
JS
