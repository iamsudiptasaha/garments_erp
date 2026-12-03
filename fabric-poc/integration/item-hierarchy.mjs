import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const connectionString = process.env.TEST_DATABASE_URL;
await import('../../scripts/ci/assert-test-db.mjs');

async function connect() {
  const client = new pg.Client({ connectionString });
  await client.connect();
  return client;
}
async function actor(client) {
  await client.query(
    "select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true)",
  );
  await client.query("select set_config('request.jwt.claims',$1,true)", [
    JSON.stringify({
      sub: '00000000-0000-4000-8000-000000000001',
      aal: 'aal2',
      session_id: '10000000-0000-4000-8000-000000000001',
      amr: [{ method: 'password' }],
    }),
  ]);
  await client.query('set local role authenticated');
}
async function rpc(client, name, args) {
  const slots = args.map((_, i) => `$${i + 1}`).join(',');
  return (await client.query(`select public.${name}(${slots}) result`, args)).rows[0].result;
}
async function fixture({ draftOnly = false } = {}) {
  const c = await connect();
  try {
    await c.query('begin');
    const item = (
      await c.query('insert into garments_erp.item(style_code) values($1) returning id', [
        `RACE-${randomUUID()}`,
      ])
    ).rows[0].id;
    const type = (
      await c.query('insert into garments_erp.part_list(part) values($1) returning id', [
        `Race part ${randomUUID()}`,
      ])
    ).rows[0].id;
    const size = (
      await c.query('insert into garments_erp.size_list(size) values($1) returning id', [
        `Race size ${randomUUID()}`,
      ])
    ).rows[0].id;
    const itemSize = (
      await c.query(
        'insert into garments_erp.item_size_list(item_id,size_list_id) values($1,$2) returning id',
        [item, size],
      )
    ).rows[0].id;
    await c.query(
      'insert into garments_erp.item_cut_ratio(item_size_list_id,pieces) values($1,20)',
      [itemSize],
    );
    const part = (
      await c.query(
        'insert into garments_erp.item_part(item_id,part_list_id) values($1,$2) returning id',
        [item, type],
      )
    ).rows[0].id;
    const parts = [part];
    for (const name of ['Red', 'Black']) {
      const variant = (
        await c.query(
          'insert into garments_erp.variant(item_id,variant_name) values($1,$2) returning id',
          [item, name],
        )
      ).rows[0].id;
      await c.query(
        'insert into garments_erp.variant_item(item_part_id,variant_id) values($1,$2)',
        [part, variant],
      );
    }
    await c.query('set constraints all immediate');
    await c.query('set constraints all deferred');
    const links = (
      await c.query('select id from garments_erp.variant_item where item_part_id=$1 order by id', [
        part,
      ])
    ).rows;
    const revision = (
      await c.query('select structure_revision from garments_erp.item where id=$1', [item])
    ).rows[0].structure_revision;
    if (draftOnly) {
      await c.query('commit');
      return { item, itemSize, type, part, revision };
    }
    const ready = (await c.query('select id from garments_erp.stage where locks_item_structure'))
      .rows[0].id;
    const first = (await c.query('select id from garments_erp.stage order by sort_order limit 1'))
      .rows[0].id;
    const complete = (await c.query("select id from garments_erp.stage where abbr='RTD'")).rows[0]
      .id;
    await actor(c);
    let job;
    for (const part of parts) {
      const start = await rpc(c, 'erp_move_production', [
        { action: 'start', item_part_id: part, to_stage_id: first, verified_by: '900002' },
        null,
      ]);
      const locked = await rpc(c, 'erp_move_production', [
        {
          action: 'advance',
          production_id: start.production_id,
          from_job_id: start.job_id,
          to_stage_id: ready,
          verified_by: '900002',
          expected_transition_id: '0',
          confirm_structure_lock: true,
          expected_structure_revision: revision,
          pieces: [],
        },
        null,
      ]);
      const end = await rpc(c, 'erp_move_production', [
        {
          action: 'advance',
          production_id: start.production_id,
          from_job_id: locked.job_id,
          to_stage_id: complete,
          verified_by: '900002',
          expected_transition_id: locked.transition_id,
          pieces: links.map((vi) => ({
            variant_item_id: vi.id,
            item_size_list_id: itemSize,
            pieces_stock_out: 20,
          })),
        },
        null,
      ]);
      job = end.job_id;
    }
    const draft = await rpc(c, 'erp_item_costing_start', [item]);
    const cost = (await rpc(c, 'erp_item_costing_read', [item]))[0];
    const lines = cost.lines.map((l) => ({
      id: l.id,
      approved_quantity: l.peripheral_type ? null : 20,
      approved_rate: l.peripheral_type ? 0 : 10,
    }));
    await rpc(c, 'erp_item_costing_save', [draft, cost.updated_at, JSON.stringify(lines), true]);
    await c.query('commit');
    return { item, job, itemSize, type };
  } catch (error) {
    await c.query('rollback');
    throw error;
  } finally {
    await c.end();
  }
}
async function receipt(fixture, requestId) {
  const c = await connect();
  try {
    await c.query('begin');
    await actor(c);
    const id = await rpc(c, 'erp_create_finished_production', [
      fixture.item,
      fixture.job,
      '900002',
      JSON.stringify({ [fixture.itemSize]: 18 }),
      requestId,
    ]);
    await c.query('commit');
    return id;
  } catch (error) {
    await c.query('rollback');
    throw error;
  } finally {
    await c.end();
  }
}
const same = await fixture();
const requestId = randomUUID();
const retries = await Promise.all([receipt(same, requestId), receipt(same, requestId)]);
assert.equal(retries[0], retries[1]);
const competing = await fixture();
const results = await Promise.allSettled([
  receipt(competing, randomUUID()),
  receipt(competing, randomUUID()),
]);
assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
assert.match(results.find((r) => r.status === 'rejected').reason.message, /already finalized/);
const c = await connect();
try {
  const rows = (
    await c.query(
      'select r.item_id,count(distinct r.id)::int receipts,count(v.id)::int snapshots,sum(distinct p.pieces)::int pieces from garments_erp.item_produced r join garments_erp.item_produced_variant v on v.item_produced_id=r.id join garments_erp.item_produced_pieces p on p.item_produced_id=r.id where r.item_id=any($1::bigint[]) group by r.item_id',
      [[same.item, competing.item]],
    )
  ).rows;
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.receipts, 1);
    assert.equal(row.snapshots, 2);
    assert.equal(row.pieces, 18);
  }
} finally {
  await c.end();
}
console.log(
  'PASS concurrent idempotent retries, competing single receipts, snapshots and declared quantities',
);

// A real unique constraint must reject a concurrent duplicate even when each
// transaction has a different MVCC snapshot. A shared Part type occurs once per Item.
async function duplicatePart(f, type, isolation) {
  const c = await connect();
  try {
    await c.query(`begin isolation level ${isolation}`);
    await c.query('set constraints all deferred');
    const part = (
      await c.query(
        'insert into garments_erp.item_part(item_id,part_list_id) values($1,$2) returning id',
        [f.item, type],
      )
    ).rows[0].id;
    await c.query(
      'insert into garments_erp.variant_item(item_part_id,variant_id) select $1,id from garments_erp.variant where item_id=$2 order by id limit 1',
      [part, f.item],
    );
    await c.query('commit');
    return part;
  } catch (error) {
    await c.query('rollback');
    throw error;
  } finally {
    await c.end();
  }
}
for (const isolation of ['read committed', 'repeatable read', 'serializable']) {
  const f = await fixture({ draftOnly: true });
  const admin = await connect();
  const type = (
    await admin.query('insert into garments_erp.part_list(part) values($1) returning id', [
      `Duplicate race ${randomUUID()}`,
    ])
  ).rows[0].id;
  await admin.end();
  const results = await Promise.allSettled([
    duplicatePart(f, type, isolation),
    duplicatePart(f, type, isolation),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(['23505', '40001'].includes(results.find((r) => r.status === 'rejected').reason.code));
}

// Hold a verified receipt uncommitted. Direct name, membership and quantity
// edits must wait on the same Item, without relying on the frontend/RPC path.
const snapshot = await fixture();
const writer = await connect();
const editor = await connect();
try {
  await writer.query('begin');
  await actor(writer);
  await rpc(writer, 'erp_create_finished_production', [
    snapshot.item,
    snapshot.job,
    '900002',
    JSON.stringify({ [snapshot.itemSize]: 18 }),
    randomUUID(),
  ]);
  for (const sql of [
    "update garments_erp.variant set variant_name=variant_name||' edited' where item_id=$1",
    'delete from garments_erp.variant where item_id=$1',
    "insert into garments_erp.variant(item_id,variant_name) values($1,'Late variant')",
    'update garments_erp.stage_pieces sp set pieces_stock_in=1 from garments_erp.variant_item_per_job vj join garments_erp.job j on j.id=vj.job_id join garments_erp.production p on p.id=j.production_id join garments_erp.item_part ip on ip.id=p.item_part_id where sp.variant_item_per_job_id=vj.id and ip.item_id=$1 and j.latest',
  ]) {
    await editor.query('begin');
    await editor.query("set local lock_timeout='200ms'");
    await assert.rejects(editor.query(sql, [snapshot.item]), { code: '55P03' });
    await editor.query('rollback');
  }
  await writer.query('commit');
  const rows = (
    await editor.query(
      'select s.variant_name_snapshot,v.variant_name,s.share_weight_snapshot from garments_erp.item_produced_variant s join garments_erp.variant v on v.id=s.variant_id where v.item_id=$1',
      [snapshot.item],
    )
  ).rows;
  assert.equal(rows.length, 2);
  assert.ok(
    rows.every(
      (r) => r.variant_name_snapshot === r.variant_name && Number(r.share_weight_snapshot) === 1,
    ),
  );
} finally {
  await writer.query('rollback');
  await editor.query('rollback');
  await writer.end();
  await editor.end();
}
console.log(
  'PASS duplicate Variant/part-type races at three isolation levels; direct Variant and stage edits serialize with atomic receipt snapshots',
);

// First Ready entry serializes with all structural writers and consumes the
// exact reviewed revision. A failed transition must leave the Item unlocked.
for (const isolation of ['read committed', 'repeatable read', 'serializable']) {
  const f = await fixture({ draftOnly: true });
  const mover = await connect();
  const editor = await connect();
  try {
    await mover.query('begin');
    await actor(mover);
    const workspace = await rpc(mover, 'erp_production_workspace', []);
    const ready = workspace.stage.find((stage) => stage.locks_item_structure);
    const first = [...workspace.stage].sort((a, b) => a.sort_order - b.sort_order)[0];
    const started = await rpc(mover, 'erp_move_production', [
      { action: 'start', item_part_id: f.part, to_stage_id: first.id, verified_by: '900002' },
      null,
    ]);
    await mover.query('commit');
    const payload = {
      action: 'advance',
      production_id: started.production_id,
      from_job_id: started.job_id,
      to_stage_id: ready.id,
      verified_by: '900002',
      expected_transition_id: '0',
      pieces: [],
      confirm_structure_lock: true,
      expected_structure_revision: f.revision,
    };
    await editor.query(
      'update garments_erp.variant set variant_name=variant_name||$2 where item_id=$1',
      [f.item, ' revised'],
    );
    await mover.query('begin');
    await actor(mover);
    await assert.rejects(rpc(mover, 'erp_move_production', [payload, null]), { code: '40001' });
    await mover.query('rollback');
    assert.equal(
      (await editor.query('select is_locked from garments_erp.item where id=$1', [f.item])).rows[0]
        .is_locked,
      false,
    );
    assert.equal(
      (
        await editor.query(
          'select count(*)::int n from garments_erp.job_transition_log where production_id=$1',
          [started.production_id],
        )
      ).rows[0].n,
      0,
    );
    payload.expected_structure_revision = (
      await editor.query('select structure_revision from garments_erp.item where id=$1', [f.item])
    ).rows[0].structure_revision;
    await mover.query(`begin isolation level ${isolation}`);
    await actor(mover);
    await rpc(mover, 'erp_move_production', [payload, null]);
    for (const statement of [
      "update garments_erp.variant set variant_name=variant_name||' late' where item_id=$1",
      "insert into garments_erp.variant(item_id,variant_name) values($1,'Late')",
      'delete from garments_erp.item_size_list where item_id=$1',
      "update garments_erp.part_list set part=part||' changed' where id=(select part_list_id from garments_erp.item_part where item_id=$1 limit 1)",
    ]) {
      await editor.query('begin');
      await editor.query("set local lock_timeout='200ms'");
      await assert.rejects(editor.query(statement, [f.item]), { code: '55P03' });
      await editor.query('rollback');
    }
    await mover.query('commit');
    await assert.rejects(
      editor.query("update garments_erp.variant set variant_name='Late rename' where item_id=$1", [
        f.item,
      ]),
      /permanently locked/,
    );
    // Existing plan values remain editable, including after a competing lock.
    await editor.query(
      'update garments_erp.item_cut_ratio set pieces=21 where item_size_list_id=$1',
      [f.itemSize],
    );
    const quantities = (
      await editor.query(
        'select sp.pieces_stock_in from garments_erp.stage_pieces sp join garments_erp.variant_item_per_job vj on vj.id=sp.variant_item_per_job_id join garments_erp.job j on j.id=vj.job_id where j.production_id=$1 and j.latest',
        [started.production_id],
      )
    ).rows;
    assert.equal(quantities.length, 2);
    assert.ok(quantities.every((cell) => Number(cell.pieces_stock_in) === 20));
  } finally {
    await mover.query('rollback');
    await editor.query('rollback');
    await mover.end();
    await editor.end();
  }
}
console.log(
  'PASS first-Ready revision, atomic rollback, structural/catalogue lock races at three isolation levels and editable plans without historical quantity rewrite',
);

// An old catalogue snapshot must not miss an Item relationship created later.
// Portal writes use Read Committed; snapshot-isolated design writes retry fresh.
for (const isolation of ['repeatable read', 'serializable']) {
  const stale = await connect();
  const creator = await connect();
  try {
    const f = await fixture({ draftOnly: true });
    const fabric = (
      await creator.query('insert into garments_erp.fabric_type(name) values($1) returning id', [
        `Stale reference ${randomUUID()}`,
      ])
    ).rows[0].id;
    await stale.query(`begin isolation level ${isolation}`);
    await stale.query('select id from garments_erp.fabric_type where id=$1', [fabric]);
    await creator.query('begin');
    await creator.query(
      'insert into garments_erp.item_part_fabric(variant_item_id,fabric_type_id,consumption_per_piece_kg) select id,$1,0.1 from garments_erp.variant_item where item_part_id=$2',
      [fabric, f.part],
    );
    const revision = (
      await creator.query('select structure_revision from garments_erp.item where id=$1', [f.item])
    ).rows[0].structure_revision;
    await actor(creator);
    const snapshot = await rpc(creator, 'erp_production_workspace', []);
    const first = [...snapshot.stage].sort((a, b) => a.sort_order - b.sort_order)[0];
    const started = await rpc(creator, 'erp_move_production', [
      { action: 'start', item_part_id: f.part, to_stage_id: first.id, verified_by: '900002' },
      null,
    ]);
    await rpc(creator, 'erp_move_production', [
      {
        action: 'advance',
        production_id: started.production_id,
        from_job_id: started.job_id,
        to_stage_id: snapshot.stage.find((s) => s.locks_item_structure).id,
        expected_transition_id: '0',
        verified_by: '900002',
        pieces: [],
        confirm_structure_lock: true,
        expected_structure_revision: revision,
      },
      null,
    ]);
    await creator.query('commit');
    await assert.rejects(
      stale.query("update garments_erp.fabric_type set name=name||' changed' where id=$1", [
        fabric,
      ]),
      { code: '40001' },
    );
    await stale.query('rollback');
    await assert.rejects(
      stale.query("update garments_erp.fabric_type set name=name||' changed' where id=$1", [
        fabric,
      ]),
      /Referenced design/,
    );
  } finally {
    await stale.query('rollback');
    await creator.query('rollback');
    await stale.end();
    await creator.end();
  }
}
console.log('PASS stale catalogue snapshots cannot miss newly locked design references');
