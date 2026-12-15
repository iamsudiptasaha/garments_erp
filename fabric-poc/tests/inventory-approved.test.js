import test from 'node:test';
import assert from 'node:assert/strict';
import { initialFabric, documentFor, saveDocument, fabricRows } from '../src/fabric/domain.js';
import { pages } from '../src/fabric/catalog.js';
import { receiptFields } from '../src/inventory/receipts.js';
import { inventoryCommands } from '../src/fabric/inventory-live.js';

test('PO number is database-owned on create and preserved on edit', async () => {
  const before = initialFabric();
  const draft = documentFor(before, 'materialOrders', 'mp1');
  const number = draft.header.purchase_order_number;
  draft.header.purchase_order_number = 'FORGED';
  const after = saveDocument(before, 'materialOrders', draft);
  assert.equal(
    after.raw_material_purchase_order.find((r) => r.id === 'mp1').purchase_order_number,
    number,
  );
  let calls = 0;
  const commands = inventoryCommands({
    rpc: async (name, args) => {
      calls++;
      assert.equal(name, 'erp_save_raw_material_setup');
      assert.equal(Object.hasOwn(args.p_values, 'purchase_order_number'), false);
      return { data: { row: { id: '1', purchase_order_number: 'SCPO/0001/26-27' } } };
    },
  });
  await commands.save({
    resource: 'materialOrders',
    table: 'raw_material_purchase_order',
    before,
    after,
    id: 'mp1',
  });
  assert.equal(calls, 1);
  assert.equal(
    pages.materialOrders.header.find((f) => f.key === 'purchase_order_number').generated,
    true,
  );
});

test('vendor invoice wording is receipt-only metadata, nullable and included in exported row projection', async () => {
  const before = initialFabric();
  const draft = documentFor(before, 'materialReceipts', 'mi1');
  draft.header.vendor_billed_item_name = '  Invoice wording  ';
  const after = saveDocument(before, 'materialReceipts', draft);
  const stored = after.raw_material_check_in.find((r) => r.id === 'mi1');
  const original = before.raw_material_check_in.find((r) => r.id === 'mi1');
  assert.equal(stored.vendor_billed_item_name, 'Invoice wording');
  for (const field of [
    'sku',
    'quantity',
    'price',
    'raw_material_item_id',
    'raw_material_purchase_order_item_id',
  ])
    assert.equal(stored[field], original[field]);
  assert.equal(
    fabricRows(after, 'materialReceipts').find((r) => r.id === 'mi1').vendor_billed_item_name,
    'Invoice wording',
  );
  const fields = receiptFields(pages.materialReceipts, after, 'order', stored).header;
  assert.equal(
    fields.findIndex((f) => f.key === 'vendor_billed_item_name'),
    fields.findIndex((f) => f.key === 'raw_material_purchase_order_item_id') + 1,
  );
  let values;
  const commands = inventoryCommands({
    rpc: async (_, args) => {
      values = args.p_values;
      return { data: { id: '1', ...args.p_values } };
    },
  });
  await commands.save({
    resource: 'materialReceipts',
    table: 'raw_material_check_in',
    before,
    after,
    id: 'mi1',
  });
  assert.equal(values.vendor_billed_item_name, 'Invoice wording');
  draft.header.vendor_billed_item_name = '  ';
  const blank = saveDocument(before, 'materialReceipts', draft);
  assert.equal(
    blank.raw_material_check_in.find((r) => r.id === 'mi1').vendor_billed_item_name,
    null,
  );
});
