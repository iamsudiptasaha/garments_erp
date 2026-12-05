import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { functionChanged, deploymentArguments, verifyFunction } from './deploy-accounts.mjs';

const entry = JSON.parse(readFileSync('supabase/functions/deployments.json', 'utf8'))['erp-files'];
test('adopting the existing file source triggers deployment when only the lifecycle manifest changes', () => {
  const directory = mkdtempSync(join(tmpdir(), 'files-release-'));
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd: directory, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const compare = (command, args) => spawnSync(command, args, { cwd: directory });
  try {
    mkdirSync(join(directory, 'supabase/functions/erp-files'), { recursive: true });
    writeFileSync(join(directory, 'supabase/functions/erp-files/index.ts'), '// unchanged fixture');
    writeFileSync(
      join(directory, 'supabase/functions/deployments.json'),
      JSON.stringify({
        'erp-files': { status: 'unmanaged', verifyJwt: true, reason: 'Previous lifecycle' },
      }),
    );
    git('init', '-q');
    git('config', 'user.name', 'Synthetic Test');
    git('config', 'user.email', 'synthetic@example.invalid');
    git('add', '.');
    git('commit', '-qm', 'Unmanaged existing source');
    const before = git('rev-parse', 'HEAD');
    assert.equal(functionChanged('erp-files', before, before, compare), false);
    writeFileSync(
      join(directory, 'supabase/functions/deployments.json'),
      JSON.stringify({ 'erp-files': entry }),
    );
    git('add', '.');
    git('commit', '-qm', 'Reviewed adoption');
    assert.equal(functionChanged('erp-files', before, git('rev-parse', 'HEAD'), compare), true);
    assert.equal(git('diff', before, 'HEAD', '--', 'supabase/functions/erp-files/index.ts'), '');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
test('managed files retain JWT verification and fail a successful anonymous probe', async () => {
  assert.equal(entry.status, 'active');
  assert.equal(entry.verifyJwt, true);
  const args = deploymentArguments('erp-files', entry);
  assert.ok(args.includes('erp-files'));
  assert.ok(!args.includes('--no-verify-jwt'));
  let observed;
  await verifyFunction('erp-files', entry, 'https://example.invalid', async (url, options) => {
    observed = { url, options };
    return new Response('Unauthorized', { status: 401 });
  });
  assert.equal(observed.url.pathname, '/functions/v1/erp-files');
  assert.equal(observed.options.method, 'POST');
  assert.equal(observed.options.body, '{}');
  await assert.rejects(
    verifyFunction(
      'erp-files',
      entry,
      'https://example.invalid',
      async () => new Response('Unexpected success', { status: 200 }),
    ),
    /anonymous/,
  );
  assert.match(
    readFileSync('scripts/ci/test-attachments-browser.sh', 'utf8'),
    /--frozen --config supabase\/functions\/erp-files\/deno\.json/,
  );
});
