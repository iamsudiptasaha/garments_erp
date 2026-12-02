import { createElement as h } from 'react';
const field = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });
const column = (key, label, numeric = false, width = 180) => ({ key, label, numeric, width });
const optional = { required: false },
  base = { section: 'miscellaneous', miscellaneous: true, master: true };
const contact = field('contact_id', 'Company / contact', 'select', { source: 'contacts' });
export const miscellaneousPages = {
  materialContacts: {
    ...base,
    title: 'Contacts',
    singular: 'contact',
    newLabel: '+ Add contact',
    subtitle: 'One shared contact record for suppliers, buyers and other contacts',
    entity: 'contacts',
    identity: 'company_name',
    header: [
      field('company_name', 'Company / contact name'),
      field('is_company', 'Is Company', 'checkbox', optional),
      field('gst', 'GST number', 'text', optional),
      field('search_term', 'Search name / alias', 'text', optional),
    ],
    columns: [
      column('name', 'Company / contact', false, 250),
      column('is_company', 'Is Company', false, 120),
      column('gst', 'GST number', false, 210),
      column('alias', 'Search name / alias', false, 220),
      column('people', 'Contact items', true),
      column('details', 'Extra details', true),
    ],
  },
  contactPeople: {
    ...base,
    hiddenNavigation: true,
    title: 'Contact items',
    singular: 'contact item',
    newLabel: '+ Add contact item',
    subtitle: 'Names, addresses, phone numbers and emails linked to a shared contact',
    entity: 'contact_items',
    header: [
      contact,
      field('name', 'Name', 'text', optional),
      field('phone', 'Phone number', 'text', optional),
      field('address', 'Address', 'text', optional),
      field('email', 'Email', 'email', optional),
      field('primary_address', 'Primary address', 'checkbox', optional),
      field('primary_phone', 'Primary phone', 'checkbox', optional),
      field('primary_email', 'Primary email', 'checkbox', optional),
    ],
    columns: [
      column('name', 'Name', false, 210),
      column('company', 'Company / contact', false, 250),
      column('phone', 'Phone number', false, 210),
      column('address', 'Address', false, 300),
      column('primary_address', 'Primary address'),
      column('primary_phone', 'Primary phone'),
      column('email', 'Email', false, 240),
      column('primary_email', 'Primary email'),
    ],
  },
  contactDetails: {
    ...base,
    hiddenNavigation: true,
    title: 'Contact details',
    singular: 'contact detail',
    newLabel: '+ Add detail',
    subtitle: 'Additional information kept against the right company',
    entity: 'contact_extra',
    header: [
      contact,
      field('key', 'Detail name'),
      field('value', 'Detail value', 'text', optional),
    ],
    columns: [
      column('name', 'Detail name', false, 210),
      column('company', 'Company / contact', false, 250),
      column('value', 'Detail value', false, 300),
    ],
  },
  contactBankAccounts: {
    ...base,
    hiddenNavigation: true,
    title: 'Contact bank accounts',
    singular: 'bank account',
    newLabel: '+ Add bank account',
    subtitle: 'Bank details linked to a contact, with separate page permissions',
    entity: 'contact_bank_account',
    header: [
      contact,
      field('account_holder_name', 'Account holder name', 'text', optional),
      field('name', 'Bank name', 'text', optional),
      field('account_number', 'Account number', 'text', optional),
      field('branch', 'Branch', 'text', optional),
      field('ifsc_code', 'IFSC code', 'text', optional),
      field('bank_account_type_id', 'Account type', 'select', {
        source: 'bankAccountTypes',
        required: false,
      }),
      field('address', 'Bank address', 'text', optional),
      field('primary_bank_account', 'Primary bank account', 'checkbox', optional),
      field('supporting_documents', 'Supporting document', 'select', {
        source: 'contactAttachments',
        required: false,
      }),
    ],
    columns: [
      column('name', 'Bank', false, 210),
      column('company', 'Company / contact', false, 250),
      column('holder', 'Account holder', false, 230),
      column('number', 'Account number', false, 230),
      column('branch', 'Branch'),
      column('ifsc', 'IFSC code'),
      column('type', 'Account type'),
      column('address', 'Bank address', false, 280),
      column('primary_bank_account', 'Primary bank account'),
      column('document', 'Supporting document reference', false, 220),
    ],
  },
  contactCategories: {
    ...base,
    title: 'Contact Purpose',
    singular: 'contact category',
    newLabel: '+ Add category',
    subtitle: 'Shared contact purposes used by supplier, employee and other roles',
    entity: 'contact_purpose',
    identity: 'type',
    header: [field('type', 'Category name')],
    columns: [
      column('name', 'Category name', false, 260),
      column('uses', 'Linked role records', true, 220),
    ],
  },
  bankAccountTypes: {
    ...base,
    title: 'Bank account types',
    singular: 'bank account type',
    newLabel: '+ Add account type',
    subtitle: 'Account types shared by contact bank records',
    entity: 'bank_account_type',
    identity: 'name',
    header: [field('name', 'Account type name')],
    columns: [column('name', 'Account type', false, 260)],
  },
};

const overviewDefaults = {
  materialContacts: ['name', 'is_company', 'gst'],
  contactCategories: ['name', 'uses'],
  bankAccountTypes: ['name'],
};

export const miscellaneousOverview = Object.fromEntries(
  Object.entries(overviewDefaults).map(([page, visible]) => {
    const optional = miscellaneousPages[page].columns
      .map(({ key }) => key)
      .filter((key) => !visible.includes(key));
    return [
      page,
      {
        columns: [...visible, ...optional],
        visibility: Object.fromEntries(optional.map((key) => [key, false])),
      },
    ];
  }),
);

// Shared by the Contacts Overview and its purpose-scoped modal.
export function contactOverviewColumns() {
  return miscellaneousOverview.materialContacts.columns.map((key) => ({
    accessorKey: key,
    header: miscellaneousPages.materialContacts.columns.find((column) => column.key === key).label,
    sortDescFirst: false,
    cell: ({ getValue }) =>
      key === 'is_company'
        ? h(
            'span',
            { className: getValue() === 'Yes' ? 'lab-status accepted' : 'lab-status' },
            getValue(),
          )
        : (getValue() ?? '—'),
  }));
}
