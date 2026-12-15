import React, { useRef } from 'react';
const h = React.createElement;

export function CategoryHelp({ categories }) {
  const dialog = useRef(null);
  return h(
    React.Fragment,
    null,
    h(
      'button',
      {
        type: 'button',
        className: 'material-category-help-button',
        'aria-label': 'Category reference',
        onClick: () => dialog.current.showModal(),
      },
      h('span', { 'aria-hidden': true }, 'ⓘ'),
    ),
    h(
      'dialog',
      {
        ref: dialog,
        className: 'fabric-dialog material-category-help',
        'aria-label': 'Material category reference',
        onCancel: (event) => event.stopPropagation(),
      },
      h(
        'div',
        { className: 'editor-heading' },
        h('h2', null, 'Material category reference'),
        h(
          'button',
          { type: 'button', autoFocus: true, onClick: () => dialog.current.close() },
          'Close',
        ),
      ),
      categories.length
        ? h(
            'div',
            { className: 'lab-record-table-wrap' },
            h(
              'table',
              null,
              h('caption', null, 'Current material categories and SKU series'),
              h(
                'thead',
                null,
                h(
                  'tr',
                  null,
                  ...['Category', 'SKU series', 'Description'].map((label) =>
                    h('th', { key: label, scope: 'col' }, label),
                  ),
                ),
              ),
              h(
                'tbody',
                null,
                categories.map((category) =>
                  h(
                    'tr',
                    { key: category.id },
                    h('th', { scope: 'row' }, category.name),
                    h('td', null, category.series == null ? '—' : `${category.series}XXX`),
                    h('td', null, category.description || '—'),
                  ),
                ),
              ),
            ),
          )
        : h('p', null, 'No material categories are configured.'),
    ),
  );
}
