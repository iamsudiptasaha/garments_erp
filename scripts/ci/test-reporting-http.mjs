import assert from 'node:assert/strict';
const endpoint = 'http://127.0.0.1:55426/?report=lab_dip';
for (const suffix of ['', '&token=invalid']) {
  const response = await fetch(endpoint + suffix);
  assert.equal(response.status, 401);
  assert.equal(await response.text(), 'Unauthorized');
}
const response = await fetch(endpoint + '&token=synthetic-reporting-test');
assert.equal(response.status, 200);
assert.equal(response.headers.get('content-type'), 'text/csv; charset=utf-8');
assert.ok(
  (await response.text()).startsWith(
    '"Colour","Pantone Code","Brand","Edition","Version","Current Status"',
  ),
);
console.log('PASS real local reporting HTTP token boundary, service-role RPC and CSV response');
