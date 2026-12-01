// Browser-local sample adapter only. Live relationships and counts come from SQL.
export function samplePurposeContacts(data, purpose, can) {
  const sources = [
    ['raw_material_supplier_list', 'Material supplier', 'materialSuppliers'],
    ['yarn_supplier', 'Yarn supplier', 'suppliers'],
    ['knitter', 'Knitter', 'suppliers'],
    ['dyer', 'Dyer', 'suppliers'],
    ['brand_list', 'Brand', 'brands', 'brand'],
    ['buyer_list', 'Buyer', 'billingBuyerPO', 'buyer_name'],
    ['job_worker', 'Job worker', 'productionWorkers'],
    ['transporter', 'Transporter', 'billingDispatch'],
    ['employee', 'Employee', 'employees', 'employee_code'],
    ['employee', 'Emergency contact', 'employees', 'employee_code', true],
  ];
  return sources.flatMap(([table, relationship, resource, label, emergency]) =>
    can('view', resource)
      ? (data[table] ?? []).flatMap((row) => {
          if (
            String(row[emergency ? 'contact_purpose_emergency_id' : 'contact_purpose_id']) !==
            String(purpose)
          )
            return [];
          const contact = data.contacts.find(
            ({ id }) => id === row[emergency ? 'contacts_emergency_id' : 'contacts_id'],
          );
          return [
            {
              id: table + ':' + row.id + ':' + relationship,
              contact_id: contact?.id ?? null,
              name: contact?.company_name ?? '—',
              relationship,
              linked_record: row[label] ?? relationship + ' #' + row.id,
              source_table: table,
              source_id: String(row.id),
              is_company: contact?.is_company ? 'Yes' : 'No',
              gst: contact?.gst ?? null,
              search_term: contact?.search_term ?? null,
            },
          ];
        })
      : [],
  );
}
