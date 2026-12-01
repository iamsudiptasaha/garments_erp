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

test('separate count link preserves editor, Contact identity and browser history', async ({
  page,
}, testInfo) => {
  test.skip(!!process.env.E2E_BASE_URL, 'Local synthetic records only');
  await seed(page);
  await page.goto('/fabric.html#contactCategories');
  const table = page.getByRole('table', { name: 'Contact Purpose', exact: true });
  const row = table.getByRole('row').filter({ hasText: 'Supplier relationships' });
  await row.getByRole('cell').first().click();
  await expect(page.getByRole('dialog').getByLabel('Category name')).toHaveValue(
    'Supplier relationships',
  );
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await row.getByRole('link', { name: '3 linked role records for Supplier relationships' }).click();
  await expect(page.getByRole('heading', { name: 'Linked Contacts', exact: true })).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(
    page.getByText('3 linked role records · 3 relationship links · 2 unique Contacts'),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('linked-contacts-desktop.png'),
    fullPage: true,
  });
  const linked = page.getByRole('table', { name: 'Linked Contacts', exact: true });
  await linked.getByRole('link', { name: 'Atlas Textiles', exact: true }).first().click();
  await expect(
    page
      .getByRole('dialog', { name: 'Atlas Textiles', exact: true })
      .getByText('Atlas Textiles', { exact: true })
      .first(),
  ).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Linked Contacts', exact: true })).toBeVisible();
  await page.goForward();
  await expect(
    page
      .getByRole('dialog', { name: 'Atlas Textiles', exact: true })
      .getByText('Atlas Textiles', { exact: true })
      .first(),
  ).toBeVisible();
  await page.goBack();
  await page.getByRole('button', { name: 'Back to Contact Purpose' }).click();
  await expect(table).toBeVisible();
});

test('shared table controls persist, paginate, and fit phone and tablet layouts', async ({
  page,
}, testInfo) => {
  test.skip(!!process.env.E2E_BASE_URL, 'Local synthetic records only');
  await seed(page, { many: true });
  await page.goto('/fabric.html?contactPurpose=purpose-test#contactCategories');
  const table = page.getByRole('table', { name: 'Linked Contacts', exact: true });
  await expect(table.locator('tbody tr')).toHaveCount(50);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(table.locator('tbody tr')).toHaveCount(3);
  await page.getByRole('searchbox', { name: 'Search Linked Contacts', exact: true }).fill('Beacon');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(table.getByRole('link', { name: 'Beacon Fabric' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear search', exact: true }).click();
  await table.getByRole('button', { name: 'Relationship type', exact: true }).click();
  await expect(table.getByRole('columnheader', { name: 'Relationship type' })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  await table.getByRole('button', { name: 'Relationship type', exact: true }).click();
  await expect(table.getByRole('columnheader', { name: 'Relationship type' })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('button', { name: '+ Add filter rule' }).click();
  await page.getByLabel('Filter field 1').selectOption('relationship');
  await page.getByLabel('Filter operator 1').selectOption('is');
  await page.getByLabel('Filter value 1').fill('Knitter');
  await page.keyboard.press('Escape');
  await expect(table.getByRole('link', { name: 'Beacon Fabric' })).toBeVisible();
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('button', { name: 'Group', exact: true }).click();
  await page.getByRole('button', { name: '+ Add grouping level' }).click();
  await page.getByLabel('Group field 1').selectOption('relationship');
  await page.keyboard.press('Escape');
  await table.getByRole('button', { name: /Knitter · 1/ }).click();
  await page.getByRole('button', { name: 'Columns', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Contact ID', exact: true }).check();
  await page.getByLabel('Contact name width').fill('220');
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(table.getByRole('columnheader', { name: 'Contact ID', exact: true })).toBeVisible();
  await expect(table.getByRole('button', { name: /Knitter · 1/ })).toBeVisible();
  await expect(table.getByRole('columnheader', { name: 'Relationship type' })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  for (const width of [1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole('button', { name: 'Columns', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: testInfo.outputPath(`linked-contacts-${width}.png`),
      fullPage: true,
    });
  }
});

test('view-only purpose can inspect links but missing Contacts access denies drilldown', async ({
  page,
}) => {
  test.skip(!!process.env.E2E_BASE_URL, 'Local synthetic access only');
  await seed(page, { edit: false });
  await page.goto('/fabric.html#contactCategories');
  const row = page
    .getByRole('table', { name: 'Contact Purpose', exact: true })
    .getByRole('row')
    .filter({ hasText: 'Supplier relationships' });
  await row.getByRole('cell').first().click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await row.getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'Linked Contacts', exact: true })).toBeVisible();
});

test('Contacts permission is required for both count links and direct entry', async ({ page }) => {
  test.skip(!!process.env.E2E_BASE_URL, 'Local synthetic access only');
  await seed(page, { contacts: false });
  await page.goto('/fabric.html#contactCategories');
  const row = page
    .getByRole('table', { name: 'Contact Purpose', exact: true })
    .getByRole('row')
    .filter({ hasText: 'Supplier relationships' });
  await expect(row.getByRole('link')).toHaveCount(0);
  await page.goto('/fabric.html?contactPurpose=purpose-test#contactCategories');
  await expect(page.getByRole('heading', { name: 'Access restricted', exact: true })).toBeVisible();
});
