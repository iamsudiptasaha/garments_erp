import {employeeDocumentReleaseSchema} from './employee-document-contract.mjs';
import {contactReleaseSchema} from './contact-primary-contract.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectBoundaries,sqlFunctions,checkBoundaries} from './coherence-boundaries.mjs';
import {employeeLinks} from '../fabric-poc/src/hr/model.js';
import {contactSections} from '../fabric-poc/src/miscellaneous/contact-model.js';
const json=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url),'utf8'));
const schema=employeeDocumentReleaseSchema(contactReleaseSchema(json('database/schema/live-schema.json'))),catalogue=json('database/catalogue/screen-table-map.json'),policy=json('database/contracts/ownership.json');
const sql=readFileSync(new URL('../supabase/migrations/20261203174759_employee_document_types.sql',import.meta.url),'utf8');
const fixture=()=>({schema,catalogue,policy,functions:sqlFunctions(sql)});
test('reviewed ownership and backend contracts pass',()=>assert.match(checkBoundaries(),/passed/));
test('contact child fields cannot become mandatory when their DB columns are nullable',()=>{
 const f=fixture();f.sections=structuredClone(contactSections);f.sections[0].fields.find(x=>x.key==='name').required=true;assert.ok(inspectBoundaries(f).some(e=>e.includes('input nullability differs from DB')));
});
test('contact child collections stay optional and linked to their parent',()=>{
 const f=fixture();f.sections=structuredClone(contactSections);f.sections[0].optional=false;assert.ok(inspectBoundaries(f).some(e=>e.includes('unreviewed child ownership')));
 f.sections[0].optional=true;f.sections[0].foreign='employee_id';assert.ok(inspectBoundaries(f).some(e=>e.includes('must link to the contact root')));
});
test('rejects the former Employee-owned bank editor even when all columns exist',()=>{
 const f=fixture();f.relations={employee:[],contact_bank_account:['account_number']};assert.ok(inspectBoundaries(f).some(e=>e.includes('not an owned write table')));
});
test('rejects writable linked-table grants',()=>{
 const f=fixture();f.catalogue=structuredClone(catalogue);f.catalogue.mappings.push({resource_key:'employees',table_name:'contacts',can_edit:true});assert.ok(inspectBoundaries(f).some(e=>e.includes('forbidden writable mapping')));
});
test('rejects wrong selector sources despite existing columns',()=>{
 const f=fixture();f.links=employeeLinks.map(l=>l.key==='contacts_id'?{...l,source:'employee'}:l);assert.ok(inspectBoundaries(f).some(e=>e.includes('wrong relation')));
});
test('rejects backend writes to linked Contacts, including called helper functions',()=>{
 const f=fixture();const name=policy.screens.employees.saveFunction;f.functions.set(name,f.functions.get(name)+'; perform garments_access.bad_helper();');f.functions.set('garments_access.bad_helper','update garments_erp.contacts set company_name=$1');assert.ok(inspectBoundaries(f).some(e=>e.includes('writes linked table contacts')));
});
test('rejects backend writable fields absent from the UI contract',()=>{
 const f=fixture();const name=policy.screens.employees.saveFunction;f.functions.set(name,f.functions.get(name).replace("array['contacts_id'","array['invented_field','contacts_id'"));assert.ok(inspectBoundaries(f).some(e=>e.includes('backend writable fields differ')));
});

test('contact primary migration cannot lose its database uniqueness guarantee',()=>{
 const migration=readFileSync(new URL('../supabase/migrations/20261031201306_contact_primary_selections.sql',import.meta.url),'utf8');
 assert.throws(()=>contactReleaseSchema(json('database/schema/live-schema.json'),migration.replace('create unique index contact_items_one_primary_phone','create index contact_items_one_primary_phone')),/unique-index contract/);
});

test('Production setup fields cannot drift from the reviewed backend contract',()=>{
 const f=fixture();const migration=readFileSync(new URL('../supabase/migrations/20261106054224_connect_production_workspace.sql',import.meta.url),'utf8');
 const functions=sqlFunctions(migration);f.functions.set('garments_access.production_setup_contract',functions.get('garments_access.production_setup_contract').replace('"batch_number"','"invented_field"'));
 assert.ok(inspectBoundaries(f).some(e=>e.includes('Production: backend writable contract differs')));
});

test('Bank account types cannot write Contacts or enable deletion',()=>{
 const migration=readFileSync(new URL('../supabase/migrations/20261129143835_bank_account_types.sql',import.meta.url),'utf8');
 const f=fixture();f.functions=new Map([...f.functions,...sqlFunctions(migration)]);
 const name=policy.bankAccountTypes.saveFunction;
 f.functions.set(name,f.functions.get(name)+'; update garments_erp.contact_bank_account set name=$1;');
 assert.ok(inspectBoundaries(f).some(e=>e.includes('Bank account types: unreviewed write boundary')));
 f.functions=sqlFunctions(migration);f.catalogue=structuredClone(catalogue);
 f.catalogue.mappings.find(m=>m.resource_key==='bankAccountTypes').can_delete=true;
 assert.ok(inspectBoundaries(f).some(e=>e.includes('Bank account types: unreviewed write boundary')));
});

test('Employee document type selectors cannot lose their master FKs',()=>{
 const f=fixture();f.schema=structuredClone(schema);
 f.schema.foreign_keys=f.schema.foreign_keys.filter(key=>!key.definition.includes('FOREIGN KEY (supporting_document_type_id_2)'));
 assert.ok(inspectBoundaries(f).some(error=>error.includes('document type selector must reference its master')));
});

test('Employee reference maintenance cannot write an unreviewed master',()=>{
 const f=fixture();const name=policy.screens.employees.maintenanceFunction;
 f.functions.set(name,f.functions.get(name).replace("'supporting_document_type'","'contacts'"));
 assert.ok(inspectBoundaries(f).some(error=>error.includes('reference maintenance differs')));
});

test('Transporters cannot write Contacts or lose their existing FK relationships',()=>{
 const f=fixture();f.catalogue=structuredClone(catalogue);
 f.catalogue.mappings.find(m=>m.resource_key==='billingTransporters'&&m.table_name==='contacts').can_edit=true;
 assert.ok(inspectBoundaries(f).some(e=>e.includes('Transporters: only the existing master')));
 f.catalogue=catalogue;f.schema=structuredClone(schema);
 f.schema.foreign_keys=f.schema.foreign_keys.filter(f=>f.table!=='transporter');
 assert.ok(inspectBoundaries(f).some(e=>e.includes('Transporters: selector must reference')));
});

 test('Inventory rejects client-owned PO numbering and missing vendor metadata normalization',()=>{
 const f=fixture();const migration=readFileSync(new URL('../supabase/migrations/20261215081401_inventory_category_help_po_number_vendor_name.sql',import.meta.url),'utf8');
 f.functions=new Map([...f.functions,...sqlFunctions(migration)]);
 f.functions.set(policy.inventoryApprovedChanges.setupFunction,f.functions.get(policy.inventoryApprovedChanges.setupFunction).replace("fields := array['raw_material_supplier_list_id','employee_id'];","fields := array['purchase_order_number','raw_material_supplier_list_id','employee_id'];"));
 assert.ok(inspectBoundaries(f).some(e=>e.includes('purchase order number must not be client-writable')));
 f.functions=sqlFunctions(migration);f.functions.set(policy.inventoryApprovedChanges.transactionFunction,f.functions.get(policy.inventoryApprovedChanges.transactionFunction).replace("nullif(btrim(receipt.vendor_billed_item_name),'')",'receipt.vendor_billed_item_name'));
 assert.ok(inspectBoundaries(f).some(e=>e.includes('nullable receipt-owned metadata')));
 });
