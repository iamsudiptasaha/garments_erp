import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertMainRelease, productionProject } from './migrate-production.mjs';
import { publishedCommit } from './workers-deploy.mjs';

export function functionChanged(slug, deployed, commit, git = spawnSync) {
  if (!/^[a-f0-9]{40}$/.test(deployed || '')) return true;
  return (
    git('git', [
      'diff',
      '--quiet',
      deployed,
      commit,
      '--',
      `supabase/functions/${slug}`,
      'supabase/config.toml',
      'supabase/functions/deployments.json',
      'scripts/ci/deploy-accounts.mjs',
    ]).status !== 0
  );
}
// Retain the established account deployment API for existing callers.
export function accountFunctionChanged(deployed, commit) {
  return functionChanged('erp-accounts', deployed, commit);
}
export function validateDeployments(manifest, directories, config, previous = {}) {
  for (const slug of new Set([...directories, ...Object.keys(previous)])) {
    if (!Object.hasOwn(manifest, slug))
      throw Error(
        `Explicit retirement required for ${slug}; hosted endpoints are never automatically deleted.`,
      );
  }
  for (const [slug, entry] of Object.entries(manifest)) {
    if (!/^[a-z][a-z0-9-]*$/.test(slug)) throw Error('Invalid managed function slug.');
    if (entry.status === 'unmanaged') {
      if (!entry.reason || typeof entry.verifyJwt !== 'boolean' || !directories.includes(slug))
        throw Error(`Document unmanaged lifecycle for ${slug}.`);
      continue;
    }
    if (entry.status === 'retired') {
      if (!entry.reason || !entry.retirement)
        throw Error(`Document the reviewed retirement action for ${slug}.`);
      continue;
    }
    if (
      entry.status !== 'active' ||
      !directories.includes(slug) ||
      typeof entry.verifyJwt !== 'boolean'
    )
      throw Error(`Missing active function source/configuration: ${slug}`);
    const section = config.split(`[functions.${slug}]`)[1]?.split('[')[0];
    if (!section || !new RegExp(`verify_jwt\\s*=\\s*${entry.verifyJwt}`).test(section))
      throw Error(`JWT configuration differs for ${slug}.`);
    if (!entry.probe || !['GET', 'POST'].includes(entry.probe.method) || entry.probe.status !== 401)
      throw Error(`Missing unauthorized probe for ${slug}.`);
  }
}
export async function verifyFunction(slug, entry, origin, request = fetch) {
  const url = new URL(`/functions/v1/${slug}`, origin);
  if (entry.probe.query) url.search = entry.probe.query;
  const response = await request(url, {
    method: entry.probe.method,
    ...(entry.probe.body
      ? { body: entry.probe.body, headers: { 'content-type': 'application/json' } }
      : {}),
    signal: AbortSignal.timeout(15000),
  });
  if (response.status !== entry.probe.status)
    throw Error(`${slug} did not reject an anonymous request.`);
}
export function deploymentArguments(slug, entry) {
  return [
    '--yes',
    'supabase@2.122.0',
    'functions',
    'deploy',
    slug,
    '--project-ref',
    productionProject,
    '--use-api',
    ...(entry.verifyJwt ? [] : ['--no-verify-jwt']),
  ];
}
export async function deploy({
  env = process.env,
  run = execFileSync,
  request = fetch,
  published = publishedCommit,
} = {}) {
  assertMainRelease(env);
  const { GITHUB_SHA, VITE_SUPABASE_URL, SUPABASE_ACCESS_TOKEN } = env;
  const origin = `https://${productionProject}.supabase.co`;
  if (new URL(VITE_SUPABASE_URL).origin !== origin)
    throw Error('The portal must use the production Supabase project.');
  if (!/^[a-f0-9]{40}$/.test(GITHUB_SHA || '')) throw Error('Invalid release commit.');
  const manifest = JSON.parse(readFileSync('supabase/functions/deployments.json', 'utf8'));
  const directories = readdirSync('supabase/functions', { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        !entry.name.startsWith('_') &&
        existsSync(`supabase/functions/${entry.name}/index.ts`),
    )
    .map((entry) => entry.name);
  const deployed = await published();
  let previous = {};
  if (/^[a-f0-9]{40}$/.test(deployed || '')) {
    const old = spawnSync('git', ['show', `${deployed}:supabase/functions/deployments.json`], {
      encoding: 'utf8',
    });
    if (old.status === 0) previous = JSON.parse(old.stdout);
    else if (spawnSync('git', ['cat-file', '-e', `${deployed}^{commit}`]).status !== 0)
      throw Error('Published release history is unavailable; cannot verify retirements.');
  }
  validateDeployments(
    manifest,
    directories,
    readFileSync('supabase/config.toml', 'utf8'),
    previous,
  );
  for (const [slug, entry] of Object.entries(manifest)) {
    if (entry.status === 'unmanaged') continue;
    if (entry.status === 'retired') {
      console.log(`${slug}: retired; ${entry.retirement}. No automatic deletion.`);
      continue;
    }
    if (functionChanged(slug, deployed, GITHUB_SHA)) {
      if (!SUPABASE_ACCESS_TOKEN)
        throw Error('Configure SUPABASE_ACCESS_TOKEN for function deployment.');
      run('npx', deploymentArguments(slug, entry), { stdio: 'inherit' });
    }
    await verifyFunction(slug, entry, origin, request);
    // Verify hosted deployment metadata as well as the external authentication boundary.
    if (!SUPABASE_ACCESS_TOKEN)
      throw Error('Configure SUPABASE_ACCESS_TOKEN for deployment verification.');
    const metadata = await request(
      `https://api.supabase.com/v1/projects/${productionProject}/functions/${slug}`,
      {
        headers: { Authorization: `Bearer ${SUPABASE_ACCESS_TOKEN}` },
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!metadata.ok) throw Error(`Cannot verify deployed ${slug} metadata.`);
    const hosted = await metadata.json();
    if (hosted.status !== 'ACTIVE' || hosted.verify_jwt !== entry.verifyJwt)
      throw Error(`Deployed ${slug} configuration mismatch.`);
    console.log(`Verified ${slug}: active, configured JWT policy, unauthorized request rejected.`);
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await deploy();
