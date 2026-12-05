// Small transport-independent preparation. No production export or scheduler.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, rename, rm, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

const magic = Buffer.from('ERPBACKUP1');
const prefixLength = magic.length + 12;
function validateKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32)
    throw Error('A separately escrowed 32-byte backup key is required');
}
export async function encryptBackup(input, output, key) {
  validateKey(key);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(magic);
  const temporary = output + '.' + randomBytes(8).toString('hex') + '.partial';
  try {
    const handle = await open(temporary, 'wx', 0o600);
    await handle.write(Buffer.concat([magic, iv]));
    await handle.close();
    await pipeline(createReadStream(input), cipher, createWriteStream(temporary, { flags: 'a' }));
    const handle2 = await open(temporary, 'a');
    await handle2.write(cipher.getAuthTag());
    await handle2.close();
    await rename(temporary, output);
  } finally {
    await rm(temporary, { force: true });
  }
}
export async function decryptBackup(input, output, key) {
  validateKey(key);
  const size = (await stat(input)).size;
  if (size < prefixLength + 16) throw Error('Invalid backup envelope');
  const handle = await open(input, 'r');
  const header = Buffer.alloc(prefixLength),
    tag = Buffer.alloc(16);
  try {
    await handle.read(header, 0, header.length, 0);
    await handle.read(tag, 0, tag.length, size - tag.length);
  } finally {
    await handle.close();
  }
  if (!header.subarray(0, magic.length).equals(magic)) throw Error('Invalid backup version');
  const decipher = createDecipheriv('aes-256-gcm', key, header.subarray(magic.length));
  decipher.setAAD(magic);
  decipher.setAuthTag(tag);
  const temporary = output + '.' + randomBytes(8).toString('hex') + '.partial';
  try {
    // Publish plaintext only after authentication succeeds. Wrong keys/truncation
    // or tampering remove the private temporary file, never an existing restore.
    await pipeline(
      createReadStream(input, { start: prefixLength, end: size - 17 }),
      decipher,
      createWriteStream(temporary, { flags: 'wx', mode: 0o600 }),
    );
    await rename(temporary, output);
  } finally {
    await rm(temporary, { force: true });
  }
}
