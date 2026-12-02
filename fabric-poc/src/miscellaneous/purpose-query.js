import { matchesOverviewRules } from '../fabric/overview-table.js';
import { miscellaneousRows } from './domain.js';
import { samplePurposeContacts } from './purpose-model.js';

export function samplePurposeContactPage(data, purpose, can, query, offset) {
  const links = samplePurposeContacts(data, purpose, can);
  const ids = new Set(links.map((link) => link.contact_id).filter(Boolean));
  const rows = miscellaneousRows(data, 'materialContacts').filter((row) => ids.has(row.id));
  const filtered = rows.filter(
    (row) =>
      Object.values(row).join(' ').toLowerCase().includes(query.search.toLowerCase()) &&
      matchesOverviewRules(row, query.filters),
  );
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  filtered.sort((a, b) => {
    for (const rule of query.sorting) {
      const order = collator.compare(a[rule.id] ?? '', b[rule.id] ?? '');
      if (order) return rule.desc ? -order : order;
    }
    return collator.compare(a.id, b.id);
  });
  const matching = new Set(filtered.map((row) => row.id));
  const scoped = links.filter((link) => matching.has(link.contact_id));
  return {
    records: filtered.slice(offset, offset + 50),
    total: filtered.length,
    role_records: new Set(scoped.map((r) => r.source_table + ':' + r.source_id)).size,
    relationships: scoped.length,
    contacts: filtered.length,
  };
}
