// Called only inside the existing guarded real local Auth/Storage fixture.
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { encryptBackup, decryptBackup } from '../../scripts/ci/backup-envelope.mjs';

export async function rehearseAttachmentRecovery({
  admin,
  settings,
  db,
  bucket,
  path,
  attachment,
  bytes,
}) {
  assert.equal(settings.API_URL, 'http://127.0.0.1:55421');
  assert.match(path, /^[a-zA-Z0-9/_\-.]+$/);
  const started = performance.now(),
    key = randomBytes(32);
  const root = await mkdtemp(join(tmpdir(), 'erp-attachment-recovery-'));
  const digest = (value) => createHash('sha256').update(value).digest('hex');
  const ok = (value) => {
    if (value.error) throw value.error;
    return value.data;
  };
  const before = (
    await db.query(
      'select storage_path,filename,mime_type from garments_erp.attachments where id=$1',
      [attachment],
    )
  ).rows[0];
  assert.equal(before.storage_path, path);
  try {
    await writeFile(join(root, 'object'), bytes, { mode: 0o600 });
    await encryptBackup(join(root, 'object'), join(root, 'encrypted'), key);
    // Lose only this suite's freshly created synthetic object. Business rows stay
    // intact so restored bytes must reconcile with the original attachment link.
    ok(await admin.storage.from(bucket).remove([path]));
    assert.ok((await admin.storage.from(bucket).download(path)).error);
    await decryptBackup(join(root, 'encrypted'), join(root, 'restored'), key);
    const restored = await readFile(join(root, 'restored'));
    assert.equal(digest(restored), digest(bytes));
    ok(
      await admin.storage
        .from(bucket)
        .upload(path, restored, { contentType: before.mime_type, upsert: false }),
    );
    const downloaded = ok(await admin.storage.from(bucket).download(path));
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), bytes);
    assert.deepEqual(
      (
        await db.query(
          'select storage_path,filename,mime_type from garments_erp.attachments where id=$1',
          [attachment],
        )
      ).rows[0],
      before,
    );
    const elapsedMs = performance.now() - started;
    assert.ok(elapsedMs <= 14400000, 'isolated attachment recovery exceeded four hours');
    console.log(
      'PASS isolated encrypted attachment recovery: exact bytes and unchanged database reference; ' +
        Math.round(elapsedMs) +
        ' ms (not production RTO/RPO proof)',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
