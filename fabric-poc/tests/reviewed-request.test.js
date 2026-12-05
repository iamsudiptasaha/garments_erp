import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewedRequest } from '../src/access/reviewed-request.js';
test('pending Billing identities stay with the authenticated account on a shared client', async () => {
  let actor = 'first-account';
  const requests = [];
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: actor } } } }) },
    rpc: async (_name, args) => {
      requests.push(args.p_request_id);
      return { error: { message: 'Response lost' } };
    },
  };
  await reviewedRequest(client, 'erp_portal_save_invoice', {});
  actor = 'second-account';
  await reviewedRequest(client, 'erp_portal_save_invoice', {});
  actor = 'first-account';
  await reviewedRequest(client, 'erp_portal_save_invoice', {});
  assert.notEqual(requests[0], requests[1]);
  assert.equal(requests[0], requests[2]);
});
test('lost billing responses reuse the exact identity; confirmed responses permit a new transaction', async () => {
  const calls = [];
  let lost = true;
  const client = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      return lost ? { error: { message: 'Network response lost' } } : { data: 'invoice-1' };
    },
  };
  const args = { p_billing_id: null, p_commands: [{ action: 'create' }] };
  const failed = await reviewedRequest(client, 'erp_portal_save_invoice', args);
  assert.match(failed.error.message, /Outcome uncertain/);
  lost = false;
  assert.equal((await reviewedRequest(client, 'erp_portal_save_invoice', args)).data, 'invoice-1');
  assert.equal(calls[0].args.p_request_id, calls[1].args.p_request_id);
  await reviewedRequest(client, 'erp_portal_save_invoice', args);
  assert.notEqual(calls[1].args.p_request_id, calls[2].args.p_request_id);
  assert.deepEqual(calls[0].args.p_commands, args.p_commands);
});
