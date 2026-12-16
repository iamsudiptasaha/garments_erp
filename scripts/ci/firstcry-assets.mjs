import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

// Fail the release if Vite omits or changes any prepared runtime/package asset.
export async function verifyFirstcryAssets(source, output) {
  const entries = await readdir(source, { withFileTypes: true });
  if (!entries.length) throw Error('FirstCry asset directory is empty: ' + source);
  for (const entry of entries) {
    const original = join(source, entry.name);
    const built = join(output, entry.name);
    if (entry.isDirectory()) {
      await verifyFirstcryAssets(original, built);
    } else {
      const [expected, actual] = await Promise.all([readFile(original), readFile(built)]);
      if (!expected.equals(actual)) throw Error('FirstCry build asset differs: ' + built);
    }
  }
}
