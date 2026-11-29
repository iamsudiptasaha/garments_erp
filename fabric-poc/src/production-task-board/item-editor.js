import { getAccessClient } from '../access/client.js';
import { RecordAttachmentField, useRecordAttachments } from '../files/record-attachments.js';
import { FabricRequirementFields } from '../fabric/requirement-fields.js';
import { ReviewForm, useSaveReview } from '../fabric/save-review.js';
import React, { useEffect, useRef, useState } from 'react';
import { pages } from '../fabric/catalog.js';
import { documentFor, saveDocument, optionsFor } from '../fabric/domain.js';
import { checklistColumns } from './live.js';
const h = React.createElement;
// Item-owned children are edited here; shared variants and image files keep their own write boundaries.
export function ProductionItemEditor({ data, id, onSave, onClose, canEditFiles, onFilesSaved }) {
  const dialog = useRef(null);
  const [header, setHeader] = useState(() => documentFor(data, 'productionItems', id).header);
  const [sizes, setSizes] = useState(() =>
    data.item_size_list
      .filter((s) => s.item_id === id)
      .map((s) => ({
        ...s,
        pieces: data.item_cut_ratio.find((r) => r.item_size_list_id === s.id)?.pieces ?? '',
      })),
  );
  const [links, setLinks] = useState(() =>
    data.variant_item
      .filter((v) => data.item_part.some((p) => p.id === v.item_part_id && p.item_id === id))
      .map((v) => ({
        ...v,
        part_list_id: data.item_part.find((p) => p.id === v.item_part_id).part_list_id,
      })),
  );
  const [variants, setVariants] = useState(() => data.variant.filter((v) => v.item_id === id));
  const [selectedVariant, setSelectedVariant] = useState(
    () => data.variant.find((v) => v.item_id === id)?.id || '',
  );
  const [requirements, setRequirements] = useState(() =>
    (data.item_part_fabric || []).filter((f) =>
      data.variant_item.some(
        (v) =>
          v.id === f.variant_item_id &&
          data.item_part.some((p) => p.id === v.item_part_id && p.item_id === id),
      ),
    ),
  );
  const fabricOptions = {
    fabrics: (data.fabric_type || []).map((f) => [f.id, f.name]),
    parts: (data.sub_part_list || []).map((p) => [p.id, p.part]),
    labs: (data.lab_dip || [])
      .filter((l) =>
        data.color_map_by_brand?.some(
          (m) => m.id === l.color_map_by_brand_id && m.brand_list_id === header.brand_id,
        ),
      )
      .map((l) => [
        l.id,
        `${data.color_map?.find((c) => c.id === data.color_map_by_brand?.find((m) => m.id === l.color_map_by_brand_id)?.color_map_id)?.name || 'Lab dip'} · Edition ${l.edition}`,
      ]),
    statuses: (data.item_part_fabric_status || []).map((s) => [s.id, s.type]),
  };
  const [checklist, setChecklist] = useState(
    () => data.production_checklist.find((c) => c.item_id === id) || {},
  );
  const [error, setError] = useState('');
  const review = useSaveReview();
  const reviewedFiles = useRef(null);
  review.locked = reviewedFiles.current?.saved;
  const fileClient = getAccessClient();
  const attachments = useRecordAttachments(fileClient);
  const { busy } = review;
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  const select = (label, value, rows, change, required = true, disabled = false) =>
    h(
      'label',
      null,
      label,
      h(
        'select',
        {
          'aria-label': label,
          value: value || '',
          required,
          disabled,
          onChange: (e) => change(e.target.value),
        },
        h('option', { value: '' }, 'Choose\u2026'),
        rows.map(([key, name]) => h('option', { key, value: key }, name)),
      ),
    );
  const usedPart = (link) =>
    (data.production_job_counts || []).some(
      (row) =>
        row.item_part_id === data.variant_item.find((v) => v.id === link.id)?.item_part_id &&
        Number(row.jobs) > 0,
    );
  function submit(e) {
    e.preventDefault();
    try {
      setError('');
      if (!sizes.length) throw Error('Add at least one size.');
      if (new Set(sizes.map((s) => s.size_list_id)).size !== sizes.length)
        throw Error('Select each size once.');
      if (new Set(links.map((l) => `${l.variant_id}:${l.part_list_id}`)).size !== links.length)
        throw Error('Select each variant / part combination once.');
      const missingPart = links.find(
        (link) => !data.part_list.some((part) => part.id === link.part_list_id),
      );
      if (missingPart) {
        setSelectedVariant(missingPart.variant_id);
        throw Error('Choose a catalogue type for every Item Part.');
      }
      const invalidFabric = requirements.find(
        (f) => !f.fabric_type_id || !(Number(f.consumption_per_piece_kg) > 0),
      );
      if (invalidFabric) {
        setSelectedVariant(
          links.find((link) => link.id === invalidFabric.variant_item_id)?.variant_id ||
            selectedVariant,
        );
        throw Error('Choose a fabric and positive kg per piece for every sub-part.');
      }
      const next = saveDocument(data, 'productionItems', { header, lines: [] });
      const itemId = id || next.item.at(-1).id;
      const oldParts = data.item_part.filter((p) => p.item_id === id);
      const oldSizes = data.item_size_list.filter((s) => s.item_id === id);
      const oldLinks = data.variant_item.filter((v) =>
        oldParts.some((p) => p.id === v.item_part_id),
      );
      const names = variants.map((v) => v.variant_name.trim());
      if (!names.length || names.some((n) => !n) || new Set(names).size !== names.length)
        throw Error('Enter distinct nonblank variant names for this Item.');
      if (links.some((l) => !variants.some((v) => v.id === l.variant_id)))
        throw Error('Select an Item variant.');
      next.variant = [
        ...data.variant.filter((v) => v.item_id !== id),
        ...variants.map((v) => ({
          ...v,
          item_id: itemId,
          variant_name: v.variant_name.trim(),
          share_weight: 1,
        })),
      ];
      const parts = links.map((link) => {
        const oldLink = oldLinks.find((row) => row.id === link.id);
        const saved = oldParts.find((part) => part.id === oldLink?.item_part_id);
        return saved
          ? { ...saved, part_list_id: link.part_list_id }
          : { id: crypto.randomUUID(), item_id: itemId, part_list_id: link.part_list_id };
      });
      const allocations = sizes.map((s) => {
        const pieces = Number(s.pieces);
        if (String(s.pieces).trim() === '' || !Number.isSafeInteger(pieces) || pieces < 0)
          throw Error('Enter whole non-negative pieces for every size.');
        return {
          id: oldSizes.find((r) => r.size_list_id === s.size_list_id)?.id || crypto.randomUUID(),
          item_id: itemId,
          size_list_id: s.size_list_id,
          pieces,
        };
      });
      next.item_part = [...data.item_part.filter((p) => p.item_id !== id), ...parts];
      next.item_size_list = [
        ...data.item_size_list.filter((s) => s.item_id !== id),
        ...allocations.map(({ pieces: _, ...s }) => s),
      ];
      next.item_cut_ratio = [
        ...data.item_cut_ratio.filter((r) => !oldSizes.some((s) => s.id === r.item_size_list_id)),
        ...allocations.map((s) => ({
          id:
            data.item_cut_ratio.find((r) => r.item_size_list_id === s.id)?.id ||
            crypto.randomUUID(),
          item_size_list_id: s.id,
          pieces: s.pieces,
        })),
      ];
      next.variant_item = [
        ...data.variant_item.filter((v) => !oldLinks.some((r) => r.id === v.id)),
        ...links.map((l, i) => {
          const part = parts[i];
          return {
            id:
              oldLinks.find((r) => r.variant_id === l.variant_id && r.item_part_id === part.id)
                ?.id || (/^[0-9a-f-]{36}$/.test(l.id || '') ? l.id : crypto.randomUUID()),
            item_part_id: part.id,
            variant_id: l.variant_id,
          };
        }),
      ];
      const variantIds = new Set(
        next.variant_item
          .filter((v) => parts.some((p) => p.id === v.item_part_id))
          .map((v) => v.id),
      );
      if (requirements.some((f) => !variantIds.has(f.variant_item_id)))
        throw Error('Remove fabric sub-parts before removing their variant / production part.');
      if (requirements.some((f) => !(Number(f.consumption_per_piece_kg) > 0)))
        throw Error('Enter positive decimal kg per piece for every fabric sub-part.');
      next.item_part_fabric = [
        ...(data.item_part_fabric || []).filter(
          (f) => !oldLinks.some((v) => v.id === f.variant_item_id),
        ),
        ...requirements.map((f) => ({
          ...f,
          consumption_per_piece_kg: Number(f.consumption_per_piece_kg),
        })),
      ];
      next.production_checklist = [
        ...data.production_checklist.filter((c) => c.item_id !== id),
        {
          id: checklist.id || crypto.randomUUID(),
          item_id: itemId,
          ...Object.fromEntries(
            Object.values(checklistColumns).map((key) => [key, checklist[key] || null]),
          ),
        },
      ];
      const prior = data.item.find((item) => item.id === id);
      const item = next.item.find((item) => item.id === itemId);
      const change = (before, after) =>
        prior && String(before ?? '') !== String(after ?? '')
          ? (before ?? '—') + ' → ' + (after ?? '—')
          : after;
      const reviewRows = [
        ...pages.productionItems.header
          .filter(({ key }) => key !== 'image_attachment')
          .map((field) => {
            const describe = (value) =>
              field.type === 'select' && value
                ? (optionsFor(data, field.source).find(([key]) => key === value)?.[1] ?? value)
                : value;
            return [field.label, change(describe(prior?.[field.key]), describe(item[field.key]))];
          }),
        ...allocations.map((size) => [
          data.size_list.find(({ id }) => id === size.size_list_id)?.size ?? size.size_list_id,
          change(
            data.item_cut_ratio.find((row) => row.item_size_list_id === size.id)?.pieces,
            size.pieces,
          ),
        ]),
        ...oldSizes
          .filter((size) => !allocations.some(({ id }) => id === size.id))
          .map((size) => [
            'Remove size',
            data.size_list.find(({ id }) => id === size.size_list_id)?.size,
          ]),
        ...links.map((link) => [
          'Variant / part',
          [
            variants.find(({ id }) => id === link.variant_id)?.variant_name ?? link.variant_id,
            data.part_list.find(({ id }) => id === link.part_list_id)?.part,
          ]
            .filter(Boolean)
            .join(' · '),
        ]),
        ...variants.map((v) => [
          'Variant',
          change(data.variant.find((old) => old.id === v.id)?.variant_name, v.variant_name),
        ]),
        ...data.variant
          .filter((v) => v.item_id === id && !variants.some((n) => n.id === v.id))
          .map((v) => ['Remove variant', v.variant_name]),
        ...Object.entries(checklistColumns).map(([label, key]) => [
          label,
          change(
            data.production_checklist.find((row) => row.item_id === id)?.[key],
            checklist[key],
          ),
        ]),
      ];
      for (const f of requirements)
        reviewRows.push([
          'Fabric sub-part',
          [
            variants.find((v) => v.id === links.find((l) => l.id === f.variant_item_id)?.variant_id)
              ?.variant_name,
            data.part_list.find(
              (p) => p.id === links.find((l) => l.id === f.variant_item_id)?.part_list_id,
            )?.part,
            f.sub_part_name || 'Unnamed',
            fabricOptions.parts.find(([id]) => id === f.sub_part_list_id)?.[1] ||
              'Unspecified type',
            fabricOptions.fabrics.find(([id]) => id === f.fabric_type_id)?.[1],
            fabricOptions.labs.find(([id]) => id === f.lab_dip_id)?.[1] || 'No lab dip',
            `${f.consumption_per_piece_kg} kg / piece`,
            fabricOptions.statuses.find(([id]) => id === f.item_part_fabric_status_id)?.[1] ||
              'Automatic',
          ]
            .filter(Boolean)
            .join(' · '),
        ]);
      for (const f of (data.item_part_fabric || []).filter(
        (f) =>
          oldLinks.some((v) => v.id === f.variant_item_id) &&
          !requirements.some((r) => r.id === f.id),
      ))
        reviewRows.push(['Remove fabric sub-part', f.sub_part_name || f.id]);
      const files = attachments.prepare();
      reviewedFiles.current = files;
      review.prepare(
        next,
        [...reviewRows, ...files.rows],
        async (payload) => {
          await files.confirm(() => onSave(payload));
          if (files.rows.length) await onFilesSaved();
          onClose();
        },
        'Review production item',
      );
    } catch (cause) {
      setError(cause.message);
    }
  }
  function fabricRows(link) {
    return h(
      'section',
      null,
      h('h4', null, 'Fabric sub-parts'),
      h('p', null, 'Consumption in kg per piece. Fabric sub-parts do not create Jobs.'),
      requirements
        .filter((f) => f.variant_item_id === link.id)
        .map((f) =>
          h(
            'div',
            { key: f.id, className: 'fabric-line' },
            h(FabricRequirementFields, {
              prefix: `item-component-${f.id}`,
              row: f,
              options: fabricOptions,
              onChange: (row) =>
                setRequirements(requirements.map((r) => (r.id === f.id ? row : r))),
            }),
            h(
              'button',
              {
                type: 'button',
                onClick: () => setRequirements(requirements.filter((r) => r.id !== f.id)),
              },
              'Remove fabric sub-part',
            ),
          ),
        ),
      h(
        'button',
        {
          type: 'button',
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
        'Add fabric sub-part',
      ),
    );
  }
  return h(
    'dialog',
    {
      ref: dialog,
      className: 'fabric-dialog production-editor',
      onCancel: (event) => {
        if (busy) event.preventDefault();
        else onClose();
      },
    },
    h(
      'header',
      { className: 'editor-heading' },
      h('h2', null, review.pending ? 'Review item' : id ? 'Edit item' : 'Create item'),
      h('button', { type: 'button', disabled: busy, onClick: onClose }, 'Close'),
    ),
    h(
      ReviewForm,
      { review, onSubmit: submit },
      h(
        'section',
        null,
        h('h3', null, 'Item details'),
        h(
          'div',
          { className: 'fabric-fields' },
          pages.productionItems.header
            .filter((f) => f.key !== 'image_attachment')
            .map((f) =>
              f.type === 'select'
                ? h(
                    'span',
                    { key: f.key },
                    select(
                      f.label,
                      header[f.key],
                      optionsFor(data, f.source),
                      (value) => setHeader({ ...header, [f.key]: value }),
                      f.required !== false,
                    ),
                  )
                : h(
                    'label',
                    { key: f.key },
                    f.label,
                    h('input', {
                      'aria-label': f.label,
                      required: f.required !== false,
                      type: f.type === 'number' ? 'number' : 'text',
                      min: f.type === 'number' ? 0 : void 0,
                      step: f.type === 'number' ? 'any' : void 0,
                      value: header[f.key] ?? '',
                      onChange: (e) => setHeader({ ...header, [f.key]: e.target.value }),
                    }),
                  ),
            ),
        ),
        h(RecordAttachmentField, {
          attachments,
          client: fileClient,
          targetKey: 'itemImage',
          recordId: id,
          canWrite: canEditFiles,
        }),
      ),
      h(
        'section',
        null,
        h('h3', null, 'Size allocations'),
        sizes.map((s, i) =>
          h(
            'div',
            { className: 'fabric-fields', key: i },
            select(
              `Size ${i + 1}`,
              s.size_list_id,
              data.size_list.map((r) => [r.id, r.size]),
              (value) =>
                setSizes(sizes.map((r, n) => (n === i ? { ...r, size_list_id: value } : r))),
            ),
            h(
              'label',
              null,
              'Pieces',
              h('input', {
                'aria-label': `Pieces ${i + 1}`,
                type: 'number',
                min: '0',
                step: '1',
                required: true,
                value: s.pieces,
                onChange: (e) =>
                  setSizes(sizes.map((r, n) => (n === i ? { ...r, pieces: e.target.value } : r))),
              }),
            ),
            h(
              'button',
              { type: 'button', onClick: () => setSizes(sizes.filter((_, n) => n !== i)) },
              'Remove size',
            ),
          ),
        ),
        h(
          'button',
          { type: 'button', onClick: () => setSizes([...sizes, { size_list_id: '', pieces: '' }]) },
          'Add size',
        ),
      ),
      h(
        'section',
        null,
        h('h3', null, 'Item variants'),
        variants.map((v) =>
          h(
            'div',
            { className: 'fabric-fields', key: v.id },
            h(
              'label',
              null,
              'Variant name',
              h('input', {
                name: `variant-${v.id}`,
                required: true,
                value: v.variant_name,
                onChange: (e) =>
                  setVariants(
                    variants.map((row) =>
                      row.id === v.id ? { ...row, variant_name: e.target.value } : row,
                    ),
                  ),
              }),
            ),
            h(
              'button',
              {
                type: 'button',
                onClick: () => setSelectedVariant(v.id),
                'aria-pressed': selectedVariant === v.id,
              },
              'Open variant',
            ),
            h(
              'button',
              {
                type: 'button',
                onClick: () => {
                  if (links.some((l) => l.variant_id === v.id)) {
                    setError('Remove the variant’s parts and fabric sub-parts first.');
                    return;
                  }
                  setVariants(variants.filter((row) => row.id !== v.id));
                  if (selectedVariant === v.id) setSelectedVariant('');
                },
              },
              'Remove variant',
            ),
          ),
        ),
        h(
          'button',
          {
            type: 'button',
            onClick: () => {
              const v = { id: crypto.randomUUID(), variant_name: '', share_weight: 1 };
              setVariants([...variants, v]);
              setSelectedVariant(v.id);
            },
          },
          'Add variant',
        ),
        h(
          'h3',
          null,
          'Item Parts · ' +
            (variants.find((v) => v.id === selectedVariant)?.variant_name || 'Select a variant'),
        ),
        links.map(
          (l, i) =>
            l.variant_id === selectedVariant &&
            h(
              'div',
              { className: 'fabric-line', key: l.id },
              select(
                `Part ${i + 1}`,
                l.part_list_id,
                data.part_list.map((p) => [p.id, p.part]),
                (value) =>
                  setLinks(links.map((r, n) => (n === i ? { ...r, part_list_id: value } : r))),
                true,
                usedPart(l),
              ),
              h(
                'button',
                {
                  type: 'button',
                  disabled: usedPart(l),
                  onClick: () => {
                    if (requirements.some((f) => f.variant_item_id === l.id)) {
                      setError('Remove fabric sub-parts first.');
                      return;
                    }
                    setLinks(links.filter((_, n) => n !== i));
                  },
                },
                'Remove Item Part',
              ),
              fabricRows(l),
            ),
        ),
        h(
          'button',
          {
            type: 'button',
            disabled: !selectedVariant,
            onClick: () =>
              setLinks([
                ...links,
                { id: crypto.randomUUID(), variant_id: selectedVariant, part_list_id: '' },
              ]),
          },
          'Add Item Part',
        ),
      ),
      h(
        'section',
        null,
        h('h3', null, 'Production checklist'),
        h(
          'div',
          { className: 'fabric-fields' },
          Object.entries(checklistColumns).map(([label, key]) =>
            h(
              'span',
              { key },
              select(
                label,
                checklist[key],
                data.item_status_list.map((s) => [s.id, s.status]),
                (value) => setChecklist({ ...checklist, [key]: value }),
                false,
              ),
            ),
          ),
        ),
      ),
      error && h('p', { role: 'alert', className: 'form-error' }, error),
      h(
        'footer',
        { className: 'editor-actions' },
        h('button', { type: 'button', onClick: onClose }, 'Cancel'),
        h('button', { type: 'submit', className: 'primary', disabled: busy }, 'Review item'),
      ),
    ),
  );
}
