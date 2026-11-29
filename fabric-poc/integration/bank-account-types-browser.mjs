import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';

export async function bankAccountTypesWorkflow({
  page,
  db,
  actor,
  denied,
  context,
  authenticatedContext,
  viewerSession,
  app,
}) {
  const path = app + '/fabric.html?live=1#bankAccountTypes';
  const name = 'Chromium account type ' + randomUUID();
  const renamed = name + ' renamed';
  const button = (scope, label) => scope.getByRole('button', { name: label, exact: true });
  const dialog = page.getByRole('dialog');
  const table = page.getByRole('table', { name: 'Bank account types', exact: true });
  const read = async (name) =>
    (
      await db.query(
        'select id,name,updated_at::text from garments_erp.bank_account_type where name=$1',
        [name],
      )
    ).rows;
  const confirm = async () => {
    await button(dialog, 'Review details →').click();
    await button(dialog, 'Confirm & save').click();
    await expect(dialog).toBeHidden();
  };
  await page.goto(path);
  await expect(
    page
      .getByRole('navigation', { name: 'Miscellaneous pages' })
      .getByRole('button', { name: 'Bank account types', exact: true }),
  ).toBeVisible();
  await button(page, '+ Add account type').click();
  await dialog.getByLabel('Account type name').fill('  ' + name + '  ');
  await dialog.getByLabel('Account type name').press('Enter');
  assert.equal((await read(name)).length, 0, 'Review must not write');
  await button(dialog, 'Back to edit').click();
  await expect(dialog.getByLabel('Account type name')).toHaveValue(name);
  await button(dialog, 'Review details →').click();
  await button(dialog, 'Close').click();
  assert.equal((await read(name)).length, 0, 'Cancel review must not write');
  await button(page, '+ Add account type').click();
  await dialog.getByLabel('Account type name').fill(name);
  // A failed write keeps the exact review available for retry.
  let failOnce = true;
  const failure = async (route) => {
    if (failOnce) {
      failOnce = false;
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Synthetic retry check' }),
      });
    } else await route.fallback();
  };
  await context.route('**/rpc/erp_save_bank_account_type', failure);
  await button(dialog, 'Review details →').click();
  await button(dialog, 'Confirm & save').click();
  await expect(dialog.getByRole('alert')).toContainText('Synthetic retry check');
  assert.equal((await read(name)).length, 0);
  await button(dialog, 'Confirm & save').evaluate((element) => {
    element.click();
    element.click();
  });
  await expect(dialog).toBeHidden();
  await context.unroute('**/rpc/erp_save_bank_account_type', failure);
  const [saved] = await read(name);
  assert.ok(saved?.id);
  assert.equal((await read(name)).length, 1, 'Repeated confirmation must create one row');
  await page.reload();
  await button(table, name).click();
  await dialog.getByLabel('Account type name').fill(renamed);
  await confirm();
  assert.equal((await read(renamed))[0].id, saved.id, 'Rename preserves ID');
  await button(page, '+ Add account type').click();
  await dialog.getByLabel('Account type name').fill('  ' + renamed.toUpperCase() + ' ');
  await button(dialog, 'Review details →').click();
  await expect(dialog.getByRole('alert')).toContainText('already exists');
  await button(dialog, 'Close').click();
  // Check the existing worksheet opens the correct identity after filtering/sorting.
  await button(page, 'Sheet').click();
  await page
    .getByRole('searchbox', { name: 'Search Bank account types', exact: true })
    .fill(renamed);
  await page.getByRole('combobox', { name: 'Sort direction', exact: true }).selectOption('desc');
  await expect(page.locator('.fabric-sort').getByText('1 row', { exact: true })).toBeVisible();
  await expect
    .poll(async () => {
      await page.locator('.fortune-sheet-overlay').click({ position: { x: 85, y: 82 } });
      return button(page, 'Edit selected record').isEnabled();
    })
    .toBe(true);
  await button(page, 'Edit selected record').click();
  await expect(dialog.getByLabel('Account type name')).toHaveValue(renamed);
  await button(dialog, 'Close').click();
  await button(page.locator('.fabric-view-toggle'), 'Overview').click();
  await button(table, renamed).click();
  await expect(dialog.getByLabel('Account type name')).toHaveValue(renamed);
  await button(dialog, 'Close').click();

  // A background refresh must not replace the editor's original revision.
  await button(table, renamed).click();
  await dialog.getByLabel('Account type name').fill(name + ' stale');
  let latest = (await actor.rpc('erp_bank_account_types')).data.find(({ id }) => id === saved.id);
  latest = (
    await actor.rpc('erp_save_bank_account_type', {
      p_id: saved.id,
      p_name: renamed + ' temporary',
      p_expected: latest.updated_at,
      p_remove: false,
    })
  ).data;
  const restored = await actor.rpc('erp_save_bank_account_type', {
    p_id: saved.id,
    p_name: renamed,
    p_expected: latest.updated_at,
    p_remove: false,
  });
  assert.ifError(restored.error);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await button(dialog, 'Review details →').click();
  await button(dialog, 'Confirm & save').click();
  await expect(dialog.getByRole('alert')).toContainText('changed');
  assert.equal((await read(renamed))[0].id, saved.id);
  await button(dialog, 'Back to edit').click();
  await button(dialog, 'Close').click();

  // Keep an unsaved Contact open while a second tab changes the lookup.
  await page.goto(app + '/fabric.html?live=1#materialContacts');
  await button(page, '+ Add contact').click();
  const contactName = 'Chromium account owner ' + randomUUID();
  await dialog.getByLabel('Company / contact name', { exact: true }).fill(contactName);
  await button(dialog, 'Bank accounts').click();
  await button(dialog, '+ Add bank account').click();
  await dialog.getByLabel('Bank accounts 1 Account number', { exact: true }).fill('00001234');
  const select = dialog.getByLabel('Bank accounts 1 Account type', { exact: true });
  await select.selectOption(saved.id);
  const manager = await context.newPage();
  const managerDialog = manager.getByRole('dialog');
  const extra = name + ' extra';
  await manager.goto(path);
  await button(manager, '+ Add account type').click();
  await managerDialog.getByLabel('Account type name').fill(extra);
  await button(managerDialog, 'Review details →').click();
  await button(managerDialog, 'Confirm & save').click();
  await expect(managerDialog).toBeHidden();
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(select.getByRole('option', { name: extra, exact: true })).toHaveCount(1);
  await expect(select).toHaveValue(saved.id);
  await expect(dialog.getByLabel('Bank accounts 1 Account number', { exact: true })).toHaveValue(
    '00001234',
  );
  await button(dialog, 'Basic Information').click();
  await expect(dialog.getByLabel('Company / contact name', { exact: true })).toHaveValue(
    contactName,
  );
  await button(dialog, 'Bank accounts').click();
  await button(dialog, 'Review Changes').click();
  await button(dialog, 'Confirm Save').click();
  await expect(dialog).toBeHidden();
  const linked = await db.query(
    'select b.bank_account_type_id,b.account_number from garments_erp.contact_bank_account b join garments_erp.contacts c on c.id=b.contact_id where c.company_name=$1',
    [contactName],
  );
  assert.equal(linked.rows[0].bank_account_type_id, saved.id);
  assert.equal(linked.rows[0].account_number, '00001234');
  await manager.bringToFront();
  await button(
    manager.getByRole('table', { name: 'Bank account types', exact: true }),
    renamed,
  ).click();
  await managerDialog
    .getByLabel('Account type name')
    .fill('Unsaved name must not identify a removal');
  await button(managerDialog, 'Remove account type').click();
  await expect(managerDialog.getByText(renamed, { exact: true })).toBeVisible();
  await button(managerDialog, 'Confirm removal').click();
  await expect(managerDialog.getByRole('alert')).toContainText('linked to bank accounts');
  await button(managerDialog, 'Back to edit').click();
  await button(managerDialog, 'Close').click();
  await button(
    manager.getByRole('table', { name: 'Bank account types', exact: true }),
    extra,
  ).click();
  await button(managerDialog, 'Remove account type').click();
  await button(managerDialog, 'Confirm removal').click();
  await expect(managerDialog).toBeHidden();
  assert.equal((await read(extra)).length, 0);
  await manager.close();

  // Reopening a saved Contact preserves its FK and reflects the current type name.
  await page.reload();
  await button(page, contactName).click();
  await button(dialog, 'Bank accounts').click();
  await expect(select).toHaveValue(saved.id);
  await expect(select.getByRole('option', { name: extra, exact: true })).toHaveCount(0);
  await button(dialog, 'Close').click();

  const restricted = await authenticatedContext(viewerSession);
  const grant =
    await db.query(`insert into garments_access.app_role_resource_permission(app_role_id,app_resource_id,can_view)
    select r.id,s.id,false from garments_access.app_role r,garments_access.app_resource s
    where r.key='ci_viewer' and s.key='bankAccountTypes' returning id`);
  try {
    const viewer = await restricted.newPage();
    await viewer.goto(path);
    await expect(
      viewer.getByRole('heading', { name: 'Access restricted', exact: true }),
    ).toBeVisible();
    assert.equal((await denied.rpc('erp_bank_account_types')).error?.code, '42501');
    await db.query(
      'update garments_access.app_role_resource_permission set can_view=true where id=$1',
      [grant.rows[0].id],
    );
    await viewer.reload();
    await expect(
      viewer.getByRole('table', { name: 'Bank account types', exact: true }),
    ).toBeVisible();
    await expect(button(viewer, '+ Add account type')).toHaveCount(0);
    const original = (await actor.rpc('erp_bank_account_types')).data.find(
      ({ id }) => id === saved.id,
    );
    const args = {
      p_id: saved.id,
      p_name: renamed,
      p_expected: original.updated_at,
      p_remove: false,
    };
    for (const body of [{ ...args, p_id: null }, args, { ...args, p_remove: true }])
      assert.equal((await denied.rpc('erp_save_bank_account_type', body)).error?.code, '42501');
    await db.query(
      'update garments_access.app_role_resource_permission set can_create=true where id=$1',
      [grant.rows[0].id],
    );
    await viewer.reload();
    await button(viewer, '+ Add account type').click();
    const restrictedDialog = viewer.getByRole('dialog');
    const restrictedName = name + ' restricted';
    await restrictedDialog.getByLabel('Account type name').fill(restrictedName);
    await button(restrictedDialog, 'Review details →').click();
    await button(restrictedDialog, 'Confirm & save').click();
    await expect(restrictedDialog).toBeHidden();
    const [createdByViewer] = await read(restrictedName);
    assert.ok(createdByViewer?.id);
    assert.equal(
      (
        await denied.rpc('erp_save_bank_account_type', {
          p_id: createdByViewer.id,
          p_name: 'Denied edit',
          p_expected: createdByViewer.updated_at,
          p_remove: false,
        })
      ).error?.code,
      '42501',
    );
    await db.query(
      'update garments_access.app_role_resource_permission set can_create=false,can_edit=true where id=$1',
      [grant.rows[0].id],
    );
    await viewer.reload();
    await expect(button(viewer, '+ Add account type')).toHaveCount(0);
    await button(
      viewer.getByRole('table', { name: 'Bank account types', exact: true }),
      restrictedName,
    ).click();
    await expect(button(restrictedDialog, 'Remove account type')).toHaveCount(0);
    await restrictedDialog.getByLabel('Account type name').fill(restrictedName + ' edited');
    await button(restrictedDialog, 'Review details →').click();
    await button(restrictedDialog, 'Confirm & save').click();
    await expect(restrictedDialog).toBeHidden();
    const [unused] = await read(restrictedName + ' edited');
    assert.equal(unused.id, createdByViewer.id);
    await db.query(
      'update garments_access.app_role_resource_permission set can_edit=false,can_delete=true where id=$1',
      [grant.rows[0].id],
    );
    await viewer.reload();
    await button(
      viewer.getByRole('table', { name: 'Bank account types', exact: true }),
      unused.name,
    ).click();
    const vdialog = viewer.getByRole('dialog');
    await expect(vdialog.getByLabel('Account type name')).toHaveAttribute('readonly', '');
    await expect(button(vdialog, 'Review details →')).toHaveCount(0);
    await button(vdialog, 'Remove account type').click();
    await button(vdialog, 'Confirm removal').click();
    await expect(vdialog).toBeHidden();
    assert.equal((await read(unused.name)).length, 0);
  } finally {
    await db.query('delete from garments_access.app_role_resource_permission where id=$1', [
      grant.rows[0].id,
    ]);
    await restricted.close();
  }
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(path);
    await button(page, '+ Add account type').click();
    await dialog.getByLabel('Account type name').fill(name + ' layout');
    await button(dialog, 'Review details →').click();
    assert.equal(
      await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth),
      true,
    );
    await button(dialog, 'Back to edit').click();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
  console.log(
    'PASS Bank Account Types real Auth/MFA Chromium: review/cancel/retry, create/edit/delete, persistence, duplicate validation, linked-delete protection, RBAC, Contact draft/lookup refresh and responsive dialogs',
  );
}
