import { initialFabric } from './src/fabric/domain.js';
import { initialAccess } from './src/admin/model.js';
function launch(profile) {
  const data = initialFabric();
  data.contact_purpose.push(
    { id: 'preview-network', type: 'Supplier & employee network' },
    { id: 'preview-zero', type: 'Future partner onboarding' },
  );
  const names = ['Atlas Textiles Pvt Ltd', 'Beacon Knitting Works', 'Meera Shah', 'Arjun Shah'];
  names.forEach((company_name, i) =>
    data.contacts.push({
      id: 'preview-contact-' + i,
      company_name,
      is_company: i < 2,
      search_term: ['Atlas cotton', 'Beacon knitting', 'Meera HR', 'Arjun emergency'][i],
    }),
  );
  for (let i = 1; i < 52; i++)
    data.contacts.push({
      id: 'preview-supplier-' + i,
      company_name: 'Atlas Partner ' + String(i).padStart(3, '0'),
      is_company: true,
      search_term: 'Cotton supplier division ' + i,
    });
  data.yarn_supplier.push(
    ...Array.from({ length: 52 }, (_, i) => ({
      id: 'AT-' + String(i + 1).padStart(3, '0'),
      contact_purpose_id: 'preview-network',
      contacts_id: i === 0 ? 'preview-contact-0' : 'preview-supplier-' + i,
    })),
  );
  data.knitter.push({
    id: 'BK-001',
    contact_purpose_id: 'preview-network',
    contacts_id: 'preview-contact-1',
  });
  data.dyer.push({
    id: 'AT-DYE-001',
    contact_purpose_id: 'preview-network',
    contacts_id: 'preview-contact-0',
  });
  data.brand_list.push({
    id: 'AT-BRAND-001',
    brand: 'Atlas Essentials',
    contact_purpose_id: 'preview-network',
    contacts_id: 'preview-contact-0',
  });
  data.employee.push({
    id: 'EMP-001',
    employee_code: 'EMP-001',
    contact_purpose_id: 'preview-network',
    contacts_id: 'preview-contact-2',
    contact_purpose_emergency_id: 'preview-network',
    contacts_emergency_id: 'preview-contact-3',
  });
  const access = initialAccess();
  const role = access.roles.find((r) => r.id === 'admin');
  if (profile !== 'full') {
    for (const key of Object.keys(role.permissions)) role.permissions[key] = {};
    role.permissions.contactCategories = { view: true };
    role.permissions.materialContacts = { view: profile !== 'denied' };
    role.permissions.suppliers = { view: true };
  }
  for (const key of Object.keys(localStorage))
    if (key.startsWith('garments-')) localStorage.removeItem(key);
  localStorage.setItem(
    'garments-fabric-workspace-v1',
    JSON.stringify({ version: 1, data, preferences: {} }),
  );
  localStorage.setItem('garments-access-preview-v1', JSON.stringify(access));
  localStorage.setItem('pr99-preview-profile', profile);
  location.href = '/fabric.html#contactCategories';
}
for (const profile of ['full', 'limited', 'denied'])
  document.getElementById(profile).onclick = () => launch(profile);
