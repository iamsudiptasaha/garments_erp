import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';

export async function transportersWorkflow({
  page,
  db,
  actor,
  denied,
  context,
  authenticatedContext,
  viewerSession,
  app,
}) {
  const tag = randomUUID();
  const company = 'Chromium transporter ' + tag;
  const changed = company + ' changed';
  const purpose = 'Transport purpose ' + tag;
  const { rows: contacts } = await db.query(
    'insert into garments_erp.contacts(company_name) values($1),($2) returning id::text,company_name',
    [company, changed],
  );
  const {
    rows: [category],
  } = await db.query(
    'insert into garments_erp.contact_purpose(type) values($1) returning id::text',
    [purpose],
  );
  const {
    rows: [editedCategory],
  } = await db.query(
    'insert into garments_erp.contact_purpose(type) values($1) returning id::text',
    [purpose + ' edited'],
  );
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const path = app + '/fabric.html?live=1#billingTransporters';
  const read = async () =>
    (
      await db.query(
        'select id::text,contacts_id::text,contact_purpose_id::text from garments_erp.transporter where contact_purpose_id=any($1::bigint[]) order by id',
        [[category.id, editedCategory.id]],
      )
    ).rows;
  const openNew = () => button(page, '+ Add transporter').click();
  const review = () => button(dialog, 'Review details →').click();
  const close = () => button(dialog, 'Close').click();
  const confirm = async () => {
    await button(dialog, 'Confirm & save').click();
    await expect(dialog).toBeHidden();
  };
  await page.goto(path);
  await expect(
    page
      .getByRole('navigation', { name: 'Billing pages' })
      .getByRole('button', { name: 'Transporters', exact: true }),
  ).toBeVisible();
  await openNew();
  assert.equal(await dialog.locator('select').count(), 2);
  assert.equal(await dialog.locator('input:not([type=hidden]),textarea').count(), 0);
  await review();
  await expect(dialog.getByLabel('Company', { exact: true })).toBeVisible();
  assert.equal((await read()).length, 0, 'Required fields block review');
  await dialog.getByLabel('Company', { exact: true }).selectOption(contacts[0].id);
  await dialog.getByLabel('Contact Purpose', { exact: true }).selectOption(category.id);
  // Native select Enter handling differs by OS; activate the actual submit control.
  await button(dialog, 'Review details →').focus();
  await button(dialog, 'Review details →').press('Enter');
  await expect(
    dialog.getByRole('heading', { name: 'Review transporter', exact: true }),
  ).toBeVisible();
  await expect(dialog).toContainText(company);
  await expect(dialog).toContainText(purpose);
  assert.equal((await read()).length, 0, 'Enter/review must not persist');
  await button(dialog, 'Back to edit').click();
  await expect(dialog.getByLabel('Company', { exact: true })).toHaveValue(contacts[0].id);
  await review();
  await close();
  assert.equal((await read()).length, 0, 'Cancel review must not persist');
  await openNew();
  await dialog.getByLabel('Company', { exact: true }).selectOption(contacts[0].id);
  await dialog.getByLabel('Contact Purpose', { exact: true }).selectOption(category.id);
  await review();
  // Failure retains the reviewed values; repeat confirmation sends only one write.
  let fail = true;
  const failure = async (route) => {
    if (fail) {
      fail = false;
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Synthetic transporter retry' }),
      });
    } else await route.fallback();
  };
  await context.route('**/rpc/erp_save_production_setup', failure);
  await button(dialog, 'Confirm & save').click();
  await expect(dialog.getByRole('alert')).toContainText('Synthetic transporter retry');
  assert.equal((await read()).length, 0);
  await button(dialog, 'Confirm & save').evaluate((element) => {
    element.click();
    element.click();
  });
  await expect(dialog).toBeHidden();
  await context.unroute('**/rpc/erp_save_production_setup', failure);
  const [saved] = await read();
  assert.ok(saved?.id);
  assert.equal((await read()).length, 1);
  assert.equal(saved.contacts_id, contacts[0].id);
  assert.equal(saved.contact_purpose_id, category.id);
  const {
    rows: [supplier],
  } = await db.query(
    'insert into garments_erp.raw_material_supplier_list(contacts_id,contact_purpose_id,preferred_transport_id) values($1,$2,$3) returning id::text',
    [contacts[0].id, category.id, saved.id],
  );
  const {
    rows: [transport],
  } = await db.query(
    `insert into garments_erp.transport(transporter_id,transport_status_type_id)
     select $1,id from garments_erp.transport_status_type where type='draft' returning id::text`,
    [saved.id],
  );
  await page.reload();
  const table = page.getByRole('table', { name: 'Transporters', exact: true });
  await button(table, company).click();
  assert.equal(await dialog.locator('select').count(), 2);
  assert.equal(await dialog.locator('input:not([type=hidden]),textarea').count(), 0);
  await expect(dialog.getByLabel('Company', { exact: true })).toHaveValue(contacts[0].id);
  await expect(dialog.getByLabel('Contact Purpose', { exact: true })).toHaveValue(category.id);
  await dialog.getByLabel('Company', { exact: true }).selectOption(contacts[1].id);
  await dialog.getByLabel('Contact Purpose', { exact: true }).selectOption(editedCategory.id);
  await review();
  assert.equal((await read())[0].contacts_id, contacts[0].id);
  await confirm();
  assert.equal((await read())[0].id, saved.id);
  assert.equal((await read())[0].contacts_id, contacts[1].id);
  assert.equal((await read())[0].contact_purpose_id, editedCategory.id);
  await page.reload();
  await button(table, changed).click();
  await expect(dialog.getByLabel('Company', { exact: true })).toHaveValue(contacts[1].id);
  await expect(dialog.getByLabel('Contact Purpose', { exact: true })).toHaveValue(
    editedCategory.id,
  );
  await close();
  // The master has no attachment slot; editing must not touch referencing records.
  await page.goto(app + '/fabric.html?live=1#materialSuppliers');
  await button(page, '+ Add supplier').click();
  await expect(
    dialog
      .getByLabel('Preferred transport', { exact: true })
      .locator('option', { hasText: changed }),
  ).toHaveAttribute('value', saved.id);
  await close();
  await page.goto(app + '/fabric.html?live=1#billingDispatch');
  await button(page, 'New transport').click();
  await expect(
    dialog.getByLabel('Carrier', { exact: true }).locator('option', { hasText: changed }),
  ).toHaveAttribute('value', saved.id);
  await close();
  const associations = (
    await db.query(
      'select (select preferred_transport_id::text from garments_erp.raw_material_supplier_list where id=$1) supplier,(select transporter_id::text from garments_erp.transport where id=$2) transport',
      [supplier.id, transport.id],
    )
  ).rows[0];
  assert.deepEqual(associations, { supplier: saved.id, transport: saved.id });
  // API boundary: genuine FK rejection, forbidden extra fields, stale revisions and denied user.
  const snapshot = await actor.rpc('erp_production_setup_page', {
    p_screen: 'billingTransporters',
  });
  assert.ifError(snapshot.error);
  const before = snapshot.data.transporter.find((row) => row.id === saved.id);
  const root = { table: 'transporter', id: saved.id, before };
  const command = (values) => ({
    p_resource: 'billingTransporters',
    p_root: root,
    p_action: 'edit',
    p_changes: [{ table: 'transporter', id: saved.id, before, values }],
  });
  assert.equal(
    (await actor.rpc('erp_save_production_setup', command({ contacts_id: '-1' }))).error?.code,
    '23503',
  );
  assert.equal(
    (await actor.rpc('erp_save_production_setup', command({ contact_purpose_id: '-1' }))).error
      ?.code,
    '23503',
  );
  assert.ok(
    (await actor.rpc('erp_save_production_setup', command({ name: 'arbitrary title' }))).error,
  );
  assert.ok(
    (await denied.rpc('erp_save_production_setup', command({ contacts_id: contacts[0].id }))).error,
  );
  assert.ok(
    (await denied.rpc('erp_production_setup_page', { p_screen: 'billingTransporters' })).error,
  );
  assert.equal((await read())[0].contacts_id, contacts[1].id);
  const viewerContext = await authenticatedContext(viewerSession);
  const viewer = await viewerContext.newPage();
  await viewer.goto(path);
  await expect(
    viewer
      .getByRole('navigation', { name: 'Billing pages' })
      .getByRole('button', { name: 'Transporters', exact: true }),
  ).toHaveCount(0);
  await viewerContext.unrouteAll({ behavior: 'wait' });
  await viewerContext.close();
  // A distinct non-admin role proves View, Create and Edit are independent.
  const {
    rows: [role],
  } = await db.query('insert into garments_access.app_role(key,name) values($1,$1) returning id', [
    'transporters-' + tag,
  ]);
  await db.query('insert into garments_access.app_user_role(user_id,role_id) values($1,$2)', [
    viewerSession.user.id,
    role.id,
  ]);
  await db.query(
    `insert into garments_access.app_role_resource_permission(app_role_id,app_resource_id,can_view)
    select $1,id,true from garments_access.app_resource where key='billingTransporters'`,
    [role.id],
  );
  const restrictedContext = await authenticatedContext(viewerSession);
  const restricted = await restrictedContext.newPage();
  try {
    await restricted.goto(path);
    await expect(
      restricted.getByRole('heading', { name: 'Transporters', exact: true }),
    ).toBeVisible();
    await expect(button(restricted, '+ Add transporter')).toHaveCount(0);
    assert.equal(
      (await denied.rpc('erp_save_production_setup', command({ contacts_id: contacts[0].id })))
        .error?.code,
      '42501',
    );
    await db.query(
      'update garments_access.app_role_resource_permission set can_create=true where app_role_id=$1',
      [role.id],
    );
    await restricted.reload();
    await expect(button(restricted, '+ Add transporter')).toBeVisible();
    assert.equal(
      (await denied.rpc('erp_save_production_setup', command({ contacts_id: contacts[0].id })))
        .error?.code,
      '42501',
    );
    await db.query(
      'update garments_access.app_role_resource_permission set can_create=false,can_edit=true where app_role_id=$1',
      [role.id],
    );
    await restricted.reload();
    await expect(button(restricted, '+ Add transporter')).toHaveCount(0);
    await button(
      restricted.getByRole('table', { name: 'Transporters', exact: true }),
      changed,
    ).click();
    await expect(restricted.getByRole('dialog').getByLabel('Company', { exact: true })).toHaveValue(
      contacts[1].id,
    );
    await button(restricted.getByRole('dialog'), 'Close').click();
    assert.equal(
      (await denied.rpc('erp_save_production_setup', command({ contacts_id: '-1' }))).error?.code,
      '23503',
    );
    const temp = randomUUID();
    assert.equal(
      (
        await denied.rpc('erp_save_production_setup', {
          p_resource: 'billingTransporters',
          p_root: { table: 'transporter', id: temp, before: null },
          p_action: 'create',
          p_changes: [
            {
              table: 'transporter',
              id: temp,
              before: null,
              values: { contacts_id: contacts[0].id, contact_purpose_id: category.id },
            },
          ],
        })
      ).error?.code,
      '42501',
    );
  } finally {
    await restrictedContext.unrouteAll({ behavior: 'wait' });
    await restrictedContext.close();
    await db.query('delete from garments_access.app_user_role where role_id=$1', [role.id]);
    await db.query(
      'delete from garments_access.app_role_resource_permission where app_role_id=$1',
      [role.id],
    );
    await db.query('delete from garments_access.app_role where id=$1', [role.id]);
  }
  // Current labels propagate without copying names into transporter or supplier records.
  await db.query('update garments_erp.contacts set company_name=$1 where id=$2', [
    changed + ' renamed',
    contacts[1].id,
  ]);
  await page.goto(path);
  await expect(button(table, changed + ' renamed')).toBeVisible();
  await page.goto(app + '/fabric.html?live=1#materialSuppliers');
  await button(page, '+ Add supplier').click();
  await expect(
    dialog
      .getByLabel('Preferred transport', { exact: true })
      .locator('option', { hasText: changed + ' renamed' }),
  ).toHaveAttribute('value', saved.id);
  await close();
  await page.goto(app + '/fabric.html?live=1#billingDispatch');
  await button(page, 'New transport').click();
  await expect(
    dialog
      .getByLabel('Carrier', { exact: true })
      .locator('option', { hasText: changed + ' renamed' }),
  ).toHaveAttribute('value', saved.id);
  await close();
  await page.goto(path);
  assert.equal(
    (await actor.rpc('erp_save_production_setup', command({ contacts_id: contacts[0].id }))).error
      ?.code,
    undefined,
  );
  // The first edit changes the row revision; replaying that original revision fails.
  assert.equal(
    (await actor.rpc('erp_save_production_setup', command({ contacts_id: contacts[1].id }))).error
      ?.code,
    '40001',
  );
  await page.reload();
  await expect(button(table, company)).toBeVisible();
  await button(page, 'Sheet').click();
  await page.getByRole('searchbox', { name: 'Search Transporters', exact: true }).fill(company);
  await page.getByRole('combobox', { name: 'Sort direction', exact: true }).selectOption('desc');
  await expect(page.locator('.fabric-sort').getByText('1 row', { exact: true })).toBeVisible();
  await expect
    .poll(async () => {
      await page.locator('.fortune-sheet-overlay').click({ position: { x: 85, y: 82 } });
      return button(page, 'Edit selected record').isEnabled();
    })
    .toBe(true);
  await button(page, 'Edit selected record').click();
  await expect(dialog.getByLabel('Company', { exact: true })).toHaveValue(contacts[0].id);
  await expect(dialog.getByLabel('Contact Purpose', { exact: true })).toHaveValue(
    editedCategory.id,
  );
  await close();
  await page
    .getByRole('searchbox', { name: 'Search Transporters', exact: true })
    .fill('no-match-' + tag);
  await expect(page.locator('.fabric-sort').getByText('0 rows', { exact: true })).toBeVisible();
  await expect(button(page, '+ Add transporter')).toBeVisible();
  await expect(button(page, 'Edit selected record')).toBeDisabled();
  await button(page.locator('.fabric-view-toggle'), 'Overview').click();
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await openNew();
    await expect(dialog.getByLabel('Company', { exact: true })).toBeVisible();
    assert.ok(await dialog.evaluate((el) => el.getBoundingClientRect().width <= innerWidth));
    await close();
  }
  console.log(
    'PASS Transporters Chromium: FK-only Add/Edit, validation, Enter/review/back/cancel, failed-save retry, double-confirm, persistence/reopen, supplier and Dispatch dropdowns, current labels, denied access, invalid FKs, forbidden fields, stale revision and responsive editor',
  );
}
