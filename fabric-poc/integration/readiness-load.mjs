import pg from 'pg';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { writeFileSync } from 'node:fs';
import '../../scripts/ci/assert-test-db.mjs';
import { summarize } from '../../scripts/ci/readiness-metrics.mjs';

// Guarded database RPC measurements, not HTTP/browser or full-business capacity certification.
const extended = process.env.READINESS_EXTENDED === '1';
const users = extended ? [15, 30, 50, 15] : [4];
const durationMs = extended ? [30000, 30000, 30000, 300000] : [2000];
const admin = '00000000-0000-4000-8000-000000000001';
const run = 'readiness-' + randomUUID();
const control = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
await control.connect();
const results = [];
const colours = [];
async function actor(db) {
  await db.query('begin');
  await db.query('set local role authenticated');
  await db.query("select set_config('request.jwt.claims',$1,true)", [
    JSON.stringify({
      sub: admin,
      aal: 'aal2',
      session_id: '10000000-0000-4000-8000-000000000001',
      amr: [{ method: 'password' }],
    }),
  ]);
}

async function resources() {
  return (
    await control.query(`select
    (select count(*)::int from pg_stat_activity where datname=current_database()) connections,
    (select setting::int from pg_settings where name='max_connections') max_connections,
    temp_bytes::text, deadlocks::text, blks_read::text, blks_hit::text
    from pg_stat_database where datname=current_database()`)
  ).rows[0];
}
const commands = [
  ['fabricRead', 'select public.erp_fabric_snapshot()', null, 1000],
  ['productionRead', 'select public.erp_production_workspace()', null, 1000],
  ['billingRead', "select public.erp_portal_billing_summary('',0)", null, 1000],
  ['colourWrite', 'select public.erp_save_fabric_document($1,$2,$3,$4) result', true, 2000],
];
try {
  for (let worker = 0; worker < Math.max(...users); worker++) {
    await actor(control);
    const id = randomUUID();
    const name = `${run}-${worker}`;
    const response = await control.query(
      'select public.erp_save_fabric_document($1,$2,$3,$4) result',
      [
        'colours',
        { table: 'color_map', id, before: null },
        'create',
        JSON.stringify([
          { table: 'color_map', id, before: null, values: { name, pantone_code: null } },
        ]),
      ],
    );
    colours.push(response.rows[0].result.color_map.find((row) => row.name === name));
    assert.ok(colours[worker], 'Business write fixture was not persisted');
    await control.query('commit');
  }
  const dataset = (
    await control.query(`select
      (select count(*) from garments_erp.item)::int items,
      (select count(*) from garments_erp.job)::int jobs,
      (select count(*) from garments_erp.sellable_product)::int sellable_products`)
  ).rows[0];
  for (let phase = 0; phase < users.length; phase++) {
    const metrics = Object.fromEntries(
      commands.map(([name]) => [name, { samples: [], failures: 0, errorCodes: {} }]),
    );
    const beforeResources = await resources();
    const started = performance.now();
    const clients = [];
    let infrastructureError = false;
    let connectedResources;
    try {
      // Stagger acquisition; at 50 direct sessions a small instance may saturate.
      for (let worker = 0; worker < users[phase]; worker++) {
        const db = new pg.Client({
          connectionString: process.env.TEST_DATABASE_URL,
          connectionTimeoutMillis: 5000,
          query_timeout: 10000,
        });
        db.on('error', () => {});
        clients.push(db);
        await db.connect();
      }
      connectedResources = await resources();
      const stopAt = performance.now() + durationMs[phase];
      await Promise.all(
        clients.map(async (db, worker) => {
          let sequence = 0;
          while (performance.now() < stopAt) {
            const [name, sql, write] = commands[sequence % commands.length];
            const before = performance.now();
            try {
              await actor(db);
              await db.query("set local statement_timeout='8s'");
              const row = colours[worker];
              const nextName = `${run}-${worker}-${sequence}`;
              const response = await db.query(
                sql,
                write
                  ? [
                      'colours',
                      { table: 'color_map', id: row.id, before: row },
                      'edit',
                      JSON.stringify([
                        {
                          table: 'color_map',
                          id: row.id,
                          before: row,
                          values: { name: nextName, pantone_code: null },
                        },
                      ]),
                    ]
                  : [],
              );
              await db.query('commit');
              const elapsed = performance.now() - before;
              if (write) {
                const updated = response.rows[0].result.color_map.find(
                  (value) => value.id === row.id,
                );
                assert.ok(updated, 'Business write response lost the reviewed record');
                const saved = await control.query(
                  'select name from garments_erp.color_map where id=$1',
                  [row.id],
                );
                assert.equal(saved.rows[0]?.name, nextName);
                colours[worker] = updated;
              }
              metrics[name].samples.push(elapsed);
            } catch (error) {
              metrics[name].failures++;
              const code = /^[A-Z0-9]{5}$/.test(error.code || '')
                ? error.code
                : error.name === 'AssertionError'
                  ? 'ASSERTION'
                  : 'CLIENT_ERROR';
              metrics[name].errorCodes[code] = (metrics[name].errorCodes[code] || 0) + 1;
              await db.query('rollback').catch(() => {});
            }
            sequence++;
            // Human pacing; closed-loop concurrency, not unbounded RPS.
            await new Promise((resolve) => setTimeout(resolve, extended ? 100 : 20));
          }
        }),
      );
    } catch {
      infrastructureError = true;
    } finally {
      await Promise.all(clients.map((db) => db.end().catch(() => {})));
    }
    const elapsedMs = performance.now() - started;
    const measured = Object.fromEntries(
      commands.map(([name, , , threshold]) => {
        const { samples, failures } = metrics[name];
        const value = samples.length
          ? summarize(samples, failures, elapsedMs)
          : { successes: 0, failures };
        return [
          name,
          {
            ...value,
            errorCodes: metrics[name].errorCodes,
            thresholdMs: threshold,
            pass: samples.length > 0 && failures === 0 && value.p95Ms <= threshold,
          },
        ];
      }),
    );
    results.push({
      users: users[phase],
      requestedDurationMs: durationMs[phase],
      elapsedMs,
      infrastructureError,
      resources: {
        before: beforeResources,
        connected: connectedResources,
        after: await resources(),
        runnerRssBytes: process.memoryUsage().rss,
      },
      metrics: measured,
    });
  }
  const report = {
    kind: 'synthetic-direct-database-RPC',
    measuredAt: new Date().toISOString(),
    runtime: { node: process.version, platform: process.platform, architecture: process.arch },
    commit: process.env.GITHUB_SHA || 'local',
    extended,
    dataset,
    assumptions:
      '75% Fabric/Production/Billing reads and 25% reviewed Colour edits; one seeded admin identity, independent per-worker business records; no HTTP/Auth/browser latency or manufacturing-write capacity claim. Final 15-user phase is five-minute sustained smoke, not long endurance certification.',
    results,
  };
  writeFileSync('/tmp/erp-readiness-load.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  assert.ok(
    results.every((r) => !r.infrastructureError && Object.values(r.metrics).every((m) => m.pass)),
    'Readiness RPC thresholds/error or infrastructure gate failed; see sanitized report',
  );
} finally {
  await control.query('rollback');
  await control.query('delete from garments_erp.color_map where id=any($1::bigint[])', [
    colours.filter(Boolean).map((row) => row.id),
  ]);
  await control.end();
}
