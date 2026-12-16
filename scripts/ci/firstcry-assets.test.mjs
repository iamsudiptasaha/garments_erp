import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyFirstcryAssets } from './firstcry-assets.mjs';

test('release assets must include identical nested runtime files', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'firstcry-build-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'source');
  const output = join(root, 'output');
  for (const directory of [source, output])
    await mkdir(join(directory, 'runtime'), { recursive: true });
  await writeFile(join(source, 'runtime/pyodide.mjs'), 'export const runtime = true;');
  await assert.rejects(verifyFirstcryAssets(source, output), { code: 'ENOENT' });
  await writeFile(join(output, 'runtime/pyodide.mjs'), '<html>fallback</html>');
  await assert.rejects(verifyFirstcryAssets(source, output), /asset differs/);
  await writeFile(join(output, 'runtime/pyodide.mjs'), 'export const runtime = true;');
  await verifyFirstcryAssets(source, output);
});

test('an empty prepared directory cannot pass the release asset check', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'firstcry-empty-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await assert.rejects(verifyFirstcryAssets(root, root), /directory is empty/);
});
