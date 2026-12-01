import { createElement as h, useCallback, useEffect, useState } from 'react';
import { OverviewTable, matchesOverviewRules } from '../fabric/overview-table.js';
import { RecordPageHeading } from '../fabric/record-page.js';

import { samplePurposeContacts } from './purpose-model.js';

const fields = {
  name: 'Contact name',
  relationship: 'Relationship type',
  linked_record: 'Linked record',
  source_table: 'Source table',
  source_id: 'Linked record ID',
  contact_id: 'Contact ID',
  is_company: 'Company',
  gst: 'GST number',
  search_term: 'Search name / alias',
};

export function ContactPurposeContacts({
  purpose,
  name,
  client,
  commands,
  data,
  can,
  contactPath,
  followRecord,
  onBack,
}) {
  const [query, setQuery] = useState(null);
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const onQuery = useCallback((next) => {
    setQuery(next);
    setOffset(0);
  }, []);
  useEffect(() => {
    if (!query) return;
    let active = true;
    setLoading(true);
    setError('');
    async function load() {
      try {
        let next;
        if (client) next = await commands.purposeContacts(purpose, query, offset);
        else {
          const rows = samplePurposeContacts(data, purpose, can);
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
            return 0;
          });
          next = {
            records: filtered.slice(offset, offset + 50),
            total: filtered.length,
            role_records: new Set(rows.map((r) => r.source_table + ':' + r.source_id)).size,
            relationships: rows.length,
            contacts: new Set(rows.map((r) => r.contact_id).filter(Boolean)).size,
          };
        }
        if (active) setResult(next);
      } catch (e) {
        if (active) {
          setResult(null);
          setError(e.message);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [client, commands, purpose, query, offset, retry]);
  return h(
    'section',
    null,
    h(RecordPageHeading, {
      eyebrow: 'Miscellaneous · Contact Purpose',
      title: 'Linked Contacts',
      description: name ?? 'Contact Purpose #' + purpose,
      action: null,
    }),
    h(
      'div',
      { className: 'fabric-actions' },
      h('button', { onClick: onBack }, 'Back to Contact Purpose'),
    ),
    result &&
      h(
        'p',
        { role: 'status', className: 'fabric-status' },
        `${result.role_records} linked role records · ${result.relationships} relationship links · ${result.contacts} unique Contacts`,
      ),
    h(
      'p',
      { className: 'editor-note' },
      'Search, filters and sorting cover all authorized links. Grouping applies to this page of up to 50 relationships.',
    ),
    error &&
      h(
        'div',
        { role: 'alert' },
        error,
        h('button', { onClick: () => setRetry((n) => n + 1) }, 'Retry'),
      ),
    h(OverviewTable, {
      client,
      grid: 'overview-contact-purpose-contacts',
      title: 'Linked Contacts',
      records: loading || error ? [] : (result?.records ?? []),
      onQuery,
      manualFiltering: true,
      manualSorting: true,
      defaultVisibility: {
        source_table: false,
        source_id: false,
        contact_id: false,
        gst: false,
        search_term: false,
      },
      columns: Object.entries(fields).map(([accessorKey, header]) => ({
        accessorKey,
        header,
        sortDescFirst: false,
        cell: ({ getValue, row }) =>
          accessorKey === 'name' && row.original.contact_id
            ? h(
                'a',
                {
                  href: contactPath(row.original.contact_id),
                  onClick: (event) => followRecord(event, contactPath(row.original.contact_id)),
                },
                getValue(),
              )
            : (getValue() ?? '—'),
      })),
    }),
    h(
      'div',
      { className: 'fabric-actions worksheet-actions', 'aria-label': 'Linked Contacts pagination' },
      h(
        'button',
        { disabled: loading || offset === 0, onClick: () => setOffset(Math.max(0, offset - 50)) },
        'Previous',
      ),
      h(
        'span',
        { role: 'status' },
        loading
          ? 'Loading linked Contacts…'
          : `${result?.total ? offset + 1 : 0}–${Math.min(offset + 50, result?.total ?? 0)} of ${result?.total ?? 0} relationships`,
      ),
      h(
        'button',
        {
          disabled: loading || !result || offset + 50 >= result.total,
          onClick: () => setOffset(offset + 50),
        },
        'Next',
      ),
    ),
  );
}
