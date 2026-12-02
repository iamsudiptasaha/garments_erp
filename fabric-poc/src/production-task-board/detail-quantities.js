// Missing/uncleared values stay null internally. In particular, initialized Job
// stock-out zeroes are not immutable handover evidence.
export function visitQuantity(visit, size, direction, variantItemId) {
  const key = direction === 'incoming' ? 'pieces_stock_in' : 'pieces_stock_out';
  const cells = visit?.[direction]?.filter(
    (cell) =>
      String(cell.item_size_list_id) === size &&
      (variantItemId == null || String(cell.variant_item_id) === variantItemId),
  );
  if (!cells?.length || cells.some((cell) => cell[key] == null)) return null;
  return cells.reduce((sum, cell) => sum + Number(cell[key]), 0);
}
export function reachedStages(visits) {
  const latest = new Map();
  for (const visit of visits) latest.set(visit.stageId, visit);
  return [...latest.values()].sort((a, b) => a.sequence - b.sequence);
}
