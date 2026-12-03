import {readFileSync} from 'node:fs';
const migration='20261203174759_employee_document_types.sql';
export function employeeDocumentReleaseSchema(snapshot) {
 const sql=readFileSync(new URL('../supabase/migrations/'+migration,import.meta.url),'utf8');
 const next=structuredClone(snapshot);
 if(!sql.includes('name text not null unique')) throw Error('Document-type master must have unique names');
 for(const slot of [1,2]) {
  const column='supporting_document_type_id_'+slot;
  if(!sql.includes(`add column ${column} bigint references garments_erp.supporting_document_type(id)`))
   throw Error('Employee document type must reference its master');
  next.columns.push({table_schema:'garments_erp',table_name:'employee',column_name:column,data_type:'bigint',is_nullable:'YES',pending_migration:migration});
  next.foreign_keys.push({schema:'garments_erp',table:'employee',definition:`FOREIGN KEY (${column}) REFERENCES garments_erp.supporting_document_type(id)`});
 }
 for(const [column_name,data_type] of [['id','bigint'],['name','text'],['updated_at','timestamp with time zone']])
  next.columns.push({table_schema:'garments_erp',table_name:'supporting_document_type',column_name,data_type,is_nullable:'NO',pending_migration:migration});
 return next;
}
