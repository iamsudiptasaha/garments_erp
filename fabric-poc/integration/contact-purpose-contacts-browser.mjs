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
  const contactIds = (
    await db.query(
      "insert into garments_erp.contacts(company_name,is_company) select 'Modal supplier ' || lpad(n::text,2,'0'),true from generate_series(1,51) n returning id",
    )
  ).rows.map(({ id }) => id);
  const supplierIds = (
    await db.query(
      'insert into garments_erp.yarn_supplier(contact_purpose_id,contacts_id) select $1,unnest($2::bigint[]) returning id',
      [purpose, [900001, ...contactIds]],
    )
  ).rows.map(({ id }) => id);
  const knitter = (
    await db.query(
      'insert into garments_erp.knitter(contact_purpose_id,contacts_id) values($1,900002) returning id',
      [purpose],
    )
  ).rows[0].id;
  const dyer = (
    await db.query(
      'insert into garments_erp.dyer(contact_purpose_id,contacts_id) values($1,900001) returning id',
      [purpose],
    )
  ).rows[0].id;
  const brand = (
    await db.query(
      "insert into garments_erp.brand_list(brand,contact_purpose_id,contacts_id) values('Modal brand',$1,900001) returning id",
      [purpose],
    )
  ).rows[0].id;
  await db.query(
    'update garments_erp.employee set contact_purpose_id=$1,contact_purpose_emergency_id=$1,contacts_emergency_id=900002 where id=900001',
    [purpose],
  );
  const path = app + '/fabric.html?live=1&contactPurpose=' + purpose + '#contactCategories';
  const modal = page.getByRole('dialog', { name: 'Linked Records', exact: true });
  const linked = modal.getByRole('table', { name: 'Contacts', exact: true });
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
    const count = page.getByRole('button', {
      name: '56 linked role records for ' + name,
      exact: true,
    });
    await expect(count).toBeVisible();
    await count.press('Enter');
    await expect(modal).toBeVisible();
    await expect(
      modal.getByText('56 linked role records · 57 relationship links · 53 unique Contacts'),
    ).toBeVisible();
    await expect(linked.locator('tbody tr')).toHaveCount(50);
    await expect(linked.getByRole('link')).toHaveCount(0);
    assert.equal(
      await page.evaluate(() => window.contactPurposeShell === document.querySelector('main')),
      true,
    );
    await modal.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(linked.locator('tbody tr')).toHaveCount(3);
    await modal
      .getByRole('searchbox', { name: 'Search Contacts', exact: true })
      .fill('Synthetic CI viewer');
    await expect(linked.locator('tbody tr')).toHaveCount(1);
    await expect(
      modal.getByText('2 linked role records · 2 relationship links · 1 unique Contacts'),
    ).toBeVisible();
    await linked.getByRole('cell', { name: 'Synthetic CI viewer', exact: true }).click();
    const contact = page.getByRole('dialog', { name: 'Synthetic CI viewer', exact: true });
    await expect(contact).toBeVisible();
    await page.goBack();
    await expect(contact).toHaveCount(0);
    await expect(modal).toBeVisible();
    await page.goForward();
    await expect(contact).toBeVisible();
    await contact.getByRole('button', { name: 'Close', exact: true }).first().press('Escape');
    await expect(contact).toHaveCount(0);
    await expect(linked.locator('tbody tr')).toHaveCount(1);
    await modal.getByRole('button', { name: 'Clear all', exact: true }).click();
    await modal.getByRole('button', { name: 'Filter', exact: true }).click();
    await page.getByRole('button', { name: '+ Add filter rule' }).click();
    await page.getByLabel('Filter field 1').selectOption('is_company');
    await page.getByLabel('Filter operator 1').selectOption('is');
    await page.getByLabel('Filter value 1').fill('Yes');
    await page.getByRole('button', { name: '+ Add filter rule' }).click();
    await page.getByLabel('Filter field 2').selectOption('name');
    await page.getByLabel('Filter value 2').fill('Modal supplier 05');
    await page.getByRole('button', { name: 'Close dialog', exact: true }).press('Escape');
    await expect(modal).toBeVisible();
    await expect(linked.locator('tbody tr')).toHaveCount(1);
    await expect(
      modal.getByText('1 linked role records · 1 relationship links · 1 unique Contacts'),
    ).toBeVisible();
    await modal.getByRole('button', { name: 'Group', exact: true }).click();
    await page.getByRole('button', { name: '+ Add grouping level' }).click();
    await page.getByLabel('Group field 1').selectOption('is_company');
    await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
    await modal.getByRole('button', { name: 'Sort', exact: true }).click();
    await page.getByRole('button', { name: '+ Add sort rule' }).click();
    await page.getByLabel('Sort field 1').selectOption('name');
    await page.getByRole('button', { name: '+ Add sort rule' }).click();
    await page.getByLabel('Sort field 2').selectOption('alias');
    await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
    await modal.getByRole('button', { name: 'Columns', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Search name / alias', exact: true }).check();
    await page.getByLabel('Company / contact width in pixels', { exact: true }).fill('240');
    await page.getByLabel('Company / contact width in pixels', { exact: true }).press('Tab');
    await page.getByRole('button', { name: 'Close dialog', exact: true }).press('Escape');
    await expect(modal).toBeVisible();
    await expect
      .poll(
        async () =>
          (
            await db.query(
              "select preferences from public.erp_user_grid_preferences where user_id=$1 and grid_key='overview-contact-purpose-contacts-modal'",
              [session.user.id],
            )
          ).rows[0]?.preferences?.columnWidths?.name,
      )
      .toBe(240);
    await page.reload();
    await expect(
      linked.getByRole('columnheader', { name: 'Search name / alias', exact: true }),
    ).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Sort 2', exact: true })).toBeVisible();
    await linked.getByRole('button', { name: '▸ Yes · 1', exact: true }).click();
    await expect(
      linked.getByRole('cell', { name: 'Modal supplier 05', exact: true }),
    ).toBeVisible();
    const same = await authenticatedContext(session);
    contexts.push(same);
    const otherDevice = await same.newPage();
    await otherDevice.goto(path);
    const otherModal = otherDevice.getByRole('dialog', { name: 'Linked Records', exact: true });
    await expect(
      otherModal.getByRole('columnheader', { name: 'Search name / alias', exact: true }),
    ).toBeVisible();
    const savedGroup = otherModal.getByRole('button', { name: /^[▸▾] Yes · 1$/ });
    await expect(savedGroup).toBeVisible();
    if ((await savedGroup.getAttribute('aria-expanded')) === 'false') await savedGroup.click();
    await expect(
      otherModal.getByRole('cell', { name: 'Modal supplier 05', exact: true }),
    ).toBeVisible();
    await expect(otherModal.getByRole('button', { name: 'Sort 2', exact: true })).toBeVisible();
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
    const restrictedModal = restricted.getByRole('dialog', { name: 'Linked Records', exact: true });
    const restrictedTable = restrictedModal.getByRole('table', { name: 'Contacts', exact: true });
    await expect(
      restrictedModal.getByText(
        '54 linked role records · 54 relationship links · 53 unique Contacts',
      ),
    ).toBeVisible();
    await expect(
      restrictedTable.getByRole('columnheader', { name: 'Search name / alias', exact: true }),
    ).toHaveCount(0);
    await expect(restrictedTable.locator('tbody tr')).toHaveCount(50);
    await restrictedModal
      .getByRole('button', { name: 'Close Linked Records', exact: true })
      .click();
    await expect(
      restricted.getByRole('button', { name: '54 linked role records for ' + name, exact: true }),
    ).toBeVisible();
    await restricted
      .getByRole('button', { name: '54 linked role records for ' + name, exact: true })
      .click();
    await restrictedModal
      .getByRole('searchbox', { name: 'Search Contacts', exact: true })
      .fill('Synthetic CI viewer');
    await restrictedTable.getByRole('cell', { name: 'Synthetic CI viewer', exact: true }).click();
    const readOnly = restricted.getByRole('dialog', { name: 'Synthetic CI viewer', exact: true });
    await expect(readOnly).toBeVisible();
    await expect(
      readOnly.getByRole('button', { name: 'Review details →', exact: true }),
    ).toHaveCount(0);
    await readOnly.getByRole('button', { name: 'Close', exact: true }).first().click();
    await expect(restrictedModal).toBeVisible();
    await modal.getByRole('button', { name: 'Group 1', exact: true }).click();
    await page.getByRole('button', { name: 'Remove group rule 1', exact: true }).click();
    await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
    await modal.getByRole('button', { name: 'Clear all', exact: true }).click();
    await expect(linked.locator('tbody tr')).toHaveCount(50);
    await modal
      .getByRole('searchbox', { name: 'Search Contacts', exact: true })
      .fill('Synthetic CI viewer');
    await expect(linked.locator('tbody tr')).toHaveCount(1);
    await mkdir('review-artifacts/contact-purpose', { recursive: true });
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
      );
      await expect(modal.getByText('Loading Contacts…', { exact: true })).toHaveCount(0);
      await expect(
        modal.getByText('2 linked role records · 2 relationship links · 1 unique Contacts'),
      ).toBeVisible();
      await expect(
        linked.getByRole('cell', { name: 'Synthetic CI viewer', exact: true }),
      ).toBeVisible();
      await page.screenshot({
        path: `review-artifacts/contact-purpose/linked-contacts-${width}.png`,
        fullPage: true,
      });
    }
    await modal.getByRole('button', { name: 'Close Linked Records', exact: true }).press('Escape');
    await expect(modal).toHaveCount(0);
    await expect(
      page.getByRole('searchbox', { name: 'Search Contact Purpose', exact: true }),
    ).toHaveValue(name);
    console.log(
      'PASS authenticated Linked Records modal: purpose state, nested Contact rows, Close/Escape/Back/Forward, unique Contacts, scoped counts, server pagination/search/AND filters/multi-sort, grouping, saved columns across reload/devices, account isolation, restricted 54-role counts and responsive layout',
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
    await db.query('delete from garments_erp.dyer where id=$1', [dyer]);
    await db.query('delete from garments_erp.brand_list where id=$1', [brand]);
    await db.query('delete from garments_erp.contacts where id=any($1::bigint[])', [contactIds]);
  }
}
