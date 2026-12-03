import test from 'node:test';
import assert from 'node:assert/strict';
import { completeHandover, handoverRows } from '../src/production-task-board/model.ts';
import { productionTasks } from '../src/production-task-board/live.js';
import { productionFixture } from './fixtures/production-live.js';

test('handover validates stable Variant/size identities even when displayed labels match', () => {
  const task = productionTasks(productionFixture())[0];
  const rows = handoverRows(task).map((row) => ({ ...row, output: '0' }));
  const changed = rows.map((row) => ({ ...row }));
  changed[1].itemSizeId = changed[0].itemSizeId;
  assert.throws(
    () => completeHandover(task, changed, 'Printing', task.employeeNames[0], ''),
    /Fill every size/,
  );
  const result = completeHandover(task, rows, 'Printing', task.employeeNames[0], '');
  assert.deepEqual(
    result.handovers.at(-1).pieces.map((row) => row.itemSizeId),
    ['91', '94'],
  );
});
test('first Ready requires explicit confirmation and cannot be skipped', () => {
  const task = {
    ...productionTasks(productionFixture())[0],
    structureLockStage: 'Printing',
    structureLocked: false,
  };
  const rows = handoverRows(task).map((row) => ({ ...row, output: '0' }));
  assert.throws(
    () => completeHandover(task, rows, 'Printing', task.employeeNames[0], ''),
    /irreversible/,
  );
  assert.throws(
    () => completeHandover(task, rows, 'Stitching', task.employeeNames[0], ''),
    /Enter Ready/,
  );
  const confirmed = completeHandover(task, rows, 'Printing', task.employeeNames[0], '', true);
  assert.equal(confirmed.handovers.at(-1).confirmStructureLock, true);
});
