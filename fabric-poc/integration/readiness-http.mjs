// Real GoTrue password + TOTP identities, PostgREST RPC and persisted business writes.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import pg from 'pg';
import { createServer } from 'node:http';
import { cpus, availableParallelism, totalmem } from 'node:os';
import { createClient } from '@supabase/supabase-js';
import { totp } from './billing-totp.mjs';
import { summarize, capacityAcceptance } from '../../scripts/ci/readiness-metrics.mjs';
import '../../scripts/ci/assert-test-db.mjs';

const runtime = JSON.parse(readFileSync('/tmp/erp-test-runtime.json', 'utf8'));
assert.equal(runtime.API_URL, 'http://127.0.0.1:55421');
assert.equal(new URL(process.env.TEST_DATABASE_URL).port, '55422');
const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
await db.connect();
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(runtime.API_URL, runtime.SERVICE_ROLE_KEY, options);
const actors = [];
const styles = Number(process.env.READINESS_STYLES || 5000);
const thinkMs = Number(process.env.READINESS_THINK_MS || 100);
assert.ok([100, 1000].includes(thinkMs), 'Use the recorded diagnostic or user-paced profile');
assert.ok(
  Number.isInteger(styles) && styles >= 50 && styles <= 5000,
  'Synthetic style count must be 50–5000',
);
const phases = [
  [15, 30000],
  [30, 30000],
  [50, 30000],
  [15, 300000],
];
const results = [];
const evidence = {
  kind: 'isolated-real-auth-http-rpc',
  commit: process.env.GITHUB_SHA || 'local',
  measuredAt: new Date().toISOString(),
  runtime: {
    node: process.version,
    platform: process.platform,
    cpuModel: cpus()[0]?.model,
    vcpus: cpus().length,
    parallelism: availableParallelism(),
    memoryBytes: totalmem(),
  },
  thinkMs,
  assumptions: `Distinct active verified employees with real password/TOTP sessions. Separate owned write records. Fixed read/write mix, ${thinkMs}ms inter-operation pause (${thinkMs === 100 ? 'aggressive diagnostic' : 'user-paced approximation'}). ${styles * 10} linked synthetic size SKUs, ${styles} single-part styles and 60-month job date distribution; not a certified five-year transaction-volume forecast. No concurrent browser/build steps on this runner.`,
  results,
};
const ok = (result) => {
  if (result.error) throw result.error;
  return result.data;
};
const code = (error) =>
  /^[A-Z0-9_]{3,24}$/.test(error.code || '')
    ? error.code
    : error.name === 'AssertionError'
      ? 'ASSERTION'
      : error.name === 'TimeoutError'
        ? 'HTTP_TIMEOUT'
        : 'CLIENT_ERROR';
const report = () =>
  writeFileSync('/tmp/erp-readiness-http.json', JSON.stringify(evidence, null, 2), { mode: 0o600 });
async function request(actor, rpc, args = {}) {
  const response = await fetch(`${runtime.API_URL}/rest/v1/rpc/${rpc}`, {
    method: 'POST',
    headers: {
      apikey: runtime.ANON_KEY,
      Authorization: `Bearer ${actor.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(12000),
  });
  const body = await response.text();
  actor.responseBytes = (actor.responseBytes || 0) + Buffer.byteLength(body);
  const data = JSON.parse(body);
  if (!response.ok)
    throw Object.assign(Error('RPC rejected'), { code: data.code || `HTTP_${response.status}` });
  return data;
}
async function resources() {
  return (
    await db.query(`select
    (select count(*)::int from pg_stat_activity where datname=current_database()) connections,
    (select count(*)::int from pg_stat_activity where datname=current_database() and wait_event_type='Lock') lock_waiters,
    (select count(*)::int from pg_locks where not granted) ungranted_locks,
    (select setting::int from pg_settings where name='max_connections') max_connections,
    deadlocks::text,temp_bytes::text,blks_read::text,blks_hit::text
    from pg_stat_database where datname=current_database()`)
  ).rows[0];
}
function runnerCpu() {
  try {
    const ticks = readFileSync('/proc/stat', 'utf8')
      .split('\n')[0]
      .trim()
      .split(/\s+/)
      .slice(1, 9)
      .map(Number);
    return Object.fromEntries(
      ['user', 'nice', 'system', 'idle', 'iowait', 'irq', 'softirq', 'steal'].map((key, index) => [
        key,
        ticks[index],
      ]),
    );
  } catch {
    return null;
  }
}
try {
  evidence.stage = 'diagnostic-setup';
  report();
  // Local-only diagnostics. Never execute this against hosted PostgreSQL.
  await db.query('create extension if not exists pg_stat_statements with schema extensions');
  // Nested tracking is configured by the disposable container owner in CI.
  // The normal observer connection does not acquire platform-superuser rights.
  evidence.stage = 'relational-fixture';
  await db.query(
    readFileSync(
      new URL('../../database/tests/readiness-http-fixture.sql', import.meta.url),
      'utf8',
    )
      .replaceAll('generate_series(1,5000)', `generate_series(1,${styles})`)
      .replaceAll('generate_series(1,50000)', `generate_series(1,${styles * 10})`),
  );
  console.log('Synthetic relational fixture validated with all constraints');
  evidence.dataset = (
    await db.query(`select
    (select count(*)::int from garments_erp.item) items,
    (select count(*)::int from garments_erp.sellable_product) skus,
    (select count(*)::int from garments_erp.sellable_unit) linked_units,
    (select count(*)::int from garments_erp.job) jobs,
    (select count(*)::int from garments_erp.stage_pieces) stage_quantities`)
  ).rows[0];
  evidence.stage = 'distinct-authentication';
  report();
  for (let i = 0; i < 50; i++) {
    const password = randomBytes(24).toString('hex');
    const email = `load-${randomBytes(12).toString('hex')}@example.invalid`;
    const { user } = ok(
      await admin.auth.admin.createUser({ email, password, email_confirm: true }),
    );
    const contact = (
      await db.query('insert into garments_erp.contacts(company_name) values($1) returning id', [
        email,
      ])
    ).rows[0].id;
    const employee = (
      await db.query(
        'insert into garments_erp.employee(employee_code,contacts_id,contact_purpose_id) values($1,$2,900001) returning id',
        [`SCE/${80000000 + i}`, contact],
      )
    ).rows[0].id;
    await db.query(
      'update garments_erp.employee_status set is_verified=true,verified_by_employee_id=900001 where employee_id=$1',
      [employee],
    );
    await db.query(
      'insert into garments_access.app_user(user_id,employee_id,is_active) values($1,$2,true)',
      [user.id, employee],
    );
    await db.query(
      "insert into garments_access.app_user_role(user_id,role_id) select $1,id from garments_access.app_role where key='ci_admin'",
      [user.id],
    );
    const client = createClient(runtime.API_URL, runtime.ANON_KEY, options);
    ok(await client.auth.signInWithPassword({ email, password }));
    const factor = ok(
      await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Isolated load' }),
    );
    ok(
      await client.auth.mfa.challengeAndVerify({
        factorId: factor.id,
        code: totp(factor.totp.secret),
      }),
    );
    const token = ok(await client.auth.getSession()).session.access_token;
    const actor = {
      token,
      employee,
      production: String(100000001 + i),
      user: user.id,
      assigned: [],
      uncertainColours: new Set(),
      uncertainAssignees: new Set(),
    };
    assert.equal((await request(actor, 'erp_account_security')).ready, true);
    // Root creation uses the same reviewed RPC as the ERP. No direct write shortcut.
    const name = `Load colour ${i}`;
    const root = randomUUID();
    const created = await request(actor, 'erp_save_fabric_document', {
      p_resource: 'colours',
      p_action: 'create',
      p_root: { table: 'color_map', id: root, before: null },
      p_changes: [
        { table: 'color_map', id: root, before: null, values: { name, pantone_code: null } },
      ],
    });
    actor.colour = created.color_map.find((row) => row.name === name);
    assert.ok(actor.colour);
    actors.push(actor);
  }
  // A deliberately stale shared review is expected to lose. Ordinary worker errors
  // are never reclassified merely because their SQLSTATE is 40001.
  console.log('50 distinct password/TOTP employee sessions verified');
  evidence.stage = 'expected-conflict';
  const shared = actors[0].colour;
  const conflicting = await Promise.all(
    actors.slice(0, 2).map(async (actor, index) => {
      try {
        const data = await request(actor, 'erp_save_fabric_document', {
          p_resource: 'colours',
          p_action: 'edit',
          p_root: { table: 'color_map', id: shared.id, before: shared },
          p_changes: [
            {
              table: 'color_map',
              id: shared.id,
              before: shared,
              values: { name: `Expected conflict ${index}`, pantone_code: null },
            },
          ],
        });
        actors[0].colour = data.color_map.find((row) => row.id === shared.id);
        return 'SUCCESS';
      } catch (error) {
        return code(error);
      }
    }),
  );
  evidence.expectedConflict = conflicting.toSorted();
  assert.deepEqual(evidence.expectedConflict, ['40001', 'SUCCESS']);
  // Real HTTP response loss after the database has committed. No browser/build workload.
  const lostActor = actors[0];
  const lostDetail = await request(lostActor, 'erp_production_part_details', {
    p_part: lostActor.production,
  });
  const lostId = randomUUID();
  const lostArgs = {
    p_request: lostId,
    p_command: 'board',
    p_args: {
      p_id: lostActor.production,
      p_expected: lostDetail.production_records[0].revision,
      p_assignees: [lostActor.employee],
      p_flags: [],
    },
  };
  let committed;
  const reachedCommit = new Promise((resolve) => {
    committed = resolve;
  });
  const proxy = createServer(async (_req, res) => {
    try {
      await request(lostActor, 'erp_production_command', lostArgs);
      committed();
    } catch {
      res.writeHead(502);
      res.end();
    }
    // Hold the response open. The client loses it after confirmed upstream commit.
  });
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  try {
    const controller = new AbortController();
    const lost = fetch(`http://127.0.0.1:${proxy.address().port}`, {
      signal: controller.signal,
    }).catch((error) => error.name);
    await Promise.race([
      reachedCommit,
      new Promise((_, reject) =>
        setTimeout(() => reject(Error('Lost-response fixture failed')), 5000),
      ),
    ]);
    controller.abort();
    assert.equal(await lost, 'AbortError');
    const status = await request(lostActor, 'erp_production_request_status', { p_request: lostId });
    assert.equal(status.status, 'committed');
    const replays = await Promise.all([
      request(lostActor, 'erp_production_command', lostArgs),
      request(lostActor, 'erp_production_command', lostArgs),
    ]);
    for (const replay of replays) assert.deepEqual(replay, status.response);
    assert.equal(
      (
        await db.query(
          'select count(*)::int count from garments_erp.production_command_receipt where request_id=$1',
          [lostId],
        )
      ).rows[0].count,
      1,
    );
    lostActor.assigned = [String(lostActor.employee)];
    lostActor.toggle = true;
    evidence.lostResponse = {
      committedReceipt: true,
      identicalConcurrentReplays: true,
      receiptCount: 1,
    };
  } finally {
    proxy.closeAllConnections();
    await new Promise((resolve) => proxy.close(resolve));
  }
  const mix = [
    'fabricRead',
    'productionRead',
    'billingRead',
    'stockRead',
    'colourWrite',
    'productionWrite',
    'billingRead',
    'stockRead',
  ];
  evidence.stage = 'http-workload';
  report();
  for (const [users, duration] of phases) {
    const metrics = Object.fromEntries(
      [...new Set(mix)].map((key) => [key, { samples: [], bytes: [], failures: 0, codes: {} }]),
    );
    const samples = [];
    let sampling = false;
    const timer = setInterval(async () => {
      if (sampling) return;
      sampling = true;
      try {
        samples.push(await resources());
      } catch {
        evidence.resourceSamplingErrors = (evidence.resourceSamplingErrors || 0) + 1;
      } finally {
        sampling = false;
      }
    }, 500);
    const cpuBefore = runnerCpu();
    const start = performance.now();
    try {
      await Promise.all(
        actors.slice(0, users).map(async (actor, index) => {
          let sequence = index;
          while (performance.now() - start < duration) {
            const operation = mix[sequence++ % mix.length];
            const before = performance.now();
            actor.responseBytes = 0;
            try {
              if (operation === 'fabricRead')
                assert.equal(
                  (
                    await request(actor, 'erp_fabric_reference_page', {
                      p_screen: 'colours',
                      p_search: '',
                      p_offset: 0,
                      p_limit: 50,
                    })
                  )._live,
                  true,
                );
              else if (operation === 'productionRead')
                assert.equal(
                  (
                    await request(actor, 'erp_production_page', {
                      p_search: '',
                      p_offset: 0,
                      p_limit: 50,
                    })
                  )._live,
                  true,
                );
              else if (operation === 'billingRead')
                await request(actor, 'erp_portal_billing_summary', { p_search: '', p_offset: 0 });
              else if (operation === 'stockRead')
                await request(actor, 'erp_finished_goods_summary', {
                  p_sku: null,
                  p_limit: 50,
                  p_offset: 0,
                });
              else if (operation === 'colourWrite') {
                const name = `Load ${index}-${users}-${sequence}`;
                actor.uncertainColours.add(name);
                const data = await request(actor, 'erp_save_fabric_document', {
                  p_resource: 'colours',
                  p_action: 'edit',
                  p_root: { table: 'color_map', id: actor.colour.id, before: actor.colour },
                  p_changes: [
                    {
                      table: 'color_map',
                      id: actor.colour.id,
                      before: actor.colour,
                      values: { name, pantone_code: null },
                    },
                  ],
                });
                const saved = data.color_map.find((row) => row.id === actor.colour.id);
                assert.equal(saved?.name, name);
                actor.colour = saved;
                actor.uncertainColours.clear();
              } else {
                // Obtain the reviewed revision through the existing record-scoped
                // HTTP boundary; include that read and response decoding in latency.
                const detail = await request(actor, 'erp_production_part_details', {
                  p_part: actor.production,
                });
                const revision = detail.production_records[0].revision;
                actor.toggle = !actor.toggle;
                const assigned = actor.toggle ? [actor.employee] : [];
                actor.uncertainAssignees.add(JSON.stringify(assigned.map(String)));
                await request(actor, 'erp_production_command', {
                  p_request: randomUUID(),
                  p_command: 'board',
                  p_args: {
                    p_id: actor.production,
                    p_expected: revision,
                    p_assignees: assigned,
                    p_flags: [],
                  },
                });
                actor.assigned = assigned;
                actor.uncertainAssignees.clear();
              }
              metrics[operation].samples.push(performance.now() - before);
              metrics[operation].bytes.push(actor.responseBytes);
            } catch (error) {
              const m = metrics[operation];
              m.failures++;
              const key = code(error);
              m.codes[key] = (m.codes[key] || 0) + 1;
            }
            await new Promise((resolve) => setTimeout(resolve, thinkMs));
          }
        }),
      );
    } finally {
      clearInterval(timer);
    }
    const cpuAfter = runnerCpu();
    // A client timeout can lose a response after a commit. Wait for this isolated
    // PostgREST to quiesce, then distinguish known attempted values from unexplained
    // state. Neither uncertainty nor mismatches pass acceptance; retain all phases.
    const reconciliation = {
      unacknowledgedCommandsObserved: 0,
      unexpectedStates: 0,
      reloadFailures: 0,
      inFlightRequests: 0,
    };
    const quietDeadline = performance.now() + 15000;
    do {
      reconciliation.inFlightRequests = (
        await db.query(
          "select count(*)::int count from pg_stat_activity where usename='authenticator' and state='active' and datname=current_database()",
        )
      ).rows[0].count;
      if (!reconciliation.inFlightRequests) break;
      await new Promise((resolve) => setTimeout(resolve, 500));
    } while (performance.now() < quietDeadline);
    for (const actor of actors.slice(0, users)) {
      const name = (
        await db.query('select name from garments_erp.color_map where id=$1', [actor.colour.id])
      ).rows[0].name;
      if (name !== actor.colour.name) {
        if (actor.uncertainColours.has(name)) reconciliation.unacknowledgedCommandsObserved++;
        else reconciliation.unexpectedStates++;
        // Restore the reviewed client row through HTTP, not diagnostic SQL.
        try {
          const snapshot = await request(actor, 'erp_fabric_reference_record', {
            p_screen: 'colours',
            p_id: actor.colour.id,
          });
          const row = snapshot.color_map.find((row) => row.id === actor.colour.id);
          assert.ok(row);
          actor.colour = row;
          actor.uncertainColours.clear();
        } catch {
          reconciliation.reloadFailures++;
        }
      }
      const assigned = (
        await db.query(
          'select assigned_employees_id::text id from garments_erp.job_assignees where production_id=$1 order by id',
          [actor.production],
        )
      ).rows.map((row) => row.id);
      const actual = JSON.stringify(assigned);
      if (actual !== JSON.stringify(actor.assigned.map(String))) {
        if (actor.uncertainAssignees.has(actual)) reconciliation.unacknowledgedCommandsObserved++;
        else reconciliation.unexpectedStates++;
      }
    }
    const elapsed = performance.now() - start;
    const measured = Object.fromEntries(
      Object.entries(metrics).map(([name, m]) => {
        const value = m.samples.length
          ? summarize(m.samples, m.failures, elapsed)
          : { successes: 0, failures: m.failures };
        const threshold = name.endsWith('Write') ? 2000 : 1000;
        return [
          name,
          {
            ...value,
            codes: m.codes,
            responseBytes: m.bytes.length
              ? {
                  mean: m.bytes.reduce((a, b) => a + b, 0) / m.bytes.length,
                  max: Math.max(...m.bytes),
                }
              : null,
            thresholdMs: threshold,
            pass: value.successes > 0 && m.failures === 0 && value.p95Ms <= threshold,
          },
        ];
      }),
    );
    results.push({
      users,
      requestedDurationMs: duration,
      elapsedMs: elapsed,
      metrics: measured,
      reconciliation,
      resourceSamples: samples,
      // Host-wide Linux counters, not per-database CPU or a capacity gate.
      runnerCpu: { before: cpuBefore, after: cpuAfter },
      runnerRssBytes: process.memoryUsage().rss,
    });
    report();
    console.log(JSON.stringify({ users, metrics: measured, reconciliation }));
  }
  evidence.receiptStorage = (
    await db.query(
      'select count(*)::int count,round(avg(pg_column_size(r)))::int mean_row_bytes,max(pg_column_size(r))::int max_row_bytes from garments_erp.production_command_receipt r',
    )
  ).rows[0];
  evidence.expensiveQueries = (
    await db.query(`select query,queryid::text,calls,total_exec_time,mean_exec_time,max_exec_time,rows,shared_blks_hit,shared_blks_read,temp_blks_written,
    md5(query) query_digest from extensions.pg_stat_statements where dbid=(select oid from pg_database where datname=current_database()) order by total_exec_time desc limit 20`)
  ).rows.map(({ query, ...metrics }) => ({
    ...metrics,
    relations: [
      ...new Set([...query.matchAll(/garments_erp[.]([a-z_]+)/g)].map((match) => match[1])),
    ],
    operation:
      /^(select|insert|update|delete|exists)\b/i.exec(query.trim())?.[1]?.toLowerCase() ||
      'routine',
  }));
  // Only known synthetic SQL; no arbitrary execution of statistics/log contents.
  evidence.plans = [];
  for (const [name, sql, args] of [
    [
      'production-job-lookup',
      'select id from garments_erp.job where production_id=$1',
      [actors[0].production],
    ],
    ['production-document', 'select garments_erp.production_document($1)', [actors[0].production]],
    [
      'stock-size-lookup',
      'select id from garments_erp.sellable_unit where item_size_list_id=$1',
      [100000001],
    ],
  ]) {
    const plan = (await db.query('explain (analyze,buffers,format json) ' + sql, args)).rows[0][
      'QUERY PLAN'
    ];
    evidence.plans.push({ name, plan });
  }
  // Post-workload probes do not warm or alter any timed phase. A large legacy
  // response is now refused safely; its historical timeout evidence is retained.
  evidence.postWorkloadReadComparison = [];
  for (const [rpc, args] of [
    ['erp_production_workspace', {}],
    ['erp_production_page', { p_limit: 50 }],
  ]) {
    actors[0].responseBytes = 0;
    const start = performance.now();
    try {
      await request(actors[0], rpc, args);
      evidence.postWorkloadReadComparison.push({
        rpc,
        elapsedMs: performance.now() - start,
        responseBytes: actors[0].responseBytes,
        code: 'SUCCESS',
      });
    } catch (error) {
      evidence.postWorkloadReadComparison.push({
        rpc,
        elapsedMs: performance.now() - start,
        responseBytes: actors[0].responseBytes,
        code: code(error),
      });
    }
  }
  evidence.acceptancePolicy = 'owner-approved-user-paced-2026-12-06';
  evidence.acceptance = capacityAcceptance(results, thinkMs, evidence.resourceSamplingErrors);
  report();
  assert.ok(
    evidence.acceptance.operationalPass,
    'HTTP operational latency/integrity/recovery acceptance failed; strict diagnostics retained',
  );
} catch (error) {
  evidence.fatal = {
    code: code(error),
    table: error.table,
    column: error.column,
    constraint: error.constraint,
    ...(evidence.stage === 'relational-fixture'
      ? {
          fixtureMessage: String(error.message).slice(0, 240),
          fixtureContext: String(error.where || '')
            .split('\n')[0]
            .slice(0, 180),
        }
      : {}),
  };
  console.error(JSON.stringify(evidence.fatal));
  console.error(
    'Controlled HTTP acceptance failed at ' +
      evidence.stage +
      ' (' +
      code(error) +
      '); inspect sanitized evidence',
  );
  process.exitCode = 1;
} finally {
  report();
  await db.end();
}
