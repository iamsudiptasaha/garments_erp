import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceMetadata } from '../src/access/session-activity.js';
test('device labels remain generic and unsupported agents remain unknown', () => {
  assert.deepEqual(deviceMetadata('unknown-agent'), {
    p_type: 'browser',
    p_os: 'Unknown',
    p_browser: 'Unknown browser',
  });
  assert.deepEqual(deviceMetadata('Mozilla/5.0 (Linux; Android 12; Mobile) Chrome/120.0'), {
    p_type: 'mobile',
    p_os: 'Android',
    p_browser: 'Chrome',
  });
  assert.equal(deviceMetadata('Mozilla/5.0 (iPad) Safari/600').p_type, 'tablet');
  assert.equal(
    deviceMetadata('Mozilla/5.0 (Windows NT 10.0) Chrome/120 Edg/120').p_browser,
    'Edge',
  );
});
