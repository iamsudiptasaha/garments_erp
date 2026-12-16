// Build-time assets only. Document data never passes through this script.
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, copyFile, rm } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lock = JSON.parse(
  await readFile(resolve(root, 'fabric-poc/src/process-documents/engine-lock.json'), 'utf8'),
);
const target = resolve(root, 'fabric-poc/public/firstcry');
const runtime = dirname(createRequire(resolve(root, 'fabric-poc/package.json')).resolve('pyodide'));
const cache = resolve(root, '.ci-runtime/firstcry-assets');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
// This directory contains generated static code only, never user inputs.
await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
await mkdir(cache, { recursive: true });
const enginePath = resolve(root, 'integrations/firstcry/browser-engine.zip');
const engineBytes = await readFile(enginePath);
if (hash(engineBytes) !== lock.sha256)
  throw Error('FirstCry engine archive differs from the reviewed lock');
// Validate the exported modules and their provenance, using only Python stdlib.
execFileSync('python3', [
  '-c',
  `
import hashlib,json,sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    manifest=json.loads(z.read('ENGINE.json'))
    assert manifest['repository']=='iamsudiptasaha/Firstcry_PO_Reader_Prod'
    assert manifest['revision']==sys.argv[2] and manifest['version']==sys.argv[3]
    assert len(manifest['revision'])==40
    assert manifest['browser_dependencies']==json.loads(sys.argv[4])
    assert set(z.namelist())==set(manifest['files'])|{'ENGINE.json'}
    for name,digest in manifest['files'].items():
        assert '/' not in name and name.endswith('.py')
        assert hashlib.sha256(z.read(name)).hexdigest()==digest
`,
  enginePath,
  lock.revision,
  lock.version,
  JSON.stringify(lock.browserDependencies),
]);
await writeFile(resolve(target, 'engine-' + lock.sha256 + '.zip'), engineBytes);
const packageLock = JSON.parse(await readFile(resolve(runtime, 'pyodide-lock.json'), 'utf8'));
if (
  JSON.parse(await readFile(resolve(runtime, 'package.json'), 'utf8')).version !==
  lock.pyodideVersion
)
  throw Error('Pyodide version differs from lock');
const runtimeTarget = resolve(target, 'runtime', lock.pyodideVersion);
await mkdir(runtimeTarget, { recursive: true });
for (const name of [
  'pyodide.mjs',
  'pyodide.asm.mjs',
  'pyodide.asm.wasm',
  'python_stdlib.zip',
  'pyodide-lock.json',
]) {
  await copyFile(resolve(runtime, name), resolve(runtimeTarget, name));
}
const packages = new Set();
function include(name) {
  if (packages.has(name)) return;
  packages.add(name);
  for (const dependency of packageLock.packages[name].depends) include(dependency);
}
const versions = Object.fromEntries(lock.browserDependencies.map((value) => value.split('==')));
for (const name of ['python-calamine', 'pillow', 'charset-normalizer']) {
  if (packageLock.packages[name].version !== versions[name])
    throw Error('Compiled dependency differs from engine manifest: ' + name);
  include(name);
}
for (const wheel of lock.wheels) {
  const [name, version] = wheel.filename.split('-');
  if (versions[name.replaceAll('_', '-')] !== version)
    throw Error('Pure dependency differs from engine manifest: ' + name);
}
const downloads = [
  ...lock.wheels.map((wheel) => ({
    ...wheel,
    destination: resolve(target, 'wheels', wheel.filename),
  })),
  ...[...packages].map((name) => {
    const pkg = packageLock.packages[name];
    return {
      filename: pkg.file_name,
      url: `https://cdn.jsdelivr.net/pyodide/v${lock.pyodideVersion}/full/${pkg.file_name}`,
      sha256: pkg.sha256,
      destination: resolve(runtimeTarget, pkg.file_name),
    };
  }),
];
await Promise.all(
  downloads.map(async ({ filename, url, sha256, destination }) => {
    const cached = resolve(cache, filename);
    let bytes;
    try {
      bytes = await readFile(cached);
    } catch {
      /* first build */
    }
    if (!bytes || hash(bytes) !== sha256) {
      const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!response.ok) throw Error('Unable to download pinned FirstCry asset: ' + filename);
      bytes = new Uint8Array(await response.arrayBuffer());
      if (hash(bytes) !== sha256)
        throw Error('FirstCry dependency integrity check failed: ' + filename);
      await writeFile(cached, bytes);
    }
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, bytes);
  }),
);
console.log('Prepared pinned FirstCry browser engine and dependencies; no documents processed.');
