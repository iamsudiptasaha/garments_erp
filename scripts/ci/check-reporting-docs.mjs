import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateDeployments } from './deploy-accounts.mjs';
export const registryPath = 'supabase/functions/reporting/reports.json';
export const cataloguePath = 'supabase-edge-function.md';
const fields = [
  'Status',
  'Description',
  'Endpoint',
  'Parameters',
  'Authentication',
  'Sample request',
  'Output columns',
  'Sample output',
  'Google Sheets IMPORTDATA',
  'Google Sheets Named Function',
  'PostgreSQL function',
  'Errors',
];
export function validateCatalogue(registry, markdown) {
  const entries = new Map();
  for (const section of markdown.split(/^## /m).slice(1)) {
    const id = section.split(/\s/)[0];
    if (entries.has(id)) throw Error(`Duplicate report entry: ${id}`);
    const parts = new Map(
      section
        .split(/^### /m)
        .slice(1)
        .map((part) => {
          const end = part.indexOf('\n');
          return [
            part.slice(0, end).trim(),
            part.slice(end).trim().replace(/ +\|/g, ' |').replace(/\| +/g, '| '),
          ];
        }),
    );
    for (const field of fields) if (!parts.get(field)) throw Error(`${id}: missing ${field}`);
    const status = parts.get('Status');
    if (!['Active', 'Deprecated', 'Retired'].includes(status)) throw Error(`${id}: invalid status`);
    if (!Object.hasOwn(registry, id) && status !== 'Retired')
      throw Error(`${id}: removed report cannot remain active`);
    entries.set(id, parts);
  }
  for (const [id, report] of Object.entries(registry)) {
    const entry = entries.get(id);
    if (!markdown.includes(`## ${id} — ${report.name}\n`))
      throw Error(`${id}: missing report name`);
    if (!entry || !['Active', 'Deprecated'].includes(entry.get('Status')))
      throw Error(`${id}: missing active documentation`);
    if (
      !report.name ||
      !/^[a-z][a-z0-9_]*$/.test(report.rpc) ||
      !report.parameters ||
      !report.columns?.length
    )
      throw Error(`${id}: invalid registry`);
    const tableRows = (text) =>
      text
        .split('\n')
        .filter((line) => line.startsWith('|'))
        .map((line) =>
          line
            .split('|')
            .slice(1, -1)
            .map((cell) => cell.trim()),
        );
    for (const key of ['report', 'token']) {
      const row = tableRows(entry.get('Parameters')).find((cells) => cells[0] === key);
      if (
        !row ||
        row.length !== 5 ||
        row[1] !== 'string' ||
        row[2] !== 'yes' ||
        !row[3] ||
        !row[4] ||
        (key === 'report' && row[3] !== id)
      )
        throw Error(`${id}: missing common parameter contract`);
    }
    for (const [key, input] of Object.entries(report.parameters)) {
      if (
        !['string', 'integer'].includes(input.type) ||
        !input.description ||
        typeof input.required !== 'boolean'
      )
        throw Error(`${id}: invalid typed parameter ${key}`);
      const row = entry
        .get('Parameters')
        .split('\n')
        .find((line) => line.startsWith(`| ${key} |`));
      if (
        !row ||
        !row.includes(`| ${input.type} |`) ||
        !row.includes(`| ${input.required ? 'yes' : 'no'} |`) ||
        input.acceptedValues?.some((v) => !row.includes(String(v)))
      )
        throw Error(`${id}: undocumented parameter ${key}`);
    }
    if (
      !entry.get('Endpoint').includes('GET ') ||
      !entry.get('Endpoint').includes('/functions/v1/reporting') ||
      !entry.get('PostgreSQL function').includes(`public.${report.rpc}(`)
    )
      throw Error(`${id}: endpoint or RPC mismatch`);
    for (const column of report.columns) {
      if (
        !column.key ||
        !column.header ||
        !column.type ||
        !tableRows(entry.get('Output columns')).some(
          (row) => row[0] === column.header && row[1].split(',')[0] === column.type && row[2],
        )
      )
        throw Error(`${id}: undocumented output column`);
    }
    if (
      !entry
        .get('Sample output')
        .includes(report.columns.map((column) => `"${column.header}"`).join(','))
    )
      throw Error(`${id}: sample output header mismatch`);
    for (const status of [401, 404, 405, 500])
      if (
        !tableRows(entry.get('Errors')).some((row) => row[0] === String(status) && row[1] && row[2])
      )
        throw Error(`${id}: missing error contract`);
    for (const field of ['Sample request', 'Google Sheets IMPORTDATA'])
      if (!entry.get(field).includes(`report=${id}&token=`))
        throw Error(`${id}: missing request/formula`);
    if (
      !entry.get('Google Sheets IMPORTDATA').includes('=IMPORTDATA(') ||
      !entry.get('Authentication').includes('REPORTING_ACCESS_TOKEN')
    )
      throw Error(`${id}: missing authentication/formula`);
  }
  return entries;
}
export function requireDocumentation({
  changed,
  before = {},
  after = {},
  sqlChanges = {},
  documentationChanged,
  configurationChanged = false,
}) {
  const rpcs = new Set([...Object.values(before), ...Object.values(after)].map((r) => r.rpc));
  const reporting =
    configurationChanged ||
    changed.some(
      (path) =>
        path.startsWith('supabase/functions/reporting/') ||
        path === registryPath ||
        (path.endsWith('.sql') &&
          [...rpcs].some((rpc) =>
            new RegExp(`\\b${rpc}\\s*\\(`, 'i').test(sqlChanges[path] || ''),
          )),
    );
  if (reporting && !documentationChanged)
    throw Error('Reporting changes require supabase-edge-function.md in the same changeset.');
}
function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}
export function check(base = process.env.REPORTING_DIFF_BASE) {
  const registry = JSON.parse(readFileSync(registryPath, 'utf8'));
  validateCatalogue(registry, readFileSync(cataloguePath, 'utf8'));
  if (!base || /^0+$/.test(base)) base = git(['merge-base', 'HEAD', 'origin/dev']).trim();
  if (!/^[a-f0-9]{40}$/.test(base)) throw Error('Invalid documentation comparison base.');
  const changed = git(['diff', '--name-only', base, '--']).trim().split('\n').filter(Boolean);
  // Include new files during local pre-commit validation.
  changed.push(
    ...git(['ls-files', '--others', '--exclude-standard']).trim().split('\n').filter(Boolean),
  );
  const old = spawnSync('git', ['show', `${base}:${registryPath}`], { encoding: 'utf8' });
  const before = old.status === 0 ? JSON.parse(old.stdout) : {};
  const sqlChanges = {};
  for (const path of changed.filter((p) => p.endsWith('.sql')))
    sqlChanges[path] =
      git(['diff', base, '--', path]) +
      (existsSync(path) && spawnSync('git', ['ls-files', '--error-unmatch', path]).status !== 0
        ? readFileSync(path, 'utf8')
        : '');
  const oldText = (path) => {
    const result = spawnSync('git', ['show', `${base}:${path}`], { encoding: 'utf8' });
    return result.status === 0 ? result.stdout : '';
  };
  const config = readFileSync('supabase/config.toml', 'utf8');
  const reportingConfig = (text) =>
    text.split('[functions.reporting]')[1]?.split('[')[0]?.trim() || '';
  const manifestPath = 'supabase/functions/deployments.json';
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const oldManifest = JSON.parse(oldText(manifestPath) || '{}');
  const configurationChanged =
    reportingConfig(config) !== reportingConfig(oldText('supabase/config.toml')) ||
    JSON.stringify(manifest.reporting) !== JSON.stringify(oldManifest.reporting);
  const directories = readdirSync('supabase/functions', { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_'))
    .map((entry) => entry.name);
  validateDeployments(manifest, directories, config, oldManifest);
  requireDocumentation({
    changed,
    configurationChanged,
    before,
    after: registry,
    sqlChanges,
    documentationChanged: changed.includes(cataloguePath),
  });
  // Ensure every active registered RPC has a repository-controlled definition.
  const migrations = readdirSync('supabase/migrations')
    .filter((p) => p.endsWith('.sql'))
    .sort()
    .map((p) => readFileSync(`supabase/migrations/${p}`, 'utf8'))
    .join('\n');
  for (const report of Object.values(registry)) {
    const definitions = [
      ...migrations.matchAll(
        new RegExp(
          `create\\s+(?:or\\s+replace\\s+)?function\\s+public\\.${report.rpc}\\s*\\(`,
          'gi',
        ),
      ),
    ];
    const removals = [
      ...migrations.matchAll(
        new RegExp(`drop\\s+function\\s+(?:if\\s+exists\\s+)?public\\.${report.rpc}\\s*\\(`, 'gi'),
      ),
    ];
    const definition = definitions.at(-1)?.index ?? -1;
    if (definition < 0 || (removals.at(-1)?.index ?? -1) > definition)
      throw Error(`Missing active reporting SQL definition: ${report.rpc}`);
  }
  console.log('Reporting catalogue, registry, SQL contracts and changeset maintenance passed.');
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) check();
