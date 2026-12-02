import { test, expect } from '@playwright/test';
import { initialFabric } from '../src/fabric/domain.js';
import { initialAccess } from '../src/admin/model.js';

async function seed(page, { many = false, contacts = true, edit = true } = {}) {
  const data = initialFabric();
  data.contact_purpose.push({ id: 'purpose-test', type: 'Supplier relationships' });
  data.contacts.push({
    id: 'contact-test',
    company_name: 'Atlas Textiles',
    search_term: 'Atlas',
    is_company: true,
  });
  data.contacts.push({ id: 'contact-other', company_name: 'Beacon Fabric', is_company: true });
  data.yarn_supplier.push(
    ...Array.from({ length: many ? 52 : 2 }, (_, i) => ({
      id: 'purpose-yarn-' + i,
      contact_purpose_id: 'purpose-test',
      contacts_id: 'contact-test',
    })),
  );
  if (many) {
    for (let i = 0; i < 52; i++) {
      data.contacts.push({
        id: 'contact-many-' + i,
        company_name: 'Atlas Division ' + i,
        is_company: true,
      });
      data.yarn_supplier.find((row) => row.id === 'purpose-yarn-' + i).contacts_id =
        'contact-many-' + i;
    }
  }
  data.knitter.push({
    id: 'purpose-knitter',
    contact_purpose_id: 'purpose-test',
    contacts_id: 'contact-other',
  });
  const access = initialAccess();
  const role = access.roles.find(({ id }) => id === 'admin');
  role.permissions.contactCategories = { view: true, edit };
  role.permissions.materialContacts = { view: contacts };
  await page.addInitScript(
    ({ data, access }) => {
      if (!localStorage.getItem('garments-fabric-workspace-v1'))
        localStorage.setItem(
          'garments-fabric-workspace-v1',
          JSON.stringify({ version: 1, data, preferences: {} }),
        );
      localStorage.setItem('garments-access-preview-v1', JSON.stringify(access));
    },
    { data, access },
  );
}

const modal = (page) => page.getByRole('dialog', { name: 'Linked Records', exact: true });
async function open(page, many = false) {
  await seed(page, { many });
  await page.goto('/fabric.html#contactCategories');
  await page
    .getByRole('button', {
      name: `${many ? 53 : 3} linked role records for Supplier relationships`,
      exact: true,
    })
    .click();
  await expect(modal(page)).toBeVisible();
}

test('row editor, modal count, nested Contact and browser history preserve purpose context', async ({
  page,
}) => {
  await seed(page);
  await page.goto('/fabric.html#contactCategories');
  await page
    .getByRole('table', { name: 'Contact Purpose', exact: true })
    .getByRole('cell', { name: 'Supplier relationships', exact: true })
    .click();
  await expect(page.getByLabel('Category name')).toHaveValue('Supplier relationships');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page
    .getByRole('searchbox', { name: 'Search Contact Purpose', exact: true })
    .fill('Supplier relationships');
  await page.waitForTimeout(350);
  await page
    .getByRole('button', { name: '3 linked role records for Supplier relationships', exact: true })
    .press('Enter');
  await expect(
    modal(page).getByText('3 linked role records · 3 relationship links · 2 unique Contacts'),
  ).toBeVisible();
  await expect(
    modal(page).getByRole('table', { name: 'Contacts', exact: true }).getByRole('link'),
  ).toHaveCount(0);
  await modal(page).getByRole('cell', { name: 'Atlas Textiles', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Atlas Textiles', exact: true })).toBeVisible();
  await page.goBack();
  await expect(modal(page)).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('dialog', { name: 'Atlas Textiles', exact: true })).toBeVisible();
  await page
    .getByRole('dialog', { name: 'Atlas Textiles', exact: true })
    .getByRole('button', { name: 'Close', exact: true })
    .first()
    .press('Escape');
  await expect(modal(page)).toBeVisible();
  await page.getByRole('button', { name: 'Close Linked Records', exact: true }).press('Escape');
  await expect(modal(page)).toHaveCount(0);
  await expect(
    page.getByRole('searchbox', { name: 'Search Contact Purpose', exact: true }),
  ).toHaveValue('Supplier relationships');
});

test('Contacts modal supports paging, global search, AND filters and saved table controls', async ({
  page,
}) => {
  await open(page, true);
  const table = modal(page).getByRole('table', { name: 'Contacts', exact: true });
  await expect(table.locator('tbody tr')).toHaveCount(50);
  await modal(page).getByRole('button', { name: 'Next', exact: true }).click();
  await expect(table.locator('tbody tr')).toHaveCount(3);
  await modal(page).getByRole('searchbox', { name: 'Search Contacts', exact: true }).fill('Beacon');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(
    modal(page).getByText('1 linked role records · 1 relationship links · 1 unique Contacts'),
  ).toBeVisible();
  await modal(page).getByRole('button', { name: 'Clear all', exact: true }).click();
  await modal(page).getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('button', { name: '+ Add filter rule' }).click();
  await page.getByLabel('Filter field 1').selectOption('is_company');
  await page.getByLabel('Filter operator 1').selectOption('is');
  await page.getByLabel('Filter value 1').fill('Yes');
  await page.getByRole('button', { name: '+ Add filter rule' }).click();
  await page.getByLabel('Filter value 2').fill('Beacon');
  await page.getByRole('button', { name: 'Close dialog', exact: true }).press('Escape');
  await expect(modal(page)).toBeVisible();
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await modal(page).getByRole('button', { name: 'Group', exact: true }).click();
  await page.getByRole('button', { name: '+ Add grouping level' }).click();
  await page.getByLabel('Group field 1').selectOption('is_company');
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await modal(page).getByRole('button', { name: 'Sort', exact: true }).click();
  await page.getByRole('button', { name: '+ Add sort rule' }).click();
  await page.getByLabel('Sort field 1').selectOption('name');
  await page.getByRole('button', { name: '+ Add sort rule' }).click();
  await page.getByLabel('Sort field 2').selectOption('is_company');
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await modal(page).getByRole('button', { name: 'Columns', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Search name / alias', exact: true }).check();
  await page
    .getByRole('spinbutton', { name: 'Company / contact width in pixels', exact: true })
    .fill('220');
  await page.getByRole('button', { name: 'Close dialog', exact: true }).press('Escape');
  await page.reload();
  await expect(
    modal(page).getByRole('columnheader', { name: 'Search name / alias', exact: true }),
  ).toBeVisible();
  await expect(modal(page).getByRole('button', { name: 'Sort 2', exact: true })).toBeVisible();
  for (const width of [1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(modal(page).getByRole('button', { name: 'Columns', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
});

test('view-only cannot edit purpose but can open authorized Contacts modal', async ({ page }) => {
  await seed(page, { edit: false });
  await page.goto('/fabric.html#contactCategories');
  await page.getByRole('cell', { name: 'Supplier relationships', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page
    .getByRole('button', { name: '3 linked role records for Supplier relationships', exact: true })
    .click();
  await expect(modal(page)).toBeVisible();
});

test('missing Contacts permission removes count actions and denies direct modal entry', async ({
  page,
}) => {
  await seed(page, { contacts: false });
  await page.goto('/fabric.html#contactCategories');
  await expect(
    page.getByRole('button', {
      name: '3 linked role records for Supplier relationships',
      exact: true,
    }),
  ).toHaveCount(0);
  await page.goto('/fabric.html?contactPurpose=purpose-test#contactCategories');
  await expect(
    modal(page).getByRole('heading', { name: 'Access restricted', exact: true }),
  ).toBeVisible();
});
