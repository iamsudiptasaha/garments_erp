import { expect } from '@playwright/test';
// Explicit shared fixture for the new auxiliary RPC. Business command assertions
// remain unchanged; real authorization/throttling is covered by isolated Auth tests.
export async function sessionObservation(route) {
  if (new URL(route.request().url()).pathname !== '/rest/v1/rpc/erp_observe_session') return false;
  expect(route.request().method()).toBe('POST');
  const body = route.request().postDataJSON();
  expect(Object.keys(body).sort()).toEqual(['p_browser', 'p_os', 'p_type']);
  expect(['browser', 'computer', 'mobile', 'tablet']).toContain(body.p_type);
  for (const value of [body.p_os, body.p_browser]) {
    expect(typeof value).toBe('string');
    expect(value.length).toBeLessThanOrEqual(60);
  }
  await route.fulfill({ status: 204, body: '' });
  return true;
}
