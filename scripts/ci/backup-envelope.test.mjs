import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encryptBackup, decryptBackup } from './backup-envelope.mjs';

test('backup envelope restores exact bytes and refuses wrong keys, tampering and missing keys', async () => {
  const root = await mkdtemp(join(tmpdir(), 'erp-backup-'));
  const input = join(root, 'synthetic'),
    encrypted = join(root, 'backup'),
    restored = join(root, 'restored');
  const key = randomBytes(32),
    bytes = randomBytes(1024 * 1024 + 17);
  try {
    await writeFile(input, bytes, { mode: 0o600 });
    await encryptBackup(input, encrypted, key);
    await decryptBackup(encrypted, restored, key);
    assert.deepEqual(await readFile(restored), bytes);
    await assert.rejects(decryptBackup(encrypted, join(root, 'wrong-key'), randomBytes(32)));
    const changed = await readFile(encrypted);
    changed[40] ^= 1;
    await writeFile(encrypted, changed);
    await assert.rejects(decryptBackup(encrypted, restored, key));
    assert.deepEqual(
      await readFile(restored),
      bytes,
      'failed authentication cannot replace an existing restore',
    );
    assert.ok(
      !(await readdir(root)).some((name) => name.endsWith('.partial') || name === 'wrong-key'),
    );
    await assert.rejects(encryptBackup(input, encrypted, undefined), /backup key/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
