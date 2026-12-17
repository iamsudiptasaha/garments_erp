import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
test('isolated Auth replay excludes only the new exact session-history trigger and preserves other session security triggers', () => {
  const own =
    'CREATE TRIGGER erp_session_end BEFORE DELETE ON auth.sessions FOR EACH ROW EXECUTE FUNCTION garments_access.capture_session_end();';
  const security =
    'CREATE TRIGGER native_security BEFORE DELETE ON auth.sessions FOR EACH ROW EXECUTE FUNCTION auth.guard_session();';
  const other =
    'CREATE TRIGGER other_security BEFORE DELETE ON auth.sessions FOR EACH ROW EXECUTE FUNCTION garments_access.other_guard();';
  for (const file of [
    'test-session-monitor-local.sh',
    'test-edition-backfill.sh',
    'test-production-migration.sh',
    'test-billing-local.sh',
  ]) {
    const filter = readFileSync(new URL(file, import.meta.url), 'utf8').match(/awk '([^']+)'/)[1];
    const result = spawnSync('awk', [filter], {
      input: [own, security, other].join('\n') + '\n',
      encoding: 'utf8',
    });
    assert.equal(result.status, 0);
    assert.equal(result.stdout, [security, other].join('\n') + '\n');
  }
});
