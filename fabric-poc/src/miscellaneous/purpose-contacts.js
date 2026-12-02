import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import { OverviewTable } from '../fabric/overview-table.js';
import { contactOverviewColumns, miscellaneousOverview } from './catalog.js';
import { samplePurposeContactPage } from './purpose-query.js';

export function ContactPurposeContacts({
  purpose,
  name,
  client,
  commands,
  data,
  can,
  onOpen,
  onClose,
}) {
  const dialog = useRef(null);
  const [query, setQuery] = useState(null);
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const authorized = can('view', 'contactCategories') && can('view', 'materialContacts');
  const onQuery = useCallback((next) => {
    setQuery(next);
    setOffset(0);
  }, []);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    if (!query || !authorized) return;
    let active = true;
    setLoading(true);
    setError('');
    async function load() {
      try {
        const next = client
          ? await commands.purposeContacts(purpose, { ...query, view: 'contacts' }, offset)
          : samplePurposeContactPage(data, purpose, can, query, offset);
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
  }, [client, commands, purpose, query, offset, retry, data, authorized]);
  return h(
    'dialog',
    {
      ref: dialog,
      className: 'fabric-dialog purpose-contacts-dialog',
      'aria-label': 'Linked Records',
      onCancel: (event) => {
        if (event.target === event.currentTarget) onClose();
      },
    },
    h(
      'header',
      { className: 'editor-heading' },
      h(
        'div',
        null,
        h('p', { className: 'editor-note' }, 'Contact Purpose · ' + (name ?? purpose)),
        h('h2', null, 'Linked Records'),
      ),
      h(
        'button',
        { type: 'button', autoFocus: true, onClick: onClose, 'aria-label': 'Close Linked Records' },
        'Close',
      ),
    ),
    !authorized
      ? h('h3', null, 'Access restricted')
      : h(
          'section',
          null,
          result &&
            h(
              'p',
              { role: 'status', className: 'fabric-status' },
              `${result.role_records} linked role records · ${result.relationships} relationship links · ${result.contacts} unique Contacts`,
            ),
          h(
            'p',
            { className: 'editor-note' },
            'Counts match authorized Contacts and current search / filters. Grouping applies to this page of up to 50 Contacts.',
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
            grid: 'overview-contact-purpose-contacts-modal',
            title: 'Contacts',
            records: loading || error ? [] : (result?.records ?? []),
            onQuery,
            manualFiltering: true,
            manualSorting: true,
            defaultVisibility: miscellaneousOverview.materialContacts.visibility,
            columns: contactOverviewColumns(),
            onOpen: authorized ? onOpen : undefined,
          }),
          h(
            'div',
            {
              className: 'fabric-actions worksheet-actions',
              'aria-label': 'Linked Contacts pagination',
            },
            h(
              'button',
              {
                disabled: loading || offset === 0,
                onClick: () => setOffset(Math.max(0, offset - 50)),
              },
              'Previous',
            ),
            h(
              'span',
              { role: 'status' },
              loading
                ? 'Loading Contacts…'
                : `${result?.total ? offset + 1 : 0}–${Math.min(offset + 50, result?.total ?? 0)} of ${result?.total ?? 0} Contacts`,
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
        ),
  );
}
