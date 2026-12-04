import pg from 'pg';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import '../../scripts/ci/assert-test-db.mjs';
const owner = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const key = 'recovery-' + randomUUID();
const control = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
const clients = [];
await control.connect();
async function connection() {
  const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  db.on('error', () => {});
  clients.push(db);
  await db.connect();
  return db;
}
async function begin(db) {
  await db.query('begin');
  await db.query('set local role authenticated');
  await db.query("select set_config('request.jwt.claims',$1,true)", [
    JSON.stringify({ sub: owner }),
  ]);
}
async function save(db, value, account = owner) {
  return db.query('select public.erp_grid_preferences($1,$2,$3)', [key, account, { value }]);
}
async function saved() {
  return (
    await control.query(
      'select preferences from public.erp_user_grid_preferences where user_id=$1 and grid_key=$2',
      [owner, key],
    )
  ).rows[0]?.preferences;
}
try {
  const db = await connection();
  await begin(db);
  await save(db, 'must-roll-back');
  await db.query("set local statement_timeout='50ms'");
  await assert.rejects(db.query('select pg_sleep(1)'), { code: '57014' });
  await db.query('rollback');
  assert.equal(await saved(), undefined, 'timeout cannot partially commit preceding mutation');
  await begin(db);
  await assert.rejects(save(db, 'impersonation', other), { code: '42501' });
  await db.query('rollback');
  assert.equal(await saved(), undefined, 'cross-account attempt writes nothing');
  await begin(db);
  await save(db, 'committed');
  await db.query('commit');
  await begin(db);
  await save(db, 'committed');
  await db.query('commit');
  assert.deepEqual(await saved(), { value: 'committed' }, 'retry retains one keyed record');
  const pid = (await db.query('select pg_backend_pid() pid')).rows[0].pid;
  await control.query('select pg_terminate_backend($1)', [pid]);
  assert.deepEqual(
    await saved(),
    { value: 'committed' },
    'acknowledged committed write survives connection loss',
  );
  const interrupted = await connection();
  const interruptedPid = (await interrupted.query('select pg_backend_pid() pid')).rows[0].pid;
  await begin(interrupted);
  await save(interrupted, 'uncommitted');
  await control.query('select pg_terminate_backend($1)', [interruptedPid]);
  assert.deepEqual(
    await saved(),
    { value: 'committed' },
    'interrupted transaction preserves prior commit',
  );
  console.log(
    'PASS actual RPC timeout rollback, cross-account denial, duplicate retry, committed preservation and disconnected transaction rollback',
  );
} finally {
  await Promise.all(clients.map((db) => db.end().catch(() => {})));
  await control.query(
    'delete from public.erp_user_grid_preferences where user_id=$1 and grid_key=$2',
    [owner, key],
  );
  await control.end();
}
