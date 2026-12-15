import test from 'node:test';
import assert from 'node:assert/strict';
import { pages } from '../src/fabric/catalog.js';
import { initialFabric, documentFor, saveDocument, fabricRows } from '../src/fabric/domain.js';
import { productionChanges } from '../src/production-task-board/live.js';
import {
  productionContract,
  liveProductionPage,
} from '../src/production-task-board/live-contract.js';
import { resources, actions } from '../src/admin/model.js';

test('Transporters reuse the Job Workers editor contract with only existing FK inputs', () => {
  const spec = pages.billingTransporters;
  assert.equal(spec.section, 'billing');
  assert.equal(spec.entity, 'transporter');
  assert.equal(spec.master, pages.productionWorkers.master);
  assert.deepEqual(
    spec.header.map(({ key, source, type, required }) => ({ key, source, type, required })),
    pages.productionWorkers.header.map(({ key, source, type, required }) => ({
      key,
      source,
      type,
      required,
    })),
  );
  assert.deepEqual(
    spec.header.map(({ label }) => label),
    ['Company', 'Contact Purpose'],
  );
  assert.deepEqual(productionContract.billingTransporters, {
    transporter: ['contacts_id', 'contact_purpose_id'],
  });
  assert.ok(liveProductionPage('billingTransporters'));
  const resource = resources.find(({ id }) => id === 'billingTransporters');
  assert.equal(resource.group, 'Billing');
  assert.deepEqual(resource.actions, actions);
});

test('Transporter create/edit preserve IDs and project current contact and purpose labels', () => {
  const before = initialFabric();
  const draft = documentFor(before, 'billingTransporters');
  draft.header.contacts_id = before.contacts[0].id;
  draft.header.contact_purpose_id = before.contact_purpose[0].id;
  assert.throws(
    () =>
      saveDocument(before, 'billingTransporters', {
        header: { contacts_id: before.contacts[0].id },
      }),
    /Contact Purpose/,
  );
  const created = saveDocument(before, 'billingTransporters', draft);
  const record = created.transporter.at(-1);
  assert.equal(record.contacts_id, before.contacts[0].id);
  assert.equal(record.contact_purpose_id, before.contact_purpose[0].id);
  assert.equal(record.name, undefined);
  const editing = documentFor(created, 'billingTransporters', record.id);
  assert.equal(editing.header.contacts_id, record.contacts_id);
  editing.header.contacts_id = before.contacts[1].id;
  const edited = saveDocument(created, 'billingTransporters', editing);
  assert.equal(edited.transporter.at(-1).id, record.id);
  assert.equal(edited.transporter.at(-1).contacts_id, before.contacts[1].id);
  assert.deepEqual(
    productionChanges(created, edited, 'billingTransporters').map(({ table, values }) => ({
      table,
      values,
    })),
    [
      {
        table: 'transporter',
        values: {
          contacts_id: before.contacts[1].id,
          contact_purpose_id: before.contact_purpose[0].id,
        },
      },
    ],
  );
  edited.contacts[1].company_name = 'Renamed carrier';
  edited.contact_purpose[0].type = 'Renamed purpose';
  const row = fabricRows(edited, 'billingTransporters').find(
    ({ documentId }) => documentId === record.id,
  );
  assert.equal(row.name, 'Renamed carrier');
  assert.equal(row.purpose, 'Renamed purpose');
});
