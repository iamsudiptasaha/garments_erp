import { createElement as h, useEffect, useState } from 'react';
import { ReviewForm, useSaveReview } from '../fabric/save-review.js';

const maxPieces = 2147483647;

function selector(label, name, choices, props = {}) {
  return h(
    'label',
    null,
    label,
    h(
      'select',
      { name, required: true, ...props },
      h('option', { value: '' }, 'Select…'),
      choices.map(({ id, label }) => h('option', { key: id, value: id }, label)),
    ),
  );
}

export function StockForm({ client, adjustment, onSaved }) {
  const [choices, setChoices] = useState(null);
  const [itemId, setItemId] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const review = useSaveReview();
  const saving = review.busy;

  useEffect(() => {
    let current = true;
    async function load() {
      try {
        const { data, error } = await client.rpc('erp_finished_goods_choices', {
          p_adjustment: adjustment,
        });
        if (error) throw error;
        if (current) setChoices(data);
      } catch (error) {
        if (current) setError(error.message || 'Unable to load stock choices.');
      } finally {
        if (current) setLoading(false);
      }
    }
    load();
    return () => {
      current = false;
    };
  }, [client, adjustment, reload]);

  const item = choices?.items.find(({ id }) => id === itemId);

  const blockedByCosting = !adjustment && item && !item.costing_finalized;

  async function save(event) {
    event.preventDefault();
    if (!item || blockedByCosting) return;
    const values = new FormData(event.currentTarget);
    const args = { p_item_id: itemId, p_employee_id: values.get('employee') };
    if (adjustment) {
      args.p_size_id = values.get('size');
      args.p_delta = Number(values.get('delta'));
      args.p_reason = values.get('reason').trim();
      if (!args.p_delta || !args.p_reason) {
        setError('Enter a nonzero quantity and a reason.');
        return;
      }
    } else {
      args.p_job_id = item.jobs[0]?.id;
      if (!args.p_job_id) {
        setError('No current completed job found. Reload stock-in choices.');
        return;
      }
      args.p_pieces = Object.fromEntries(
        item.sizes
          .filter(({ id }) => values.get(id) !== '')
          .map(({ id }) => [id, Number(values.get(id))]),
      );
      if (!Object.values(args.p_pieces).some((quantity) => quantity > 0)) {
        setError('Enter a positive quantity for at least one size.');
        return;
      }
    }
    setError('');
    const rows = [
      ['Manufactured Item', item.label],
      ['Verifying employee', choices.employees.find((e) => e.id === args.p_employee_id)?.label],
    ];
    if (adjustment)
      rows.push(
        ['Size', item.sizes.find((s) => s.id === args.p_size_id)?.label],
        ['Quantity change', args.p_delta],
        ['Reason', args.p_reason],
      );
    else
      for (const size of item.sizes)
        if (Object.hasOwn(args.p_pieces, size.id))
          rows.push(
            [size.label + ' · declared pieces', args.p_pieces[size.id]],
            [size.label + ' · completed eligibility', size.eligible_pieces],
          );
    review.prepare(
      args,
      rows,
      async (payload, requestId) => {
        const { data, error } = await client.rpc(
          adjustment ? 'erp_adjust_finished_stock' : 'erp_create_finished_production',
          { ...payload, p_request_id: requestId },
        );
        if (error) throw error;
        onSaved(data);
      },
      adjustment ? 'Review stock correction' : 'Review Item Produced',
    );
  }

  if (loading) return h('p', { role: 'status' }, 'Loading stock choices…');
  if (!choices)
    return h(
      'div',
      null,
      h('p', { role: 'alert' }, error),
      h(
        'button',
        {
          onClick: () => {
            setLoading(true);
            setReload(reload + 1);
          },
        },
        'Retry choices',
      ),
    );
  if (!choices.items.length || !choices.employees.length) {
    return h('p', null, 'Verification requires an eligible item and an active employee.');
  }
  return h(
    ReviewForm,
    { review, onSubmit: save },
    h(
      'fieldset',
      { disabled: saving },
      h('legend', null, adjustment ? 'Verify stock correction' : 'Verify stock-in'),
      selector('Manufactured item', 'item', choices.items, {
        value: itemId,
        onChange: (event) => setItemId(event.target.value),
      }),
      blockedByCosting &&
        h('p', { role: 'status' }, 'Complete item costing to finalize production pieces'),
      !blockedByCosting && selector('Verifying employee', 'employee', choices.employees),
      item &&
        !blockedByCosting &&
        h(
          'div',
          { key: itemId },
          adjustment
            ? [
                selector('Size', 'size', item.sizes, { key: 'size' }),
                h(
                  'label',
                  { key: 'delta' },
                  'Quantity change',
                  h('input', {
                    name: 'delta',
                    type: 'number',
                    step: 1,
                    min: -2147483648,
                    max: maxPieces,
                    required: true,
                  }),
                ),
                h(
                  'label',
                  { key: 'reason' },
                  'Reason',
                  h('textarea', { name: 'reason', required: true }),
                ),
              ]
            : [
                h(
                  'details',
                  { key: 'jobs' },
                  h('summary', null, `Current completed jobs (${item.jobs.length})`),
                  h(
                    'ul',
                    null,
                    item.jobs.map(({ id, label }) => h('li', { key: id }, label)),
                  ),
                ),
                h(
                  'div',
                  { key: 'matrix', className: 'lab-record-table-wrap' },
                  h(
                    'table',
                    null,
                    h(
                      'thead',
                      null,
                      h(
                        'tr',
                        null,
                        ['Variant', 'Item Part', 'Size', 'Completed pieces'].map((label) =>
                          h('th', { key: label, scope: 'col' }, label),
                        ),
                      ),
                    ),
                    h(
                      'tbody',
                      null,
                      (item.completion_matrix || []).map((row) =>
                        h(
                          'tr',
                          { key: row.variant_item_id + ':' + row.item_size_list_id },
                          h('td', null, row.variant),
                          h('td', null, row.part),
                          h(
                            'td',
                            null,
                            item.sizes.find((s) => s.id === row.item_size_list_id)?.label,
                          ),
                          h('td', null, row.completed_pieces),
                        ),
                      ),
                    ),
                  ),
                ),
                h(
                  'p',
                  { key: 'variance' },
                  'Reduced declarations remain an undeclared completion variance. This Item permits one initial receipt.',
                ),
                ...item.sizes.map(({ id, label, eligible_pieces }) =>
                  h(
                    'label',
                    { key: id },
                    `Actual pieces · ${label}`,
                    h('input', {
                      name: id,
                      type: 'number',
                      step: 1,
                      min: 0,
                      max: Math.min(maxPieces, Number(eligible_pieces || 0)),
                      defaultValue: Number(eligible_pieces || 0),
                    }),
                  ),
                ),
              ],
        ),
      error && h('p', { role: 'alert' }, error),
      h(
        'button',
        { type: 'submit', disabled: !item || blockedByCosting },
        saving ? 'Verifying…' : 'Verify',
      ),
    ),
  );
}
