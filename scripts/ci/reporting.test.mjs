import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createReportingHandler, csvCell } from '../../supabase/functions/reporting/gateway.js';
import {
  validateCatalogue,
  requireDocumentation,
  registryPath,
  cataloguePath,
} from './check-reporting-docs.mjs';
import {
  deploymentArguments,
  functionChanged,
  validateDeployments,
  verifyFunction,
  deploy,
} from './deploy-accounts.mjs';
const reports = JSON.parse(readFileSync(registryPath, 'utf8'));
const doc = readFileSync(cataloguePath, 'utf8');
const manifest = JSON.parse(readFileSync('supabase/functions/deployments.json', 'utf8'));
const config = readFileSync('supabase/config.toml', 'utf8');
function fixture({ data = [], error = null, token = 'synthetic', registry = reports } = {}) {
  const calls = [];
  const handler = createReportingHandler({
    reports: registry,
    token: () => token,
    rpc: async (...args) => {
      calls.push(args);
      return { data, error };
    },
  });
  return {
    calls,
    request: (query = 'report=lab_dip&token=synthetic', method = 'GET') =>
      handler(new Request('https://example.invalid/?' + query, { method })),
  };
}
test('reporting validates token before dispatch and fails closed if not configured', async () => {
  for (const query of ['report=lab_dip', 'report=lab_dip&token=wrong', 'report=lab_dip&token=']) {
    const f = fixture();
    assert.equal((await f.request(query)).status, 401);
    assert.equal(f.calls.length, 0);
  }
  assert.equal((await fixture({ token: '' }).request()).status, 401);
  const f = fixture();
  assert.equal((await f.request()).status, 200);
  assert.deepEqual(f.calls, [['get_lab_dip_report', {}]]);
});
test('reporting unknown, inherited names and missing reports never invoke RPC', async () => {
  for (const name of ['unknown', '__proto__', 'constructor', '']) {
    const f = fixture();
    assert.equal((await f.request('token=synthetic&report=' + name)).status, 404);
    assert.equal(f.calls.length, 0);
  }
  assert.equal((await fixture().request('', 'POST')).status, 405);
});
test('CSV keeps exact headers, order, CRLF, escaping, nulls and formula protection', async () => {
  const f = fixture({
    data: [
      {
        colour: ' Ocean, "Blue"\nNext',
        pantone_code: null,
        brand: ' \t=HYPERLINK("bad")',
        edition: 1,
        version: 2,
        current_status: 'Approved',
      },
    ],
  });
  const response = await f.request();
  assert.equal(
    await response.text(),
    '"Colour","Pantone Code","Brand","Edition","Version","Current Status"\r\n" Ocean, ""Blue""\nNext","","\' \t=HYPERLINK(""bad"")","1","2","Approved"',
  );
  assert.equal(response.headers.get('Content-Type'), 'text/csv; charset=utf-8');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  for (const value of ['=1', '+1', '-1', '@foo', ' \n=1'])
    assert.equal(csvCell(value), '"\'' + value + '"');
  assert.equal(csvCell(-1), '"-1"');
  assert.equal(csvCell(undefined), '""');
  assert.equal((await (await fixture().request()).text()).split('\r\n').length, 1);
});
test('RPC failures are generic and extra inputs cannot select SQL or RPC', async () => {
  for (const options of [{ error: { message: 'private' } }, { data: null }]) {
    const r = await fixture(options).request();
    assert.equal(r.status, 500);
    assert.equal(await r.text(), 'Report execution failed');
  }
  const f = fixture();
  await f.request('report=lab_dip&token=synthetic&rpc=delete_all&sql=drop');
  assert.deepEqual(f.calls, [['get_lab_dip_report', {}]]);
});
test('future typed inputs validate required, integer range, enum and pass only predefined args', async () => {
  const registry = {
    ...reports,
    synthetic: {
      ...reports.lab_dip,
      parameters: {
        edition: {
          type: 'integer',
          required: true,
          acceptedValues: [1, 2],
          description: 'Edition',
        },
      },
    },
  };
  for (const raw of [
    '',
    '&edition=3',
    '&edition=1.5',
    '&edition=9007199254740993',
    '&edition=no',
  ]) {
    const f = fixture({ registry });
    assert.equal((await f.request('report=synthetic&token=synthetic' + raw)).status, 400);
    assert.equal(f.calls.length, 0);
  }
  const f = fixture({ registry });
  assert.equal((await f.request('report=synthetic&token=synthetic&edition=2&sql=bad')).status, 200);
  assert.deepEqual(f.calls, [['get_lab_dip_report', { edition: 2 }]]);
});
test('catalogue validates all registered reports and mandatory fields', () => {
  assert.equal(validateCatalogue(reports, doc).size, 1);
  for (const heading of [
    'Description',
    'Parameters',
    'Authentication',
    'Sample request',
    'Output columns',
    'Sample output',
    'Google Sheets IMPORTDATA',
    'Google Sheets Named Function',
    'PostgreSQL function',
    'Errors',
  ])
    assert.throws(() => validateCatalogue(reports, doc.replace('### ' + heading, '### Missing')));
  assert.throws(() => validateCatalogue({ ...reports, new_report: reports.lab_dip }, doc));
  assert.throws(() => validateCatalogue({}, doc));
  assert.doesNotThrow(() => validateCatalogue({}, doc.replace('\nActive\n', '\nRetired\n')));
  assert.throws(() =>
    validateCatalogue(reports, doc.replace(/\| Colour +\| text/, '| Wrong | text')),
  );
  assert.throws(() =>
    validateCatalogue(reports, doc.replace('public.get_lab_dip_report()', 'public.other()')),
  );
});
test('documentation changes are required for reporting create modify delete and SQL changes only', () => {
  for (const changed of [
    ['supabase/functions/reporting/index.ts'],
    [registryPath],
    ['supabase/functions/reporting/new.ts'],
    ['supabase/functions/reporting/deleted.ts'],
    ['supabase/migrations/new.sql'],
  ]) {
    const args = {
      changed,
      before: reports,
      after: reports,
      sqlChanges: { 'supabase/migrations/new.sql': 'drop function public.get_lab_dip_report();' },
      documentationChanged: false,
    };
    assert.throws(() => requireDocumentation(args));
    assert.doesNotThrow(() => requireDocumentation({ ...args, documentationChanged: true }));
  }
  assert.doesNotThrow(() =>
    requireDocumentation({
      changed: ['supabase/functions/erp-accounts/index.ts', 'supabase/migrations/unrelated.sql'],
      before: reports,
      after: reports,
      sqlChanges: { 'supabase/migrations/unrelated.sql': 'create function public.other()' },
      documentationChanged: false,
    }),
  );
});
test('managed functions preserve per-function JWT, explicit retirement and anonymous probes', async () => {
  validateDeployments(manifest, Object.keys(manifest), config);
  assert.throws(() =>
    validateDeployments({ ...manifest, reporting: undefined }, ['erp-accounts'], config),
  );
  const removed = { ...manifest };
  delete removed.reporting;
  assert.throws(() => validateDeployments(removed, ['erp-accounts'], config, manifest));
  assert.throws(() =>
    validateDeployments(
      manifest,
      Object.keys(manifest),
      config.replace('[functions.reporting]', '[functions.other]'),
    ),
  );
  validateDeployments(
    {
      ...manifest,
      reporting: {
        status: 'retired',
        reason: 'Reviewed retirement',
        retirement: 'Keep hosted tombstone returning 410',
      },
    },
    Object.keys(manifest).filter((slug) => slug !== 'reporting'),
    config,
    manifest,
  );
  let probed;
  await verifyFunction(
    'reporting',
    manifest.reporting,
    'https://example.invalid',
    async (url, options) => {
      probed = { url, options };
      return new Response('Unauthorized', { status: 401 });
    },
  );
  assert.equal(probed.url.search, '?report=lab_dip');
  assert.equal(probed.options.method, 'GET');
  await assert.rejects(
    verifyFunction(
      'reporting',
      manifest.reporting,
      'https://example.invalid',
      async () => new Response('Unexpected', { status: 200 }),
    ),
  );
});
test('function changes compare the last published release including configuration and deployment code', () => {
  let args;
  assert.equal(
    functionChanged('reporting', 'a'.repeat(40), 'b'.repeat(40), (...call) => {
      args = call;
      return { status: 0 };
    }),
    false,
  );
  assert.ok(args[1].includes('supabase/functions/reporting'));
  assert.ok(args[1].includes('supabase/config.toml'));
  assert.ok(args[1].includes('supabase/functions/deployments.json'));
  assert.equal(functionChanged('reporting', undefined, 'b'.repeat(40)), true);
  assert.equal(
    functionChanged('erp-accounts', 'a'.repeat(40), 'b'.repeat(40), () => ({ status: 128 })),
    true,
  );
});
test('deployment keeps production guards and migrations precede functions before publishing', async () => {
  await assert.rejects(deploy({ env: { GITHUB_ACTIONS: 'false' } }), /main/);
  const workflow = readFileSync('.github/workflows/verify.yml', 'utf8');
  assert.ok(
    workflow.indexOf('node scripts/ci/migrate-production.mjs') <
      workflow.indexOf('node scripts/ci/deploy-accounts.mjs'),
  );
  assert.ok(
    workflow.indexOf('node scripts/ci/deploy-accounts.mjs') <
      workflow.indexOf('node scripts/ci/workers-deploy.mjs'),
  );
  assert.match(workflow, /needs: gate/);
  assert.match(workflow, /environment: production/);
});

test('real git changesets enforce reporting docs for create, SQL edit, deletion and config but ignore operational changes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reporting-doc-contract-'));
  const command = resolve('scripts/ci/check-reporting-docs.mjs');
  const put = (path, text) => {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const run = (base) =>
    spawnSync(process.execPath, [command], {
      cwd: dir,
      env: { ...process.env, REPORTING_DIFF_BASE: base },
      encoding: 'utf8',
    });
  try {
    git('init', '-q');
    git('config', 'user.email', 'synthetic@example.invalid');
    git('config', 'user.name', 'Synthetic Test');
    put(registryPath, '{}');
    put(cataloguePath, '# Reporting API catalogue\n');
    put('supabase/functions/reporting/index.ts', '// synthetic gateway');
    put('supabase/config.toml', '[functions.reporting]\nverify_jwt = false\n');
    put('supabase/functions/deployments.json', JSON.stringify({ reporting: manifest.reporting }));
    put(
      'supabase/migrations/20000101000000_report.sql',
      readFileSync('database/tests/reporting-manual.sql', 'utf8'),
    );
    git('add', '.');
    git('commit', '-qm', 'Empty registry');
    let base = git('rev-parse', 'HEAD');
    put(registryPath, JSON.stringify(reports));
    assert.notEqual(run(base).status, 0);
    put(cataloguePath, doc);
    assert.equal(run(base).status, 0, run(base).stderr);
    put('database/drafts/obsolete.sql', 'select 1;');
    git('add', '.');
    git('commit', '-qm', 'Registered report');
    base = git('rev-parse', 'HEAD');
    git('rm', 'database/drafts/obsolete.sql');
    assert.equal(run(base).status, 0, run(base).stderr);
    git('commit', '-qm', 'Remove unrelated draft');
    assert.equal(run(base).status, 0, run(base).stderr);
    put(
      'supabase/migrations/20000101000001_change.sql',
      'revoke execute on function public.get_lab_dip_report() from anon;',
    );
    assert.notEqual(run(base).status, 0);
    put(cataloguePath, doc + '\nReviewed reporting permission contract.\n');
    assert.equal(run(base).status, 0, run(base).stderr);
    git('add', '.');
    git('commit', '-qm', 'Document SQL contract');
    base = git('rev-parse', 'HEAD');
    git('rm', 'supabase/migrations/20000101000001_change.sql');
    assert.match(run(base).stderr, /Reporting changes require/);
    git('checkout', 'HEAD', '--', 'supabase/migrations/20000101000001_change.sql');
    put('supabase/functions/erp-accounts-helper.txt', 'unrelated operational change');
    assert.equal(run(base).status, 0, run(base).stderr);
    put('supabase/config.toml', '[functions.reporting]\nverify_jwt = true\n');
    put(
      'supabase/functions/deployments.json',
      JSON.stringify({ reporting: { ...manifest.reporting, verifyJwt: true } }),
    );
    assert.notEqual(run(base).status, 0);
    put('supabase/config.toml', '[functions.reporting]\nverify_jwt = false\n');
    put('supabase/functions/deployments.json', JSON.stringify({ reporting: manifest.reporting }));
    put(
      'supabase/migrations/20000101000002_drop.sql',
      'drop function public.get_lab_dip_report();',
    );
    put(cataloguePath, doc + '\nUpdated SQL lifecycle documentation.\n');
    assert.notEqual(
      run(base).status,
      0,
      'A historical CREATE cannot disguise an active RPC that was later dropped',
    );
    put(registryPath, '{}');
    assert.notEqual(run(base).status, 0);
    put(cataloguePath, doc.replace('\nActive\n', '\nRetired\n'));
    assert.equal(run(base).status, 0, run(base).stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('creation and updates use pinned deployment with individual JWT policies', () => {
  const args = deploymentArguments('reporting', manifest.reporting);
  assert.ok(args.includes('reporting'));
  assert.ok(args.includes('--use-api'));
  assert.ok(args.includes('--no-verify-jwt'));
  assert.ok(
    !deploymentArguments('synthetic-future', { verifyJwt: true }).includes('--no-verify-jwt'),
  );
  const active = { status: 'active', verifyJwt: true, probe: { method: 'GET', status: 401 } };
  validateDeployments(
    { 'synthetic-future': active },
    ['synthetic-future'],
    '[functions.synthetic-future]\nverify_jwt = true',
  );
  assert.throws(() =>
    validateDeployments(
      { 'synthetic-future': active },
      [],
      '[functions.synthetic-future]\nverify_jwt = true',
    ),
  );
});
