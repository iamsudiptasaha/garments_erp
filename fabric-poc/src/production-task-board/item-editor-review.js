// Compare stable identities in the normalized payload, never the visible context.
export function itemStructureReview(before, after, beforeItemId, itemId) {
  const rows = [];
  const owned = (data, table, owner) => data[table].filter((r) => r.item_id === owner);
  function review(label, oldRows, nextRows, describe) {
    const oldById = new Map(oldRows.map((r) => [r.id, r]));
    const nextById = new Map(nextRows.map((r) => [r.id, r]));
    for (const row of nextRows) {
      const old = oldById.get(row.id);
      const previous = old && describe(before, old);
      const proposed = describe(after, row);
      rows.push([
        !old ? `Added ${label}` : previous !== proposed ? `Edited ${label}` : label,
        !old ? `— → ${proposed}` : previous !== proposed ? `${previous} → ${proposed}` : proposed,
      ]);
    }
    for (const row of oldRows)
      if (!nextById.has(row.id)) rows.push([`Removed ${label}`, `${describe(before, row)} → —`]);
  }
  const partName = (data, id) =>
    data.part_list.find((p) => p.id === id)?.part || id || 'Unspecified';
  review(
    'Variant',
    owned(before, 'variant', beforeItemId),
    owned(after, 'variant', itemId),
    (_, row) => row.variant_name,
  );
  review(
    'Item Part',
    owned(before, 'item_part', beforeItemId),
    owned(after, 'item_part', itemId),
    (data, row) => partName(data, row.part_list_id),
  );
  const requirements = (data, owner) => {
    const parts = new Set(owned(data, 'item_part', owner).map((r) => r.id));
    const links = new Set(
      data.variant_item.filter((l) => parts.has(l.item_part_id)).map((l) => l.id),
    );
    return (data.item_part_fabric || []).filter((f) => links.has(f.variant_item_id));
  };
  function fabric(data, row) {
    const link = data.variant_item.find((l) => l.id === row.variant_item_id);
    const part = data.item_part.find((p) => p.id === link?.item_part_id);
    const variant = data.variant.find((v) => v.id === link?.variant_id);
    const lab = data.lab_dip?.find((l) => l.id === row.lab_dip_id);
    const mapping = data.color_map_by_brand?.find((m) => m.id === lab?.color_map_by_brand_id);
    const colour = data.color_map?.find((c) => c.id === mapping?.color_map_id);
    return [
      variant?.variant_name || link?.variant_id,
      partName(data, part?.part_list_id),
      `Name: ${row.sub_part_name || 'Unnamed'}`,
      `Type: ${data.sub_part_list?.find((p) => p.id === row.sub_part_list_id)?.part || row.sub_part_list_id || 'Unspecified'}`,
      `Fabric: ${data.fabric_type?.find((f) => f.id === row.fabric_type_id)?.name || row.fabric_type_id}`,
      `Lab Dip: ${lab ? `${colour?.name || 'Colour'} · Edition ${lab.edition} (#${lab.id})` : row.lab_dip_id || 'None'}`,
      `Estimate: ${Number(row.consumption_per_piece_kg)} kg / piece`,
      `Status: ${data.item_part_fabric_status?.find((s) => s.id === row.item_part_fabric_status_id)?.type || row.item_part_fabric_status_id || 'Automatic'}`,
    ].join(' · ');
  }
  review(
    'fabric requirement',
    requirements(before, beforeItemId),
    requirements(after, itemId),
    fabric,
  );
  return rows;
}
