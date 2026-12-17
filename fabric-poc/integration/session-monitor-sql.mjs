import pg from 'pg';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
function isolatedSessionDatabase() {
  const url = new URL(process.env.SESSION_TEST_DB);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.port, '55422');
  assert.match(url.pathname, /^\/session_monitor_test_\d+$/);
  return url.href;
}
const c = new pg.Client({ connectionString: isolatedSessionDatabase() });
await c.connect();
const admin = '00000000-0000-4000-8000-000000000001',
  viewer = '00000000-0000-4000-8000-000000000002';
const id = '10000000-0000-4000-8000-000000000001',
  other = '90000000-0000-4000-8000-000000000099';
async function claims(user = admin, session = id) {
  await c.query(
    "select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
    [
      user,
      JSON.stringify({
        sub: user,
        aal: 'aal2',
        amr: [{ method: 'password' }],
        session_id: session,
      }),
    ],
  );
}
try {
  // Execute existing last-administrator assertions against the proven isolated fixture.
  execFileSync(process.execPath, ['fabric-poc/integration/account-security.mjs'], {
    env: { ...process.env, TEST_DATABASE_URL: isolatedSessionDatabase() },
    stdio: 'inherit',
  });
  await c.query('begin');
  await c.query(
    "insert into auth.sessions(id,user_id,created_at,updated_at,aal) values($1,$2,now(),now(),'aal2')",
    [other, admin],
  );
  await c.query("update auth.sessions set ip='198.51.100.1' where id=$1", [other]);
  await c.query('set local role authenticated');
  await claims(admin, other);
  await c.query("select public.erp_observe_session('mobile','Android','Chrome')");
  await c.query('reset role');
  await c.query("update auth.sessions set ip='198.51.100.2' where id=$1", [other]);
  await c.query('set local role authenticated');
  await claims();
  await c.query("select public.erp_observe_session('computer','Linux','Firefox')");
  const before = (await c.query('select public.erp_session_monitor() data')).rows[0].data;
  assert.equal(before.sessions.find((s) => s.id === id).current, true);
  assert.equal(before.sessions.find((s) => s.id === id).os, 'Linux');
  await c.query("select public.erp_observe_session('mobile','spoofed','spoofed')");
  assert.equal(
    (await c.query('select public.erp_session_monitor() data')).rows[0].data.sessions.find(
      (s) => s.id === id,
    ).os,
    'Linux',
  );
  await c.query('reset role');
  const observed = (
    await c.query(
      'select ctid::text version from garments_access.session_history where session_id=$1',
      [id],
    )
  ).rows[0].version;
  await c.query('set local role authenticated');
  const started = performance.now();
  await c.query(
    "select public.erp_observe_session('computer','Linux','Firefox') from generate_series(1,50)",
  );
  const elapsed = performance.now() - started;
  await c.query('reset role');
  assert.equal(
    (
      await c.query(
        'select ctid::text version from garments_access.session_history where session_id=$1',
        [id],
      )
    ).rows[0].version,
    observed,
  );
  console.log(
    `PASS activity throttle: 50 repeated observations, zero metadata updates, ${elapsed.toFixed(1)} ms locally`,
  );
  await c.query('set local role authenticated');
  await c.query('reset role');
  await c.query("update auth.sessions set aal='aal1' where id=$1", [other]);
  await c.query('set local role authenticated');
  assert.equal(
    (await c.query('select public.erp_session_monitor() data')).rows[0].data.sessions.find(
      (s) => s.id === other,
    ).status,
    'restricted',
  );
  await c.query('reset role');
  await c.query(
    "update auth.sessions set aal='aal2',not_after=now()-interval '1 second' where id=$1",
    [other],
  );
  await c.query('set local role authenticated');
  assert.equal(
    (await c.query('select public.erp_session_monitor() data')).rows[0].data.sessions.find(
      (s) => s.id === other,
    ).status,
    'expired',
  );
  await c.query('reset role');
  await c.query('update auth.sessions set not_after=null where id=$1', [other]);
  await c.query(
    "update garments_access.session_history set last_active_at=now()-interval '6 minutes' where session_id=$1",
    [id],
  );
  await c.query('set local role authenticated');
  await c.query("select public.erp_observe_session('computer','Linux','Firefox')");
  await c.query('reset role');
  assert.equal(
    (
      await c.query(
        "select last_active_at>now()-interval '1 second' recent from garments_access.session_history where session_id=$1",
        [id],
      )
    ).rows[0].recent,
    true,
  );
  await c.query('set local role authenticated');
  await c.query('select public.erp_revoke_sessions($1,$2)', [admin, other]);
  const data = (await c.query('select public.erp_session_monitor() data')).rows[0].data;
  assert.equal(data.sessions.find((s) => s.id === other).status, 'revoked');
  assert.equal(data.sessions.find((s) => s.id === other).revoked_by, admin);
  assert.equal(data.sessions.find((s) => s.id === other).ip, '198.51.100.2');
  assert.equal(data.sessions.find((s) => s.id === id).status, 'valid');
  await claims(admin, other);
  assert.equal(
    (await c.query("select (public.erp_account_security()->>'ready')::boolean ok")).rows[0].ok,
    false,
  );
  await c.query('rollback');
  await c.query('begin');
  await c.query('set local role authenticated');
  await claims(viewer, '10000000-0000-4000-8000-000000000002');
  await assert.rejects(c.query('select public.erp_session_monitor()'), (e) => e.code === '42501');
  await c.query('rollback');
  await c.query('begin');
  await c.query('set local role authenticated');
  await claims(viewer, '10000000-0000-4000-8000-000000000002');
  await assert.rejects(
    c.query('select public.erp_revoke_sessions($1,$2)', [admin, id]),
    (e) => e.code === '42501',
  );
  await c.query('rollback');
  console.log(
    'PASS session SQL registration/throttle, isolated revocation, stale claims, admin permissions and audit attribution',
  );
} finally {
  await c.query('rollback');
  await c.end();
}

// Native logout must complete even while account disable holds auth.users first.
// A history FK to that user would wait here, then deadlock with account session deletion.
const account = new pg.Client({ connectionString: isolatedSessionDatabase() });
const logout = new pg.Client({ connectionString: isolatedSessionDatabase() });
await account.connect();
await logout.connect();
let concurrentId;
try {
  concurrentId = (
    await account.query(
      'insert into auth.sessions(id,user_id,created_at,updated_at) values(gen_random_uuid(),$1,now(),now()) returning id',
      [admin],
    )
  ).rows[0].id;
  await account.query('begin');
  await logout.query('begin');
  await account.query('select id from auth.users where id=$1 for update', [admin]);
  await logout.query("set local statement_timeout='2s'");
  assert.equal(
    (await logout.query('delete from auth.sessions where id=$1', [concurrentId])).rowCount,
    1,
  );
  await logout.query('commit');
  assert.equal(
    (await account.query('delete from auth.sessions where id=$1', [concurrentId])).rowCount,
    0,
  );
  await account.query('rollback');
  console.log(
    'PASS concurrent native logout/account-disable lock order without a history FK deadlock',
  );
} finally {
  await account.query('rollback');
  await logout.query('rollback');
  if (concurrentId) {
    await account.query('delete from auth.sessions where id=$1', [concurrentId]);
    await account.query('delete from garments_access.session_history where session_id=$1', [
      concurrentId,
    ]);
  }
  await account.end();
  await logout.end();
}
