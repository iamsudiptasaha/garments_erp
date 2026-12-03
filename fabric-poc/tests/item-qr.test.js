import test from 'node:test';
import assert from 'node:assert/strict';
import { itemQRPath, itemQRURL } from '../src/production-task-board/item-qr-url.js';
import { productionFixture } from './fixtures/production-live.js';
import { productionCommands, productionTasks } from '../src/production-task-board/live.js';
import { accountReturnPath } from '../src/access/workspace-routes.js';
test('permanent URL preserves bigint Item identity and deployment origin', () => {
  const id = '9007199254740993';
  const path = '/fabric.html?live=1&qrItem=' + id;
  assert.equal(itemQRPath(id), path);
  assert.equal(itemQRURL(id, 'https://erp.example'), 'https://erp.example' + path);
  assert.throws(() => itemQRPath('../wrong'));
  assert.throws(() => itemQRPath('01'));
  assert.throws(() => itemQRPath('0'));
});
test('login return accepts Item entry with screen and rejects foreign origins', () => {
  globalThis.location = { origin: 'https://erp.example' };
  try {
    const path = itemQRPath('123') + '#productionUpdateTaskStatus';
    assert.equal(accountReturnPath(path), path);
    assert.equal(accountReturnPath('//other.example/fabric.html?qrItem=123'), null);
    assert.equal(accountReturnPath('/fabric.html?qrItem=invalid'), null);
    for (const unsafe of [
      '//erp.example.evil.invalid/fabric.html?qrItem=123',
      '/\\evil.invalid/fabric.html?qrItem=123',
      'javascript:alert(1)',
      'https://erp.example/fabric.html?qrItem=123',
      '/access.html?returnTo=//evil.invalid',
    ])
      assert.equal(accountReturnPath(unsafe), null);
  } finally {
    delete globalThis.location;
  }
});
test('Item-scoped commands use the scoped server snapshot', async () => {
  const calls = [];
  const client = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: { _live: true, item: [{ id: '123' }] } };
    },
  };
  await productionCommands(client, { itemId: '123' }).load();
  assert.deepEqual(calls, [{ name: 'erp_item_qr_workspace', args: { p_item: '123' } }]);
  await productionCommands(client).load();
  assert.equal(calls[1].name, 'erp_production_workspace');
});

test('a stale handover cannot fall through to ordinary task editing', async () => {
  const snapshot = productionFixture();
  const before = productionTasks(snapshot)[0];
  const calls = [];
  const commands = productionCommands({
    rpc: async (name) => {
      calls.push(name);
      return { data: {} };
    },
  });
  await assert.rejects(
    commands.saveTask(snapshot, before, { ...before, handovers: [{ visit: 'stale-visit' }] }),
    /Current visit changed/,
  );
  assert.deepEqual(calls, []);
});
