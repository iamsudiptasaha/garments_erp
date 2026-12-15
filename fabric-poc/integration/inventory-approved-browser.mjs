import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';

export async function inventoryApprovedWorkflow({
  page,
  db,
  actor,
  denied,
  app,
  authenticatedContext,
  session,
}) {
  const tag = randomUUID();
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const editor = () => page.locator('dialog:visible').last();
  const route = async (key) => {
    await page.goto(app + '/fabric.html?live=1#' + key);
  };
  const review = () =>
    editor()
      .getByRole('button', { name: /^Review (details|document) →$/ })
      .click();
  const confirm = async () => {
    await editor()
      .getByRole('button', { name: /^Confirm & save( document)?$/ })
      .click();
    await expect(page.locator('dialog:visible')).toHaveCount(0);
  };
  const close = () => button(editor(), 'Close').click();
  const categories = [];
  for (const series of [1, 2, 3, 4]) {
    const {
      rows: [category],
    } = await db.query(
      'insert into garments_erp.category_list(name,series,description) values($1,$2,$3) returning id::text,name,series,description',
      ['Category ' + series + ' ' + tag, series, 'Master description ' + series + ' ' + tag],
    );
    categories.push(category);
  }
  const {
    rows: [unit],
  } = await db.query(
    'insert into garments_erp.unit_of_measure(unit) values($1) returning id::text',
    ['unit ' + tag],
  );
  const {
    rows: [contact],
  } = await db.query(
    'insert into garments_erp.contacts(company_name) values($1) returning id::text',
    ['Inventory vendor ' + tag],
  );
  const {
    rows: [supplier],
  } = await db.query(
    'insert into garments_erp.raw_material_supplier_list(contacts_id,contact_purpose_id) values($1,900001) returning id::text',
    [contact.id],
  );
  const touchContext = await authenticatedContext(session, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const touch = await touchContext.newPage();
    await touch.goto(app + '/fabric.html?live=1#materials');
    await button(touch, '+ Add material').tap();
    const form = touch.locator('dialog:visible').first();
    await form.getByLabel('Material name', { exact: true }).fill('Touch draft');
    await button(form, 'Category reference').tap();
    const reference = touch.getByRole('dialog', {
      name: 'Material category reference',
      exact: true,
    });
    await expect(reference).toContainText(categories[0].description);
    await button(reference, 'Close').tap();
    await expect(form.getByLabel('Material name', { exact: true })).toHaveValue('Touch draft');
    await button(form, 'Close').tap();
    await touchContext.unrouteAll({ behavior: 'wait' });
  } finally {
    await touchContext.close();
  }
  const name = 'Material ' + tag;
  await route('materials');
  await button(page, '+ Add material').click();
  await editor().getByLabel('Material name', { exact: true }).fill(name);
  await editor().getByLabel('Category', { exact: true }).selectOption(categories[0].id);
  await editor().getByLabel('Unit', { exact: true }).selectOption(unit.id);
  const help = page.getByRole('dialog', { name: 'Material category reference', exact: true });
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await button(editor(), 'Category reference').click();
    for (const category of categories) {
      const row = help.getByRole('row').filter({ hasText: category.name });
      await expect(row).toContainText(category.series + 'XXX');
      await expect(row).toContainText(category.description);
    }
    const count = Number(
      (await db.query('select count(*) as count from garments_erp.category_list')).rows[0].count,
    );
    assert.equal(await help.locator('tbody tr').count(), count);
    const rect = await help.boundingBox();
    assert.ok(rect.x >= 0 && rect.x + rect.width <= width + 1);
    if (width === 1440) await help.press('Escape');
    else await button(help, 'Close').click();
    await expect(help).toBeHidden();
    await expect(editor().getByLabel('Material name', { exact: true })).toHaveValue(name);
    await expect(editor().getByLabel('Category', { exact: true })).toHaveValue(categories[0].id);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await review();
  await confirm();
  const {
    rows: [material],
  } = await db.query(
    'select id::text,category_list_id::text from garments_erp.raw_material_item where name=$1',
    [name],
  );
  assert.equal(material.category_list_id, categories[0].id);
  await button(page, name).click();
  await db.query('update garments_erp.category_list set description=$1 where id=$2', [
    'Changed master description ' + tag,
    categories[0].id,
  ]);
  // Reopen to retrieve the current master rather than using a hardcoded client reference.
  await close();
  await page.reload();
  await button(page, name).click();
  await button(editor(), 'Category reference').click();
  await expect(help).toContainText('Changed master description ' + tag);
  await button(help, 'Close').click();
  await expect(editor().getByLabel('Category', { exact: true })).toHaveValue(categories[0].id);
  await editor().getByLabel('Description', { exact: true }).fill('Edited material');
  await review();
  await confirm();
  assert.equal(
    (
      await db.query('select description from garments_erp.raw_material_item where id=$1', [
        material.id,
      ])
    ).rows[0].description,
    'Edited material',
  );

  const counter = async () =>
    Number(
      (
        await db.query(
          "select coalesce(sum(last_number),0) n from garments_erp.document_number_counter where document_type='SCPO'",
        )
      ).rows[0].n,
    );
  const beforeCounter = await counter();
  await route('materialOrders');
  await button(page, '+ New purchase order').click();
  assert.equal(await editor().locator('input[aria-label="Purchase order number"]').count(), 0);
  await expect(editor().getByLabel('Purchase order number', { exact: true })).toContainText(
    'Assigned automatically',
  );
  await editor().getByLabel('Supplier', { exact: true }).selectOption(supplier.id);
  await editor().getByLabel('Line 1 Material', { exact: true }).selectOption(material.id);
  await editor().getByLabel('Line 1 Ordered quantity', { exact: true }).fill('20');
  await editor().getByLabel('Line 1 Price', { exact: true }).fill('2');
  await review();
  assert.equal(await counter(), beforeCounter);
  await button(editor(), 'Back to edit').click();
  await review();
  await close();
  assert.equal(await counter(), beforeCounter);
  // Recreate after cancellation: no number was reserved by either draft.
  await button(page, '+ New purchase order').click();
  await editor().getByLabel('Supplier', { exact: true }).selectOption(supplier.id);
  await editor().getByLabel('Line 1 Material', { exact: true }).selectOption(material.id);
  await editor().getByLabel('Line 1 Ordered quantity', { exact: true }).fill('20');
  await editor().getByLabel('Line 1 Price', { exact: true }).fill('2');
  await review();
  await confirm();
  const {
    rows: [order],
  } = await db.query(
    'select id::text,purchase_order_number,updated_at from garments_erp.raw_material_purchase_order where raw_material_supplier_list_id=$1',
    [supplier.id],
  );
  assert.match(order.purchase_order_number, /^SCPO\/\d{4}\/\d{2}-\d{2}$/);
  assert.equal(await counter(), beforeCounter + 1);
  await button(page, order.purchase_order_number).click();
  await expect(editor().getByLabel('Purchase order number', { exact: true })).toHaveText(
    order.purchase_order_number,
  );
  await editor().getByLabel('Line 1 Description', { exact: true }).fill('Edited PO line');
  await review();
  await confirm();
  assert.equal(
    (
      await db.query(
        'select purchase_order_number from garments_erp.raw_material_purchase_order where id=$1',
        [order.id],
      )
    ).rows[0].purchase_order_number,
    order.purchase_order_number,
  );
  const {
    rows: [line],
  } = await db.query(
    'select id::text from garments_erp.raw_material_purchase_order_item where raw_material_purchase_order_id=$1',
    [order.id],
  );
  const values = { raw_material_supplier_list_id: supplier.id };
  const lines = [{ raw_material_item_id: material.id, quantity: 20, price: 2 }];
  const save = (extra = {}, p_lines = lines) =>
    actor.rpc('erp_save_raw_material_setup', {
      p_resource: 'materialOrders',
      p_id: null,
      p_updated_at: null,
      p_values: { ...values, ...extra },
      p_lines,
    });
  const race = await Promise.all(Array.from({ length: 8 }, () => save()));
  for (const result of race) assert.equal(result.error, null);
  assert.equal(new Set(race.map((r) => r.data.row.purchase_order_number)).size, 8);
  assert.equal(await counter(), beforeCounter + 9);
  const invalid = await save({}, [{ ...lines[0], quantity: -1 }]);
  assert.ok(invalid.error);
  assert.equal(await counter(), beforeCounter + 9, 'Failed save must roll back counter allocation');
  assert.ok((await save({ purchase_order_number: 'FORGED' })).error);
  const deniedResult = await denied.rpc('erp_save_raw_material_setup', {
    p_resource: 'materialOrders',
    p_id: null,
    p_updated_at: null,
    p_values: values,
    p_lines: lines,
  });
  assert.equal(deniedResult.error?.code, '42501');
  await assert.rejects(
    db.query(
      'update garments_erp.raw_material_purchase_order set purchase_order_number=$1 where id=$2',
      ['FORGED', order.id],
    ),
    (e) => e.code === '23514',
  );
  const current = (
    await actor.rpc('erp_raw_material_transaction_snapshot')
  ).data.raw_material_purchase_order.find((r) => r.id === order.id);
  const forged = await actor.rpc('erp_save_raw_material_setup', {
    p_resource: 'materialOrders',
    p_id: order.id,
    p_updated_at: current.updated_at,
    p_values: { ...values, purchase_order_number: 'FORGED' },
    p_lines: [{ id: line.id, ...lines[0] }],
  });
  assert.ok(forged.error);

  await route('materialReceipts');
  await button(page, '+ Receive stock').click();
  await editor().getByLabel('Purchase order', { exact: true }).selectOption(order.id);
  await editor().getByLabel('Purchase order line', { exact: true }).selectOption(line.id);
  const vendor = 'Vendor invoice description ' + tag;
  await editor().getByLabel('Vendor Billed Item Name', { exact: true }).fill(vendor);
  const labels = await editor()
    .locator('select,input')
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('aria-label')));
  assert.equal(
    labels.indexOf('Vendor Billed Item Name'),
    labels.indexOf('Purchase order line') + 1,
  );
  assert.ok(labels.indexOf('Vendor Billed Item Name') < labels.indexOf('Billed quantity'));
  await editor().getByLabel('Billed quantity', { exact: true }).fill('4');
  await editor().getByLabel('Billed price', { exact: true }).fill('2');
  await editor().getByLabel('Invoice number', { exact: true }).fill(tag);
  await review();
  await expect(editor()).toContainText(vendor);
  assert.equal(
    (
      await db.query(
        'select count(*) n from garments_erp.raw_material_check_in where invoice_number=$1',
        [tag],
      )
    ).rows[0].n,
    '0',
  );
  await confirm();
  const read = async () =>
    (
      await db.query(
        'select id::text,sku,vendor_billed_item_name,raw_material_item_id::text,raw_material_purchase_order_item_id::text,billed_quantity,billed_price,bill_attachment from garments_erp.raw_material_check_in where invoice_number=$1',
        [tag],
      )
    ).rows[0];
  const receipt = await read();
  assert.equal(receipt.vendor_billed_item_name, vendor);
  assert.match(receipt.sku, /^ACC-1\d{3}$/);
  await expect(
    page.getByRole('columnheader', { name: 'Vendor Billed Item Name', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('cell', { name: vendor, exact: true })).toBeVisible();
  await button(page, receipt.sku).click();
  await expect(editor().getByLabel('Purchase order', { exact: true })).toHaveValue(order.id);
  await expect(editor().getByLabel('Purchase order line', { exact: true })).toHaveValue(line.id);
  await expect(editor().getByLabel('Vendor Billed Item Name', { exact: true })).toHaveValue(vendor);
  await editor().getByLabel('Vendor Billed Item Name', { exact: true }).fill('   ');
  await review();
  await confirm();
  const blank = await read();
  assert.equal(blank.vendor_billed_item_name, null);
  for (const field of [
    'id',
    'sku',
    'raw_material_item_id',
    'raw_material_purchase_order_item_id',
    'billed_quantity',
    'billed_price',
    'bill_attachment',
  ])
    assert.equal(blank[field], receipt[field]);
  await button(page, receipt.sku).click();
  await expect(editor().getByLabel('Vendor Billed Item Name', { exact: true })).toHaveValue('');
  await editor()
    .getByLabel('Vendor Billed Item Name', { exact: true })
    .fill(vendor + ' edited');
  await review();
  await confirm();
  await page.reload();
  await expect(page.getByRole('cell', { name: vendor + ' edited', exact: true })).toBeVisible();
  await page
    .locator('.fabric-view-toggle')
    .getByRole('button', { name: 'Sheet', exact: true })
    .click();
  const downloadPromise = page.waitForEvent('download');
  await button(page, 'Export CSV').click();
  const download = await downloadPromise;
  const stream = await download.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  const csv = Buffer.concat(chunks).toString();
  assert.ok(csv.includes('Vendor Billed Item Name'));
  assert.ok(csv.includes(vendor + ' edited'));
  console.log(
    'PASS Inventory: dynamic category reference Add/Edit/responsive; PO review/cancel no allocation, create/edit database numbering, 8 concurrent saves, rollback and immutability; receipt vendor wording create/edit/NULL/reopen/export and preserved identity/SKU/attachment reference',
  );
}
