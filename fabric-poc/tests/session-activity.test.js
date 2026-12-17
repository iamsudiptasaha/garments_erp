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

import { isSessionObservation } from '../integration/session-observation.mjs';
test('stateless document checks permit only exact shared Auth observation, never document data', () => {
  const request = {
    url: 'https://erp-local.invalid/rest/v1/rpc/erp_observe_session',
    method: 'POST',
    body: { p_type: 'computer', p_os: 'Linux', p_browser: 'Chrome' },
  };
  assert.equal(isSessionObservation(request, 'https://erp-local.invalid'), true);
  for (const body of [
    { ...request.body, filename: 'input.zip' },
    { ...request.body, bytes: 'document bytes' },
    { ...request.body, p_browser: 'arbitrary document content' },
    {},
  ])
    assert.throws(
      () => isSessionObservation({ ...request, body }, 'https://erp-local.invalid'),
      /document data is forbidden/,
    );
  assert.throws(
    () =>
      isSessionObservation(
        { ...request, url: request.url + '?filename=input.zip' },
        'https://erp-local.invalid',
      ),
    /document data is forbidden/,
  );
  assert.equal(
    isSessionObservation(
      { ...request, url: 'https://elsewhere.invalid/rest/v1/rpc/erp_observe_session' },
      'https://erp-local.invalid',
    ),
    false,
  );
  assert.equal(
    isSessionObservation(
      { ...request, url: 'https://erp-local.invalid/rest/v1/rpc/erp_save_document' },
      'https://erp-local.invalid',
    ),
    false,
  );
});
