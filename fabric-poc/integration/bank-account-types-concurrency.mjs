import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import '../../scripts/ci/assert-test-db.mjs';

const clients = await Promise.all(
  [0, 1, 2].map(async () => {
    const client = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
    await client.connect();
    return client;
  }),
);
const [setup, first, second] = clients;
const name = 'CI bank type race ' + randomUUID();
async function authenticated(client) {
  await client.query(`begin; set local statement_timeout='10s'; set local role authenticated;
    select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
    select set_config('request.jwt.claims','{"aal":"aal2","amr":[{"method":"password"}],"session_id":"10000000-0000-4000-8000-000000000001"}',true);`);
}
const write = async (client, id, name, expected, remove = false) =>
  (
    await client.query('select public.erp_save_bank_account_type($1,$2,$3,$4) as saved', [
      id,
      name,
      expected,
      remove,
    ])
  ).rows[0].saved;
try {
  await authenticated(first);
  await authenticated(second);
  const created = await write(first, null, name, null);
  const duplicate = write(second, null, ' ' + name.toUpperCase() + ' ', null).then(
    () => null,
    (error) => error,
  );
  await first.query('commit');
  assert.equal((await duplicate)?.code, '23505', 'Concurrent normalized duplicate must fail');
  await second.query('rollback');
  await authenticated(first);
  await authenticated(second);
  const edited = await write(first, created.id, name + ' renamed', created.updated_at);
  const stale = write(second, created.id, name + ' stale', created.updated_at).then(
    () => null,
    (error) => error,
  );
  await first.query('commit');
  assert.equal((await stale)?.code, '40001', 'Competing stale edit must fail');
  await second.query('rollback');
  // A new child waiting behind an account-type delete must not become orphaned.
  const owner = (
    await setup.query('insert into garments_erp.contacts(company_name) values($1) returning id', [
      name,
    ])
  ).rows[0];
  await authenticated(first);
  await second.query("begin; set local statement_timeout='10s'");
  await write(first, edited.id, null, edited.updated_at, true);
  const child = second
    .query(
      'insert into garments_erp.contact_bank_account(contact_id,bank_account_type_id) values($1,$2)',
      [owner.id, edited.id],
    )
    .then(
      () => null,
      (error) => error,
    );
  await first.query('commit');
  assert.equal(
    (await child)?.code,
    '23503',
    'A child cannot reference a concurrently removed type',
  );
  await second.query('rollback');
  // Reverse order: a new committed bank reference blocks a waiting delete.
  await authenticated(first);
  const linked = await write(first, null, name + ' linked', null);
  await first.query('commit');
  await second.query('begin');
  await second.query(
    'insert into garments_erp.contact_bank_account(contact_id,bank_account_type_id) values($1,$2)',
    [owner.id, linked.id],
  );
  await authenticated(first);
  const removal = write(first, linked.id, null, linked.updated_at, true).then(
    () => null,
    (error) => error,
  );
  await second.query('commit');
  assert.equal((await removal)?.code, '23503', 'Concurrent bank reference must prevent deletion');
  await first.query('rollback');
  console.log('PASS Bank Account Types concurrent duplicates, stale edits and both FK race orders');
} finally {
  await Promise.all(
    clients.map(async (client) => {
      await client.query('rollback');
      await client.end();
    }),
  );
}
