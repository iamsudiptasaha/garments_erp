import { createElement as h, Fragment, useId } from 'react';
import { RecordPageHeading } from '../fabric/record-page.js';
import { RecordAttachmentField } from '../files/record-attachments.js';
import { FabricRequirementFields } from '../fabric/requirement-fields.js';
import { ReviewForm } from '../fabric/save-review.js';
import { pages } from '../fabric/catalog.js';
import { optionsFor } from '../fabric/domain.js';
import { checklistColumns } from './live.js';
function Field({ label, choices, value, onChange, ...props }) {
  const id = useId();
  return h(
    'div',
    { className: 'review-field' },
    h('label', { htmlFor: id }, label, props.required ? ' *' : ''),
    choices
      ? h(
          'select',
          {
            id,
            name: id,
            'aria-label': label,
            value: value ?? '',
            onChange: (e) => onChange(e.target.value),
            ...props,
          },
          h('option', { value: '' }, 'Choose…'),
          choices.map(([id, name]) =>
            h(
              'option',
              {
                key: id,
                value: id,
              },
              name,
            ),
          ),
        )
      : h('input', {
          id,
          name: id,
          'aria-label': label,
          value: value ?? '',
          onChange: (e) => onChange(e.target.value),
          ...props,
        }),
  );
}
// Presentation only: identities, normalization, review and writes remain in ProductionItemEditor.
export function ItemEditorView({
  dialog,
  readOnly = false,
  returnLabel = 'Close',
  data,
  id,
  header,
  setHeader,
  sizes,
  setSizes,
  links,
  setLinks,
  itemParts,
  setItemParts,
  variants,
  setVariants,
  selectedVariant,
  setSelectedVariant,
  requirements,
  setRequirements,
  checklist,
  setChecklist,
  error,
  review,
  submit,
  usedPart,
  fabricOptions,
  fileClient,
  attachments,
  canEditFiles,
  onClose,
  discard,
}) {
  const variant = variants.find((v) => v.id === selectedVariant);
  const total = sizes.reduce((sum, s) => sum + Number(s.pieces || 0), 0);
  const empty = variants.filter((v) => !links.some((l) => l.variant_id === v.id));
  const locked = !!data.item.find((item) => item.id === id)?.is_locked;
  const close = () => {
    if (!review.busy) onClose();
  };
  const sharedParts = itemParts.map((part) => ({
    item_part_id: part.id,
    part_list_id: part.part_list_id,
  }));
  const changeLink = (link, patch) => {
    setItemParts(
      itemParts.map((part) => (part.id === link.item_part_id ? { ...part, ...patch } : part)),
    );
    setLinks(
      links.map((l) =>
        l.item_part_id === link.item_part_id
          ? {
              ...l,
              ...patch,
            }
          : l,
      ),
    );
  };
  const addVariant = () => {
    const next = {
      id: crypto.randomUUID(),
      variant_name: 'New Variant',
      share_weight: 1,
    };
    setVariants([...variants, next]);
    setLinks([
      ...links,
      ...sharedParts.map((part) => ({ ...part, id: crypto.randomUUID(), variant_id: next.id })),
    ]);
    setSelectedVariant(next.id);
  };
  function revealInvalid(event) {
    const card = event.target.closest('details.item-part-card');
    if (card) card.open = true;
  }
  // View mode is part of the existing Item Editor, not a disabled edit form.
  // It has no save/review/upload controls or mutation handlers.
  if (readOnly)
    return h(
      'dialog',
      {
        ref: dialog,
        className: 'fabric-dialog production-editor approved-item-editor',
        'aria-label': 'View Item',
        onCancel: close,
      },
      h(
        'div',
        { className: 'creator-main' },
        h(RecordPageHeading, {
          eyebrow: 'PRODUCTION / ITEMS',
          title: header.style_code,
          description: 'Item · read only',
        }),
        h('button', { type: 'button', onClick: close }, returnLabel),
        h(
          'section',
          { className: 'editor-section' },
          h('h2', null, 'Item information'),
          h(
            'dl',
            { className: 'fabric-fields' },
            Object.entries(header)
              .filter(
                ([key]) => !['id', 'image_attachment', 'created_at', 'updated_at'].includes(key),
              )
              .map(([key, value]) => {
                const field = pages.productionItems.header?.find((entry) => entry.key === key);
                const choices = field?.source ? optionsFor(data, field.source) : [];
                const label = choices?.find?.(([id]) => id === value)?.[1];
                return h(
                  'div',
                  { key },
                  h('dt', null, field?.label || key.replaceAll('_', ' ')),
                  h(
                    'dd',
                    null,
                    label || (key.endsWith('_id') ? 'Not available' : String(value ?? '—')),
                  ),
                );
              }),
          ),
        ),
        h(
          'section',
          { className: 'editor-section' },
          h('h2', null, 'Planned sizes'),
          sizes.map((size) =>
            h(
              'p',
              { key: size.id },
              data.size_list.find((row) => row.id === size.size_list_id)?.size,
              ': ',
              size.pieces,
            ),
          ),
        ),
        variants.map((v) =>
          h(
            'details',
            { key: v.id, className: 'editor-section', open: true },
            h('summary', null, v.variant_name),
            links
              .filter((link) => link.variant_id === v.id)
              .map((link) =>
                h(
                  'section',
                  { key: link.id },
                  h(
                    'h3',
                    null,
                    data.part_list.find((part) => part.id === link.part_list_id)?.part ||
                      'Item Part',
                  ),
                  requirements
                    .filter((f) => f.variant_item_id === link.id)
                    .map((f) =>
                      h(
                        'p',
                        { key: f.id },
                        f.sub_part_name ||
                          data.sub_part_list?.find((part) => part.id === f.sub_part_list_id)
                            ?.part ||
                          'Fabric Sub Part',
                        ' · ',
                        fabricOptions.fabrics.find(([id]) => id === f.fabric_type_id)?.[1] ||
                          'Fabric',
                        ' · ',
                        f.consumption_per_piece_kg,
                        ' kg/piece',
                        ' · ',
                        fabricOptions.labs.find(([id]) => id === f.lab_dip_id)?.[1] ||
                          'No Lab Dip selected',
                      ),
                    ),
                ),
              ),
          ),
        ),
        h(
          'section',
          { className: 'editor-section' },
          h('h2', null, 'Production checklist'),
          Object.entries(checklistColumns).map(([label, key]) =>
            h(
              'p',
              { key },
              label,
              ': ',
              data.item_status_list.find((status) => status.id === checklist[key])?.status ||
                'Not set',
            ),
          ),
        ),
      ),
    );
  return h(
    'dialog',
    {
      ref: dialog,
      className: 'fabric-dialog production-editor approved-item-editor',
      'aria-label': id ? 'Edit Item' : 'Create Item',
      onCancel: (event) => {
        if (review.busy) event.preventDefault();
        else close();
      },
    },
    h(
      'div',
      { className: 'creator-main' },
      h(RecordPageHeading, {
        eyebrow: 'PRODUCTION / ITEMS',
        title: id ? 'Edit Item · ' + (header.style_code || '') : 'Create Item',
        description: 'Item → shared Parts · Variant-specific Fabric Sub Parts',
      }),
      h(
        'div',
        { className: 'creator-topline' },
        h(
          'span',
          { className: 'chip' },
          id ? 'Existing Item · editing draft' : 'New Item · unsaved',
        ),
        h('span', null, total, ' planned pieces / required Variant × Part'),
        h(
          'button',
          {
            type: 'button',
            disabled: review.busy,
            onClick: close,
          },
          'Close',
        ),
      ),
      locked &&
        h(
          'p',
          { className: 'access-info' },
          'Item structure permanently locked at Ready for Production. Planned quantities, consumption estimates, prices and operational statuses remain editable.',
        ),
      h(
        ReviewForm,
        {
          review,
          onSubmit: submit,
          'aria-label': 'Item editor',
        },
        h(
          'fieldset',
          {
            className: 'editor-fieldset',
            disabled: review.busy,
            onInvalidCapture: revealInvalid,
          },
          h('legend', { className: 'item-visually-hidden' }, 'Item structure and requirements'),
          h(
            'section',
            { className: 'editor-section' },
            h(
              'div',
              { className: 'section-title' },
              h('h2', null, 'Item details'),
              h('span', null, 'Existing Item fields'),
            ),
            h(
              'div',
              { className: 'fabric-fields item-header-fields' },
              pages.productionItems.header
                .filter((f) => f.key !== 'image_attachment')
                .map((f) =>
                  h(Field, {
                    key: f.key,
                    label: f.label,
                    value: header[f.key],
                    disabled: locked && f.key !== 'base_price',
                    required: f.required !== false,
                    type: f.type === 'number' ? 'number' : 'text',
                    min: f.type === 'number' ? 0 : undefined,
                    step: f.type === 'number' ? 'any' : undefined,
                    choices: f.type === 'select' ? optionsFor(data, f.source) : undefined,
                    onChange: (value) =>
                      setHeader({
                        ...header,
                        [f.key]: value,
                      }),
                  }),
                ),
            ),
            h(
              'section',
              { className: 'item-attachments' },
              h(RecordAttachmentField, {
                attachments,
                client: fileClient,
                targetKey: 'itemImage',
                previewImage: true,
                expandImage: true,
                recordId: id,
                canWrite: canEditFiles && !locked,
              }),
            ),
          ),
          h(
            'section',
            { className: 'editor-section' },
            h(
              'div',
              { className: 'section-title' },
              h('h2', null, 'Sizes & planned quantities'),
              h('span', null, 'Absolute quantities, never divided between Variants'),
            ),
            h(
              'div',
              { className: 'size-table-wrap' },
              h(
                'table',
                { className: 'size-table' },
                h(
                  'caption',
                  { className: 'item-visually-hidden' },
                  'Item sizes and absolute planned pieces',
                ),
                h(
                  'thead',
                  null,
                  h(
                    'tr',
                    null,
                    h('th', { scope: 'col' }, 'Size'),
                    h('th', { scope: 'col' }, 'Planned Pieces'),
                    h('th', { scope: 'col' }, 'Remove'),
                  ),
                ),
                h(
                  'tbody',
                  null,
                  sizes.map((s, i) =>
                    h(
                      'tr',
                      { key: s.id },
                      h(
                        'td',
                        null,
                        h(Field, {
                          label: 'Size ' + (i + 1),
                          disabled: locked,
                          choices: data.size_list.map((r) => [r.id, r.size]),
                          value: s.size_list_id,
                          required: true,
                          onChange: (value) =>
                            setSizes(
                              sizes.map((r) =>
                                r.id === s.id
                                  ? {
                                      ...r,
                                      size_list_id: value,
                                    }
                                  : r,
                              ),
                            ),
                        }),
                      ),
                      h(
                        'td',
                        null,
                        h(Field, {
                          label: 'Planned Pieces ' + (i + 1),
                          type: 'number',
                          required: true,
                          min: '0',
                          step: '1',
                          value: s.pieces,
                          onChange: (value) =>
                            setSizes(
                              sizes.map((r) =>
                                r.id === s.id
                                  ? {
                                      ...r,
                                      pieces: value,
                                    }
                                  : r,
                              ),
                            ),
                        }),
                      ),
                      h(
                        'td',
                        null,
                        h(
                          'button',
                          {
                            type: 'button',
                            'aria-label': 'Remove size ' + (i + 1),
                            disabled: locked,
                            onClick: () => setSizes(sizes.filter((r) => r.id !== s.id)),
                          },
                          'Remove',
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
            h(
              'button',
              {
                type: 'button',
                disabled: locked,
                onClick: () =>
                  setSizes([
                    ...sizes,
                    {
                      id: crypto.randomUUID(),
                      size_list_id: '',
                      pieces: '',
                    },
                  ]),
              },
              '+ Add Size',
            ),
            h(
              'p',
              { className: 'fine-note' },
              'Every required Variant × Part receives',
              ' ',
              sizes
                .map(
                  (s) =>
                    (data.size_list.find((r) => r.id === s.size_list_id)?.size || '—') +
                    ' ' +
                    s.pieces,
                )
                .join(' · '),
              '. Total ',
              total,
              ' per Item Part.',
            ),
          ),
          h(
            'section',
            { className: 'editor-section' },
            h('h2', null, 'Item Parts · shared by every Variant'),
            sharedParts.map((link) =>
              h(
                'div',
                { key: link.item_part_id, className: 'part-master-row' },
                h(Field, {
                  label: 'Shared Part master',
                  required: true,
                  disabled: locked || usedPart(link),
                  choices: data.part_list
                    .filter(
                      (p) =>
                        p.id === link.part_list_id ||
                        !sharedParts.some((l) => l.part_list_id === p.id),
                    )
                    .map((p) => [p.id, p.part]),
                  value: link.part_list_id,
                  onChange: (value) => changeLink(link, { part_list_id: value }),
                }),
                h(
                  'button',
                  {
                    type: 'button',
                    disabled:
                      locked ||
                      usedPart(link) ||
                      requirements.some((f) =>
                        links.some(
                          (l) => l.item_part_id === link.item_part_id && l.id === f.variant_item_id,
                        ),
                      ),
                    onClick: () => {
                      setLinks(links.filter((l) => l.item_part_id !== link.item_part_id));
                      setItemParts(itemParts.filter((part) => part.id !== link.item_part_id));
                    },
                  },
                  'Remove Part',
                ),
              ),
            ),
            h(
              'button',
              {
                type: 'button',
                disabled: locked,
                onClick: () => {
                  const partId = crypto.randomUUID();
                  setItemParts([...itemParts, { id: partId, part_list_id: '' }]);
                  setLinks([
                    ...links,
                    ...variants.map((v) => ({
                      id: crypto.randomUUID(),
                      item_part_id: partId,
                      variant_id: v.id,
                      part_list_id: '',
                    })),
                  ]);
                },
              },
              '+ Add Item Part',
            ),
            h(
              'p',
              { className: 'fine-note' },
              'Manage Parts once here. Each Variant automatically shares every Part; configure its fabrics below.',
            ),
          ),
          h(
            'section',
            { className: 'editor-section' },
            h(
              'div',
              { className: 'section-title' },
              h('h2', null, 'Variants & fabric configuration'),
              h(
                'button',
                {
                  type: 'button',
                  onClick: addVariant,
                  disabled: locked,
                },
                '+ Add Variant',
              ),
            ),
            h(
              'div',
              { className: 'variant-workspace' },
              h(
                'nav',
                {
                  className: 'variant-nav',
                  'aria-label': 'Item Variants',
                },
                variants.map((v) =>
                  h(
                    'button',
                    {
                      key: v.id,
                      type: 'button',
                      'aria-pressed': v.id === selectedVariant,
                      onClick: () => setSelectedVariant(v.id),
                    },
                    h('strong', null, v.variant_name || 'Unnamed Variant'),
                    h(
                      'small',
                      null,
                      links.filter((l) => l.variant_id === v.id).length,
                      ' Item Parts',
                      !links.some((l) => l.variant_id === v.id) ? ' · Empty' : '',
                    ),
                  ),
                ),
                !variants.length && h('p', null, 'Add an Item-specific Variant to begin.'),
              ),
              h(
                'div',
                { className: 'variant-content' },
                variant
                  ? h(
                      Fragment,
                      null,
                      h(
                        'div',
                        { className: 'variant-heading' },
                        h(Field, {
                          label: 'Variant name · belongs to this Item',
                          disabled: locked,
                          required: true,
                          value: variant.variant_name,
                          onChange: (value) =>
                            setVariants(
                              variants.map((v) =>
                                v.id === variant.id
                                  ? {
                                      ...v,
                                      variant_name: value,
                                    }
                                  : v,
                              ),
                            ),
                        }),
                        h(
                          'button',
                          {
                            type: 'button',
                            disabled:
                              locked ||
                              links.some(
                                (l) =>
                                  l.variant_id === variant.id &&
                                  (usedPart(l) ||
                                    requirements.some((f) => f.variant_item_id === l.id)),
                              ),
                            onClick: () => {
                              setVariants(variants.filter((v) => v.id !== variant.id));
                              setLinks(links.filter((l) => l.variant_id !== variant.id));
                              setSelectedVariant(
                                variants.find((v) => v.id !== variant.id)?.id || '',
                              );
                            },
                          },
                          'Remove Variant',
                        ),
                      ),
                      h(
                        'p',
                        { className: 'fine-note' },
                        'Fabric Sub Parts belong to this Variant and shared Item Part. A used Variant cannot be silently removed.',
                      ),
                      h(
                        'div',
                        { className: 'part-list' },
                        links
                          .filter((l) => l.variant_id === variant.id)
                          .map((link) => {
                            const fabrics = requirements.filter(
                              (f) => f.variant_item_id === link.id,
                            );
                            const name =
                              data.part_list.find((p) => p.id === link.part_list_id)?.part ||
                              'Choose Part';
                            return h(
                              'details',
                              {
                                key: variant.id + '-' + link.id,
                                className: 'item-part-card',
                                open: true,
                              },
                              h(
                                'summary',
                                null,
                                h('strong', null, name),
                                h(
                                  'span',
                                  null,
                                  fabrics.length,
                                  ' Fabric Sub Parts · ',
                                  total,
                                  ' planned pieces',
                                ),
                              ),
                              h(
                                'div',
                                { className: 'item-part-content' },
                                h(
                                  'div',
                                  { className: 'part-fabrics' },
                                  h(
                                    'div',
                                    { className: 'section-title' },
                                    h('h3', null, 'Fabric Sub Parts'),
                                    h(
                                      'button',
                                      {
                                        type: 'button',
                                        disabled: locked,
                                        onClick: () =>
                                          setRequirements([
                                            ...requirements,
                                            {
                                              id: crypto.randomUUID(),
                                              variant_item_id: link.id,
                                              fabric_type_id: '',
                                              sub_part_list_id: null,
                                              sub_part_name: '',
                                              lab_dip_id: null,
                                              consumption_per_piece_kg: '',
                                              item_part_fabric_status_id: null,
                                            },
                                          ]),
                                      },
                                      '+ Add Fabric Sub Part',
                                    ),
                                  ),
                                  fabrics.map((f, i) =>
                                    h(
                                      'div',
                                      {
                                        className: 'fabric-line requirement-row',
                                        key: f.id,
                                      },
                                      h(
                                        'span',
                                        { className: 'requirement-number' },
                                        String(i + 1).padStart(2, '0'),
                                      ),
                                      h(FabricRequirementFields, {
                                        prefix: 'item-component-' + f.id,
                                        structureLocked: locked,
                                        row: f,
                                        options: fabricOptions,
                                        onChange: (row) =>
                                          setRequirements(
                                            requirements.map((r) => (r.id === f.id ? row : r)),
                                          ),
                                      }),
                                      h(
                                        'button',
                                        {
                                          type: 'button',
                                          'aria-label': 'Remove Fabric Sub Part ' + (i + 1),
                                          disabled: locked,
                                          onClick: () =>
                                            setRequirements(
                                              requirements.filter((r) => r.id !== f.id),
                                            ),
                                        },
                                        'Remove',
                                      ),
                                    ),
                                  ),
                                  !fabrics.length &&
                                    h(
                                      'p',
                                      { className: 'fine-note' },
                                      'No Fabric Sub Parts. Add materials for this Variant / Item Part when needed.',
                                    ),
                                ),
                              ),
                            );
                          }),
                      ),
                      !links.some((l) => l.variant_id === variant.id) &&
                        h(
                          'p',
                          { className: 'empty-inline' },
                          'No shared Item Parts yet. Add Parts above; they will appear for every Variant.',
                        ),
                    )
                  : h(
                      'p',
                      null,
                      'Select or add a Variant. Shared Part masters remain reusable between Variants.',
                    ),
              ),
            ),
            h(
              'p',
              { className: 'fine-note' },
              'Lab Dip choices follow the Item Brand. Manual supply status retains On hold / Reused overrides; other states are derived. Fabric Sub Parts are consumption requirements, not independent production tasks.',
            ),
          ),
          h(
            'details',
            { className: 'editor-section checklist' },
            h('summary', null, 'Production checklist · shared by every Item Part'),
            h(
              'div',
              { className: 'fabric-fields' },
              Object.entries(checklistColumns).map(([label, key]) =>
                h(Field, {
                  key,
                  label,
                  choices: data.item_status_list.map((s) => [s.id, s.status]),
                  value: checklist[key],
                  onChange: (value) =>
                    setChecklist({
                      ...checklist,
                      [key]: value,
                    }),
                }),
              ),
            ),
          ),
        ),
        error &&
          h(
            'p',
            {
              role: 'alert',
              className: 'form-error',
            },
            error,
          ),
        !!empty.length &&
          h(
            'p',
            { className: 'access-info' },
            empty.length,
            ' empty Variant(s). Draft save is allowed; final costing and Item Produced are blocked.',
          ),
        h(
          'footer',
          { className: 'editor-actions sticky-actions' },
          h('span', null, 'Item Produced and final costing remain separate workflows.'),
          h(
            'button',
            {
              type: 'button',
              disabled: review.busy,
              onClick: discard,
            },
            'Discard draft',
          ),
          h(
            'button',
            {
              type: 'submit',
              className: 'primary',
              disabled: review.busy,
            },
            'Review Item changes',
          ),
        ),
      ),
    ),
  );
}
