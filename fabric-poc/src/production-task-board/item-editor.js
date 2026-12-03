import { getAccessClient } from '../access/client.js';
import { useRecordAttachments } from '../files/record-attachments.js';
import { ItemEditorView } from './item-editor-view.js';
import './item-editor.css';
import { useSaveReview } from '../fabric/save-review.js';
import React, { useEffect, useRef, useState } from 'react';
import { pages } from '../fabric/catalog.js';
import { documentFor, saveDocument, optionsFor } from '../fabric/domain.js';
import { checklistColumns } from './live.js';
const h = React.createElement;
// Item-owned children use the existing transactional setup command; images keep their Files boundary.
export function ProductionItemEditor({
  data,
  id,
  onSave,
  onClose,
  canEditFiles,
  onFilesSaved,
  readOnly = false,
  returnLabel,
}) {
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
  const [partRows, setPartRows] = useState(() => data.item_part.filter((p) => p.item_id === id));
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
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  const initial = useRef(null);
  if (!initial.current)
    initial.current = structuredClone({
      header,
      sizes,
      partRows,
      links,
      variants,
      requirements,
      checklist,
    });
  function discard() {
    if (review.busy || reviewedFiles.current?.saved) return;
    const draft = structuredClone(initial.current);
    setHeader(draft.header);
    setSizes(draft.sizes);
    setLinks(draft.links);
    setPartRows(draft.partRows);
    setVariants(draft.variants);
    setRequirements(draft.requirements);
    setChecklist(draft.checklist);
    setSelectedVariant(draft.variants[0]?.id || '');
    setError('');
    attachments.change('itemImage', null);
  }
  const usedPart = (link) =>
    (data.production_job_counts || []).some(
      (row) => row.item_part_id === link.item_part_id && Number(row.jobs) > 0,
    );
  function submit(e) {
    e.preventDefault();
    if (readOnly) return;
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
      const existingItem = data.item.find((item) => item.id === id);
      let next;
      if (existingItem?.is_locked) {
        // Preserve locked legacy values exactly, including null design fields.
        // Only the permitted price field goes through header normalization.
        const price =
          header.base_price == null || String(header.base_price).trim() === ''
            ? null
            : Number(header.base_price);
        if (price !== null && (!Number.isFinite(price) || price < 0))
          throw Error('Enter a non-negative base price.');
        next = structuredClone(data);
        next.item = next.item.map((item) =>
          item.id === id ? { ...item, base_price: price } : item,
        );
      } else next = saveDocument(data, 'productionItems', { header, lines: [] });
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
          variant_name: existingItem?.is_locked
            ? data.variant.find((old) => old.id === v.id).variant_name
            : v.variant_name.trim(),
          share_weight: 1,
        })),
      ];
      const parts = partRows.map((part) => ({ ...part, item_id: itemId }));
      if (new Set(parts.map((part) => part.part_list_id)).size !== parts.length)
        throw Error('Select each Item Part type once.');
      if (parts.some((part) => !data.part_list.some((type) => type.id === part.part_list_id)))
        throw Error('Choose a catalogue type for every shared Item Part.');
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
        ...links.map((l) => {
          const part = parts.find((p) => p.id === l.item_part_id);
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
  return h(ItemEditorView, {
    readOnly,
    returnLabel,
    dialog,
    data,
    id,
    header,
    setHeader,
    sizes,
    setSizes,
    links,
    setLinks,
    itemParts: partRows,
    setItemParts: setPartRows,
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
  });
}
