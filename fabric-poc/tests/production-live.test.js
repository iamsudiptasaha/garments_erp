import test from 'node:test';
import assert from 'node:assert/strict';
import {
  productionCommands,
  productionTasks,
  productionChanges,
  mergeProductionSnapshot,
} from '../src/production-task-board/live.js';
import { liveProductionPage } from '../src/production-task-board/live-contract.js';
import { productionFixture } from './fixtures/production-live.js';
function logicalCall(name, args) {
  if (name !== 'erp_production_command') return { name, args };
  assert.match(args.p_request, /^[0-9a-f-]{36}$/);
  return {
    name: {
      board: 'erp_save_production_board',
      task: 'erp_edit_production_task',
      move: 'erp_move_production',
    }[args.p_command],
    args: args.p_args,
  };
}
test('live projection uses production ownership, safe IDs, current status and exact quantity IDs', () => {
  const task = productionTasks(productionFixture())[0];
  assert.equal(task.id, '21');
  assert.equal(task.productionId, '31');
  assert.equal(task.itemId, '9007199254740993');
  assert.equal(task.status, 'In process');
  assert.equal(task.pieces, 100);
  assert.equal(task.visitId, '0');
  assert.equal(task.pieceSchema.length, 2);
  assert.equal(task.pieceSchema[0].variantItemId, '111');
  assert.equal(task.pieceSchema[0].itemSizeId, '91');
  assert.equal(task.pieceSchema[0].incoming, 50);
  assert.equal(new Set(task.employeeNames).size, 2);
  assert.equal(task.stageTypes.Cutting, 'Work in progress');
  assert.equal(productionTasks({}).length, 0);
  const listTask = productionTasks({ ...productionFixture(), _page: { partIds: ['21'] } })[0];
  assert.equal(listTask.pieceSchema, undefined);
  assert.deepEqual(listTask.jobInputs, {});
  assert.equal(listTask.pieces, task.pieces);
  assert.ok(liveProductionPage('productionTaskBoard'));
  assert.ok(!liveProductionPage('productionJobs'));
});
test('task edits are one atomic RPC with revision and item checklist identity', async () => {
  const data = productionFixture(),
    old = productionTasks(data)[0],
    calls = [];
  const client = {
    rpc: async (name, args) => {
      calls.push(logicalCall(name, args));
      return { data };
    },
  };
  await productionCommands(client).saveTask(data, old, {
    ...old,
    assignees: [old.employeeNames[1]],
    flags: ['Rush'],
    checklist: { 'FPT / GPT': 'Complete' },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'erp_edit_production_task');
  assert.equal(calls[0].args.p_expected, 'revision-1');
  assert.deepEqual(calls[0].args.p_assignees, ['72']);
  assert.deepEqual(calls[0].args.p_flags, ['81']);
  assert.equal(calls[0].args.p_checklist.fpt_gpt_status_id, '62');
  assert.equal(calls[0].args.p_expected_checklist, null);
});
test('handover sends exact variant and size IDs including zero, skips stages and then reloads', async () => {
  const data = productionFixture(),
    old = productionTasks(data)[0],
    calls = [];
  const client = {
    rpc: async (name, args) => {
      calls.push(logicalCall(name, args));
      return { data };
    },
  };
  await productionCommands(client).saveTask(data, old, {
    ...old,
    stage: 'Stitching',
    handovers: [
      {
        visit: '0',
        employee: old.employeeNames[0],
        destination: 'Stitching',
        pieces: old.pieceSchema.map((p, i) => ({ ...p, output: String(i ? 19 : 0) })),
      },
    ],
  });
  assert.deepEqual(
    calls.map((c) => c.name),
    ['erp_move_production'],
  );
  const p = calls[0].args.p_payload;
  assert.equal(p.to_stage_id, '3');
  assert.equal(p.expected_transition_id, '0');
  assert.equal(p.verified_by, '71');
  assert.equal(calls[0].args.p_proof, null);
  assert.deepEqual(
    p.pieces.map((p) => p.pieces_stock_out),
    [0, 19],
  );
});
test('server rejection propagates and never falls back to local saving', async () => {
  const data = productionFixture(),
    old = productionTasks(data)[0];
  let calls = 0;
  const commands = productionCommands({
    rpc: async () => {
      calls++;
      return { error: { code: '40001', message: 'Task changed. Reload.' } };
    },
  });
  await assert.rejects(commands.saveTask(data, old, { ...old, due: '2026-12-01' }), /Task changed/);
  assert.equal(calls, 1);
  await assert.rejects(commands.saveTask(data, old, { ...old, priority: 'High' }), /unavailable/);
});
test('Items contract owns variant text and excludes attachment writes', () => {
  const before = productionFixture(),
    after = structuredClone(before);
  after.item[0].image_attachment = '999';
  after.variant[0].variant_name = 'Renamed';
  after.item[0].batch_number = '000456';
  const changes = productionChanges(before, after, 'productionItems');
  assert.equal(changes.length, 2);
  assert.equal(changes[0].table, 'item');
  assert.equal(changes[0].values.batch_number, '000456');
  assert.ok(!Object.hasOwn(changes[0].values, 'image_attachment'));
  assert.equal(changes[1].table, 'variant');
  assert.equal(changes[1].values.variant_name, 'Renamed');
});

test('Production refresh preserves authorised Fabric contact labels and attachment metadata', () => {
  const merged = mergeProductionSnapshot(
    {
      contacts: [
        { id: '1', company_name: 'Yarn supplier' },
        { id: '2', company_name: 'Shared', updated_at: 'stamp' },
      ],
      attachments: [{ id: '3', filename: 'bill.pdf' }],
    },
    {
      contacts: [{ id: '2', company_name: 'Worker' }],
      attachments: [{ id: '4', filename: 'item.png' }],
      item: [],
    },
  );
  assert.equal(merged.contacts.length, 2);
  assert.equal(merged.contacts[1].updated_at, 'stamp');
  assert.deepEqual(
    merged.attachments.map((a) => a.id),
    ['3', '4'],
  );
  assert.deepEqual(merged.item, []);
});

test('unstarted parts remain rows without fabricated Jobs and keep identity after starting', async () => {
  const data = productionFixture();
  const part = data.item_part[0];
  const before = productionTasks({ ...data, production: [], production_records: [] });
  assert.equal(before[0].id, part.id);
  assert.equal(before[0].currentJobId, '');
  assert.deepEqual(before[0].attempts, []);
  assert.equal(productionTasks(data)[0].id, before[0].id);
  await assert.rejects(
    productionCommands({
      rpc: () => {
        throw Error('Unexpected write');
      },
    }).saveTask({ ...data, production_records: [] }, before[0], {
      ...before[0],
      due: '2026-12-01',
    }),
    /not started/,
  );
});
test('chip changes use only the authorized Production board boundary then refresh its returned revision', async () => {
  const data = productionFixture(),
    before = productionTasks(data)[0],
    calls = [];
  const api = productionCommands({
    rpc: async (name, args) => {
      calls.push(logicalCall(name, args));
      return { data };
    },
  });
  await api.saveTask(data, before, { ...before, flags: ['Rush'] });
  assert.deepEqual(
    calls.map((call) => call.name),
    ['erp_save_production_board'],
  );
  assert.deepEqual(calls[0].args, {
    p_id: '31',
    p_expected: 'revision-1',
    p_assignees: [],
    p_flags: ['81'],
  });
});
test('failed immediate chip save does not retry or broaden its write payload', async () => {
  const data = productionFixture(),
    before = productionTasks(data)[0],
    calls = [];
  const api = productionCommands({
    rpc: async (name, args) => {
      calls.push(logicalCall(name, args));
      return { error: { code: '40001', message: 'Production changed' } };
    },
  });
  await assert.rejects(
    api.saveTask(data, before, { ...before, flags: ['Rush'] }),
    /Production changed/,
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'erp_save_production_board');
});

test('all assigned employee labels remain readable while inactive employees are not offered for new assignment', () => {
  const data = productionFixture();
  data.employee.push({
    id: '73',
    name: 'Historical Employee',
    employee_code: 'EMP-73',
    is_active: false,
  });
  data.production_records[0].assignees.push('73');
  const task = productionTasks(data)[0];
  assert.ok(task.assignees.includes('Historical Employee (EMP-73)'));
  assert.ok(!task.employeeNames.includes('Historical Employee (EMP-73)'));
});
test('one shared Part task exposes every Variant and forwards only explicit structure-lock confirmation', async () => {
  const data = productionFixture();
  data.item[0].structure_revision = '12';
  data.item[0].is_locked = false;
  data.stage[1].locks_item_structure = true;
  data.variant.push({ id: '102', item_id: data.item[0].id, variant_name: 'Red', share_weight: 1 });
  data.variant_item.push({ id: '112', item_part_id: '21', variant_id: '102' });
  data.variant_item_per_job.push({ id: '122', variant_item_id: '112', job_id: '41' });
  data.stage_pieces.push({
    id: '133',
    variant_item_per_job_id: '122',
    item_size_list_id: '91',
    pieces_stock_in: 40,
    pieces_stock_out: 0,
  });
  const tasks = productionTasks(data);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].pieceSchema.length, 4);
  assert.equal(tasks[0].structureLockStage, 'Printing');
  assert.equal(tasks[0].structureRevision, '12');
  assert.match(tasks[0].variantQuantities, /Navy: M 50/);
  assert.match(tasks[0].variantQuantities, /Red: M 40/);
  const calls = [];
  const client = {
    rpc: async (name, args) => {
      calls.push(logicalCall(name, args));
      return { data };
    },
  };
  const handover = {
    visit: '0',
    destination: 'Printing',
    employee: tasks[0].employeeNames[0],
    confirmStructureLock: true,
    pieces: tasks[0].pieceSchema.map((cell) => ({ ...cell, output: '0' })),
  };
  await productionCommands(client).saveTask(data, tasks[0], { ...tasks[0], handovers: [handover] });
  assert.equal(calls[0].args.p_payload.confirm_structure_lock, true);
  assert.equal(calls[0].args.p_payload.expected_structure_revision, '12');
  assert.equal(calls[0].args.p_payload.pieces.length, 4);
});
