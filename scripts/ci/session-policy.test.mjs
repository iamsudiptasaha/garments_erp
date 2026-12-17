import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertSessionPolicy } from './configure-account-auth.mjs';
test('session release gate rejects unknown and additional native expiry policies without changing Auth config', () => {
  const defaults = {
    sessions_timebox: 0,
    sessions_inactivity_timeout: null,
    sessions_single_per_user: false,
  };
  assert.doesNotThrow(() => assertSessionPolicy(defaults));
  for (const config of [
    {},
    { ...defaults, sessions_timebox: 3600 },
    { ...defaults, sessions_inactivity_timeout: 300 },
    { ...defaults, sessions_single_per_user: true },
  ])
    assert.throws(() => assertSessionPolicy(config), /Session Monitor/);
});
