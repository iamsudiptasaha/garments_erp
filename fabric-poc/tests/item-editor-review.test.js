import assert from 'node:assert/strict';
import { test } from 'node:test';
import { itemStructureReview } from '../src/production-task-board/item-editor-review.js';

function fixture() {
  return {
    variant: [{ id: 'v', item_id: 'i', variant_name: 'Navy' }],
    item_part: [{ id: 'p', item_id: 'i', part_list_id: 'body' }],
    part_list: [
      { id: 'body', part: 'Body' },
      { id: 'collar', part: 'Collar' },
    ],
    variant_item: [{ id: 'association', variant_id: 'v', item_part_id: 'p' }],
    item_part_fabric: [
      {
        id: 'f',
        variant_item_id: 'association',
        sub_part_name: 'Panels',
        fabric_type_id: 'cotton',
        consumption_per_piece_kg: 0.2,
      },
    ],
    fabric_type: [{ id: 'cotton', name: 'Cotton' }],
  };
}

test('review identifies master edits by stable ID and shows complete prior fabric context', () => {
  const before = fixture(),
    after = structuredClone(before);
  after.variant[0].variant_name = 'Royal Navy';
  after.item_part[0].part_list_id = 'collar';
  after.item_part_fabric[0].consumption_per_piece_kg = 0.3;
  const rows = itemStructureReview(before, after, 'i', 'i');
  assert.deepEqual(rows.slice(0, 2), [
    ['Edited Variant', 'Navy → Royal Navy'],
    ['Edited Item Part', 'Body → Collar'],
  ]);
  assert.equal(rows[2][0], 'Edited fabric requirement');
  assert.match(
    rows[2][1],
    /Navy · Body · Name: Panels.*0.2 kg \/ piece.* → Royal Navy · Collar.*0.3 kg \/ piece/,
  );
  assert.equal(after.variant_item[0].id, 'association');
});

test('review explicitly includes removed Parts and full removed fabric details', () => {
  const before = fixture(),
    after = structuredClone(before);
  after.item_part = [];
  after.variant_item = [];
  after.item_part_fabric = [];
  const rows = itemStructureReview(before, after, 'i', 'i');
  assert.ok(rows.some(([label, value]) => label === 'Removed Item Part' && value === 'Body → —'));
  assert.ok(
    rows.some(
      ([label, value]) =>
        label === 'Removed fabric requirement' &&
        /Navy · Body.*Cotton.*0.2 kg \/ piece.* → —/.test(value),
    ),
  );
});

test('create review labels all additions, uses normalized estimates and ignores other Items', () => {
  const before = fixture(),
    after = structuredClone(before);
  after.variant.push({ id: 'new-v', item_id: 'new', variant_name: 'Ecru' });
  after.item_part.push({ id: 'new-p', item_id: 'new', part_list_id: 'collar' });
  after.variant_item.push({ id: 'new-link', variant_id: 'new-v', item_part_id: 'new-p' });
  after.item_part_fabric.push({
    ...before.item_part_fabric[0],
    id: 'new-f',
    variant_item_id: 'new-link',
    consumption_per_piece_kg: 0.25,
  });
  const rows = itemStructureReview(before, after, undefined, 'new');
  assert.deepEqual(
    rows.map(([label]) => label),
    ['Added Variant', 'Added Item Part', 'Added fabric requirement'],
  );
  assert.match(rows[2][1], /Ecru · Collar.*0.25 kg \/ piece/);
});

test('fabric review exposes selected design and operational changes with old and new labels', () => {
  const before = fixture();
  before.sub_part_list = [
    { id: 'main', part: 'Main' },
    { id: 'lining', part: 'Lining' },
  ];
  before.fabric_type.push({ id: 'rib', name: 'Rib' });
  before.item_part_fabric_status = [{ id: '4', type: 'On hold' }];
  before.color_map = [{ id: 'navy', name: 'Navy' }];
  before.color_map_by_brand = [{ id: 'map', color_map_id: 'navy' }];
  before.lab_dip = [{ id: 'dip', color_map_by_brand_id: 'map', edition: 2 }];
  before.item_part_fabric[0].sub_part_list_id = 'main';
  const after = structuredClone(before);
  Object.assign(after.item_part_fabric[0], {
    sub_part_name: 'Cuff',
    sub_part_list_id: 'lining',
    fabric_type_id: 'rib',
    lab_dip_id: 'dip',
    item_part_fabric_status_id: '4',
  });
  const row = itemStructureReview(before, after, 'i', 'i').at(-1);
  assert.equal(row[0], 'Edited fabric requirement');
  assert.match(
    row[1],
    /Name: Panels · Type: Main · Fabric: Cotton · Lab Dip: None.*Status: Automatic → .*Name: Cuff · Type: Lining · Fabric: Rib · Lab Dip: Navy · Edition 2 \(#dip\).*Status: On hold/,
  );
});
