import test from 'node:test';
import assert from 'node:assert/strict';
import { visitQuantity, reachedStages } from '../src/production-task-board/detail-quantities.js';
test('recorded zero differs from missing, legacy snapshots and uncleared output', () => {
  assert.equal(
    visitQuantity({ outgoing: [{ item_size_list_id: 's', pieces_stock_out: 0 }] }, 's', 'outgoing'),
    0,
  );
  assert.equal(visitQuantity({ outgoing: null }, 's', 'outgoing'), null);
  assert.equal(visitQuantity({ incoming: null }, 's', 'incoming'), null);
  assert.equal(visitQuantity({ incoming: [] }, 's', 'incoming'), null);
});
test('stage progression retains reached stages, orders configuration, and selects separate latest visits without summing', () => {
  const cutting = {
    id: '1',
    stageId: 'cut',
    sequence: 10,
    outgoing: [{ item_size_list_id: 's', pieces_stock_out: 98 }],
  };
  const printing = { id: '2', stageId: 'print', sequence: 20 };
  const revisited = {
    ...cutting,
    id: '3',
    outgoing: [{ item_size_list_id: 's', pieces_stock_out: 95 }],
  };
  assert.deepEqual(reachedStages([cutting]), [cutting]);
  assert.deepEqual(reachedStages([cutting, printing, revisited]), [revisited, printing]);
  assert.equal(visitQuantity(cutting, 's', 'outgoing'), 98);
  assert.equal(visitQuantity(revisited, 's', 'outgoing'), 95);
});
test('shared Part quantities preserve Variant identity and explicit zero without colour aggregation', () => {
  const visit = {
    outgoing: [
      { variant_item_id: 'blue', item_size_list_id: 'm', pieces_stock_out: 98 },
      { variant_item_id: 'red', item_size_list_id: 'm', pieces_stock_out: 0 },
    ],
  };
  assert.equal(visitQuantity(visit, 'm', 'outgoing', 'blue'), 98);
  assert.equal(visitQuantity(visit, 'm', 'outgoing', 'red'), 0);
  assert.equal(visitQuantity(visit, 'm', 'outgoing', 'missing'), null);
});
