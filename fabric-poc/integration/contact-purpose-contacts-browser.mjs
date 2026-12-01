import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

export async function contactPurposeContactsWorkflow({
  page,
  db,
  denied,
  authenticatedContext,
  viewerSession,
  session,
  app,
  purpose,
  name,
}) {
  const original = (
    await db.query(
      'select contact_purpose_id,contact_purpose_emergency_id,contacts_emergency_id from garments_erp.employee where id=900001',
    )
  ).rows[0];
  const supplierIds = (
    await db.query(
      'insert into garments_erp.yarn_supplier(contact_purpose_id,contacts_id) select $1,900001 from generate_series(1,52) returning id',
      [purpose],
    )
  ).rows.map(({ id }) => id);
  const knitter = (
    await db.query(
      'insert into garments_erp.knitter(contact_purpose_id,contacts_id) values($1,900002) returning id',
      [purpose],
    )
  ).rows[0].id;
  await db.query(
    'update garments_erp.employee set contact_purpose_id=$1,contact_purpose_emergency_id=$1,contacts_emergency_id=900002 where id=900001',
    [purpose],
  );
  const path = app + '/fabric.html?live=1&contactPurpose=' + purpose + '#contactCategories';
  const linked = page.getByRole('table', { name: 'Linked Contacts', exact: true });
  const contexts = [];
  let grants = [];
  try {
    await page.goto(app + '/fabric.html?live=1#contactCategories');
    await page.reload();
    await page.getByRole('searchbox', { name: 'Search Contact Purpose', exact: true }).fill(name);
    await page.evaluate(() => {
      window.contactPurposeShell = document.querySelector('main');
      if (!window.contactPurposeShell) throw Error('Workspace shell missing');
    });
    const count = page.getByRole('link', { name: '54 linked role records for ' + name });
    await expect(count).toBeVisible();
    await count.click();
    await expect(
      page.getByText('54 linked role records · 55 relationship links · 2 unique Contacts'),
    ).toBeVisible();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(linked.locator('tbody tr')).toHaveCount(50);
    assert.equal(
      await page.evaluate(() => window.contactPurposeShell === document.querySelector('main')),
      true,
    );
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(linked.locator('tbody tr')).toHaveCount(5);
    await page
      .getByRole('searchbox', { name: 'Search Linked Contacts', exact: true })
      .fill('Emergency contact');
    await expect(linked.locator('tbody tr')).toHaveCount(1);
    await linked.getByRole('link', { name: 'Synthetic CI viewer', exact: true }).click();
    await expect(
      page.getByRole('dialog', { name: 'Synthetic CI viewer', exact: true }),
    ).toBeVisible();
    await page.goBack();
    await expect(linked).toBeVisible();
    await page.goForward();
    await expect(
      page.getByRole('dialog', { name: 'Synthetic CI viewer', exact: true }),
    ).toBeVisible();
    await page.goBack();
    await page.getByRole('button', { name: 'Clear search', exact: true }).click();
    await page.getByRole('button', { name: 'Filter', exact: true }).click();
    await page.getByRole('button', { name: '+ Add filter rule' }).click();
    await page.getByLabel('Filter field 1').selectOption('relationship');
    await page.getByLabel('Filter operator 1').selectOption('is');
    await page.getByLabel('Filter value 1').fill('Emergency contact');
    await page.keyboard.press('Escape');
    await expect(linked.locator('tbody tr')).toHaveCount(1);
    await linked.getByRole('button', { name: 'Relationship type', exact: true }).click();
    await expect(linked.getByRole('columnheader', { name: 'Relationship type' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    await linked.getByRole('button', { name: 'Relationship type', exact: true }).click();
    await page.getByRole('button', { name: 'Columns', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Contact ID', exact: true }).check();
    await page.getByLabel('Contact name width in pixels', { exact: true }).fill('240');
    await page.getByLabel('Contact name width in pixels', { exact: true }).press('Tab');
    await page.keyboard.press('Escape');
    await expect
      .poll(async () => {
        const value = (
          await db.query(
            "select preferences from public.erp_user_grid_preferences where user_id=$1 and grid_key='overview-contact-purpose-contacts'",
            [session.user.id],
          )
        ).rows[0]?.preferences;
        return value?.columnWidths?.name;
      })
      .toBe(240);
    await page.reload();
    await expect(
      linked.getByRole('columnheader', { name: 'Contact ID', exact: true }),
    ).toBeVisible();
    await expect(linked.locator('tbody tr')).toHaveCount(1);
    const same = await authenticatedContext(session);
    contexts.push(same);
    const otherDevice = await same.newPage();
    await otherDevice.goto(path);
    const otherTable = otherDevice.getByRole('table', { name: 'Linked Contacts', exact: true });
    await expect(
      otherTable.getByRole('columnheader', { name: 'Contact ID', exact: true }),
    ).toBeVisible();
    await expect(otherTable.locator('tbody tr')).toHaveCount(1);
    await expect(
      otherTable.getByRole('columnheader', { name: 'Relationship type' }),
    ).toHaveAttribute('aria-sort', 'descending');
    assert.equal(
      (await denied.rpc('erp_contact_purpose_contacts', { p_purpose: purpose })).error?.code,
      '42501',
    );
    grants = (
      await db.query(`insert into garments_access.app_role_resource_permission(app_role_id,app_resource_id,can_view)
      select role.id,r.id,true from garments_access.app_role role,garments_access.app_resource r
      where role.key='ci_viewer' and r.key in ('contactCategories','materialContacts','suppliers') returning id`)
    ).rows.map(({ id }) => id);
    const viewer = await authenticatedContext(viewerSession);
    contexts.push(viewer);
    const restricted = await viewer.newPage();
    await restricted.goto(path);
    const restrictedTable = restricted.getByRole('table', { name: 'Linked Contacts', exact: true });
    await expect(
      restricted.getByText('53 linked role records · 53 relationship links · 2 unique Contacts'),
    ).toBeVisible();
    await expect(
      restrictedTable.getByRole('columnheader', { name: 'Contact ID', exact: true }),
    ).toHaveCount(0);
    await expect(restrictedTable.locator('tbody tr')).toHaveCount(50);
    await page.getByRole('button', { name: 'Clear all', exact: true }).click();
    await expect(linked.locator('tbody tr')).toHaveCount(50);
    await page
      .getByRole('searchbox', { name: 'Search Linked Contacts', exact: true })
      .fill('Synthetic CI viewer');
    await expect(linked.locator('tbody tr')).toHaveCount(2);
    await mkdir('review-artifacts/contact-purpose', { recursive: true });
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
      );
      await page.screenshot({
        path: `review-artifacts/contact-purpose/linked-contacts-${width}.png`,
        fullPage: true,
      });
    }
    console.log(
      'PASS authenticated linked Contacts: independent count navigation, role/link/Contact counts, emergency identity, server pagination/search/filter/sort, saved preferences across reload/devices, account isolation, restricted roles and mobile layout',
    );
  } catch (error) {
    console.error('Linked Contacts acceptance failure:', error);
    console.error((await page.locator('[role=alert]').allTextContents()).join(' '));
    throw error;
  } finally {
    for (const context of contexts) {
      await context.unrouteAll({ behavior: 'wait' });
      await context.close();
    }
    if (grants.length)
      await db.query(
        'delete from garments_access.app_role_resource_permission where id=any($1::bigint[])',
        [grants],
      );
    await db.query(
      'update garments_erp.employee set contact_purpose_id=$1,contact_purpose_emergency_id=$2,contacts_emergency_id=$3 where id=900001',
      [
        original.contact_purpose_id,
        original.contact_purpose_emergency_id,
        original.contacts_emergency_id,
      ],
    );
    await db.query('delete from garments_erp.yarn_supplier where id=any($1::bigint[])', [
      supplierIds,
    ]);
    await db.query('delete from garments_erp.knitter where id=$1', [knitter]);
  }
}
