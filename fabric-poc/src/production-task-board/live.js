import { productionContract } from './live-contract.js';
import { liveFileCommands } from '../files/live.js';
export const checklistColumns = {
  'FPT / GPT': 'fpt_gpt_status_id',
  'Photoshoot sample': 'photoshoot_sample_status_id',
  'Shipment sample': 'shipment_sample_status_id',
  'Techpack acquired': 'techpack_aqcuired_status_id',
  'Ordersheet acquired': 'ordersheet_acquired_status_id',
};
const employeeLabel = (e) => `${e.name || 'Employee'} (${e.employee_code || e.id})`;
export function productionTasks(data) {
  const rows = (t) => data[t] || [];
  const find = (t, id) => rows(t).find((r) => r.id === id);
  const stages = [...rows('stage')].sort((a, b) => a.sort_order - b.sort_order);
  return (data.production_records || [])
    .flatMap((record) => {
      const { production, item, item_part: part, jobs, movements, current_path: path } = record;
      const current = jobs.find((j) => j.latest);
      if (!current) return [];
      const stage = find('stage', current.stage_id);
      const status = (job) =>
        find(
          'item_status_list',
          record.statuses.find((s) => s.job_id === job.id)?.item_status_list_id,
        )?.status || 'Yet to start';
      const sizes = rows('item_size_list')
        .filter((s) => s.item_id === item.id)
        .sort(
          (a, b) =>
            (find('size_list', a.size_list_id)?.sort_order || 0) -
            (find('size_list', b.size_list_id)?.sort_order || 0),
        );
      const variants = rows('variant_item').filter((v) => v.item_part_id === part.id);
      const inputs = (job) =>
        variants.flatMap((v) =>
          sizes.map((size) => {
            const vj = rows('variant_item_per_job').find(
              (r) => r.job_id === job.id && r.variant_item_id === v.id,
            );
            const cell = rows('stage_pieces').find(
              (r) => r.variant_item_per_job_id === vj?.id && r.item_size_list_id === size.id,
            );
            return {
              variant: `${find('variant', v.variant_id)?.variant_name || 'Variant'} · ${v.id}`,
              size: find('size_list', size.size_list_id)?.size || size.id,
              variantItemId: v.id,
              itemSizeId: size.id,
              incoming: Number(cell?.pieces_stock_in || 0),
              output: '',
            };
          }),
        );
      const checklist = rows('production_checklist').find((c) => c.item_id === item.id);
      return [
        {
          id: part.id,
          productionId: production.id,
          revision: record.revision,
          itemId: item.id,
          itemPartId: part.id,
          name: `${item.product_description || item.style_code} · ${find('part_list', part.part_list_id)?.part || 'Part'}`,
          style: item.style_code,
          brand: find('brand_list', item.brand_id)?.brand || 'Unassigned',
          part: find('part_list', part.part_list_id)?.part || 'Part',
          stage: stage?.name || '',
          status: status(current),
          assignees: record.assignees.map((id) => employeeLabel(find('employee', id) || { id })),
          flags: record.flags.map((id) => find('flags_list', id)?.name || id),
          priority: 'Normal',
          due: current.due_date || '',
          progress:
            stages.length > 1 ? Math.round((stages.indexOf(stage) / (stages.length - 1)) * 100) : 0,
          pieces: sizes.reduce(
            (n, s) =>
              n +
              Number(rows('item_cut_ratio').find((r) => r.item_size_list_id === s.id)?.pieces || 0),
            0,
          ),
          worker:
            find('contacts', find('job_worker', current.job_worker_id)?.contacts_id)
              ?.company_name || 'In-house',
          currentJobId: current.id,
          path,
          visitId: movements.at(-1)?.id || '0',
          attempts: jobs.map((j) => ({
            id: j.id,
            stage: find('stage', j.stage_id)?.name || '',
            code: j.job_code,
            started: j.start_date || '',
            completed: j.complete_date,
            status: status(j),
          })),
          events: movements.map((m) => ({
            text: `${m.action} · ${find('employee', m.verified_by)?.name || 'Employee'}${m.reason ? ` · ${m.reason}` : ''}`,
            time: m.timestamp || '',
          })),
          stageOptions: stages.map((s) => s.name),
          stageTypes: Object.fromEntries(
            stages.map((s) => [s.name, find('stage_type', s.stage_type_id)?.name || 'Unassigned']),
          ),
          untrackedStages: stages.filter((s) => s.pp_stage || !s.track_pieces).map((s) => s.name),
          employeeNames: rows('employee')
            .filter((employee) => employee.is_active !== false)
            .map(employeeLabel),
          flagOptions: rows('flags_list').map((f) => f.name),
          statusOptions: rows('item_status_list').map((s) => s.status),
          pieceSchema: data._page ? undefined : inputs(current),
          jobInputs: data._page ? {} : Object.fromEntries(jobs.map((j) => [j.id, inputs(j)])),
          checklist: Object.fromEntries(
            Object.entries(checklistColumns).map(([label, key]) => [
              label,
              find('item_status_list', checklist?.[key])?.status || '',
            ]),
          ),
          imageAttachmentId: item.image_attachment || undefined,
          imageUrl: data.production_images?.[item.image_attachment],
        },
      ];
    })
    .concat(
      rows('item_part')
        .filter((part) => !rows('production').some((p) => p.item_part_id === part.id))
        .map((part) => {
          const item = find('item', part.item_id);
          const sizes = rows('item_size_list').filter((sz) => sz.item_id === part.item_id);
          const checklist = rows('production_checklist').find((c) => c.item_id === part.item_id);
          return {
            id: part.id,
            itemId: part.item_id,
            itemPartId: part.id,
            name: `${item?.product_description || item?.style_code} · ${find('part_list', part.part_list_id)?.part || 'Part'}`,
            style: item?.style_code || '',
            brand: find('brand_list', item?.brand_id)?.brand || 'Unassigned',
            part: find('part_list', part.part_list_id)?.part || 'Part',
            stage: 'Not started',
            status: 'Yet to start',
            assignees: [],
            flags: [],
            priority: 'Normal',
            due: '',
            progress: 0,
            pieces: sizes.reduce(
              (n, sz) =>
                n +
                Number(
                  rows('item_cut_ratio').find((cr) => cr.item_size_list_id === sz.id)?.pieces || 0,
                ),
              0,
            ),
            worker: 'Not assigned',
            currentJobId: '',
            path: [],
            visitId: '0',
            attempts: [],
            events: [],
            stageOptions: stages.map((stage) => stage.name),
            stageTypes: Object.fromEntries(
              stages.map((stage) => [
                stage.name,
                find('stage_type', stage.stage_type_id)?.name || 'Unassigned',
              ]),
            ),
            untrackedStages: [],
            employeeNames: [],
            flagOptions: [],
            statusOptions: [],
            pieceSchema: [],
            jobInputs: {},
            checklist: Object.fromEntries(
              Object.entries(checklistColumns).map(([label, key]) => [
                label,
                find('item_status_list', checklist?.[key])?.status || '',
              ]),
            ),
            imageAttachmentId: item?.image_attachment || undefined,
            imageUrl: data.production_images?.[item?.image_attachment],
          };
        }),
    )
    .map((task) => {
      const item = find('item', task.itemId);
      const links = rows('variant_item').filter((vi) => vi.item_part_id === task.itemPartId);
      const variantNames = links.map(
        (vi) => find('variant', vi.variant_id)?.variant_name || 'Variant',
      );
      const sizes = rows('item_size_list').filter((sz) => sz.item_id === task.itemId);
      return {
        ...task,
        structureLocked: !!item?.is_locked,
        structureRevision: item?.structure_revision,
        structureLockStage: stages.find((s) => s.locks_item_structure)?.name,
        variantQuantities: task.untrackedStages?.includes(task.stage)
          ? `Untracked stage · ${variantNames.join(' · ')}`
          : `${task.currentJobId ? 'Stock in' : 'Planned per Variant'} · ${links
              .map((vi, index) => {
                const cells = (task.pieceSchema || []).filter(
                  (cell) => cell.variantItemId === vi.id,
                );
                const quantities = task.currentJobId
                  ? cells.map((cell) => `${cell.size} ${cell.incoming}`)
                  : sizes.map(
                      (size) =>
                        `${find('size_list', size.size_list_id)?.size || 'Size'} ${rows('item_cut_ratio').find((ratio) => ratio.item_size_list_id === size.id)?.pieces ?? '—'}`,
                    );
                return `${variantNames[index]}: ${quantities.join(' / ') || '—'}`;
              })
              .join(' · ')}`,
        itemReference: [
          ['Item style', item?.style_code || '—'],
          ['Variants', variantNames.join(' · ') || '—'],
          ['Item Part', task.part],
          ['Season', item?.season || '—'],
          ['Batch number', item?.batch_number || '—'],
          [
            'Sizes / planned pieces',
            sizes
              .map(
                (sz) =>
                  `${find('size_list', sz.size_list_id)?.size || 'Size'}: ${rows('item_cut_ratio').find((cr) => cr.item_size_list_id === sz.id)?.pieces ?? '—'}`,
              )
              .join(' · '),
          ],
        ],
        fabricDetails: rows('item_part_fabric')
          .filter((f) => links.some((link) => link.id === f.variant_item_id))
          .map((f) => {
            const lab = find('lab_dip', f.lab_dip_id);
            const mapping = find('color_map_by_brand', lab?.color_map_by_brand_id);
            const colour = find('color_map', mapping?.color_map_id);
            return [
              find('variant', links.find((link) => link.id === f.variant_item_id)?.variant_id)
                ?.variant_name,
              f.sub_part_name ||
                find('sub_part_list', f.sub_part_list_id)?.part ||
                'Fabric sub-part',
              find('fabric_type', f.fabric_type_id)?.name || 'Fabric',
              lab ? `${colour?.name || 'Colour'} · Edition ${lab.edition}` : 'No Lab Dip edition',
              `${f.consumption_per_piece_kg} kg/piece`,
            ].join(' · ');
          }),
      };
    })
    .sort((a, b) =>
      data._page ? data._page.partIds.indexOf(a.id) - data._page.partIds.indexOf(b.id) : 0,
    );
}
export function productionChanges(before, after, resource) {
  return Object.entries(productionContract[resource] || {}).flatMap(([table, fields]) => {
    const old = new Map((before[table] || []).map((r) => [r.id, r]));
    const current = new Map((after[table] || []).map((r) => [r.id, r]));
    const values = (row) =>
      Object.fromEntries(fields.filter((k) => Object.hasOwn(row, k)).map((k) => [k, row[k]]));
    return [
      ...[...current.values()]
        .filter(
          (r) =>
            !old.has(r.id) || JSON.stringify(values(r)) !== JSON.stringify(values(old.get(r.id))),
        )
        .map((r) => ({ table, id: r.id, before: old.get(r.id) || null, values: values(r) })),
      ...[...old.values()]
        .filter((r) => !current.has(r.id))
        .map((r) => ({ table, id: r.id, before: r, values: null })),
    ];
  });
}
// Shared lookup projections must not erase labels already authorised by another module.
export function mergeProductionSnapshot(base, snapshot) {
  const merged = { ...base, ...snapshot };
  if (snapshot._record) {
    for (const [table, rows] of Object.entries(snapshot)) {
      if (!Array.isArray(rows) || table.startsWith('_')) continue;
      const key = (row) =>
        table === 'fabric_plan_dyeing_link'
          ? `${row.item_part_fabric_id}:${row.dyeing_program_item_id}`
          : table === 'production_records'
            ? row.production.id
            : row.id;
      const removed = new Set(
        (snapshot._removed || []).filter((entry) => entry.table === table).map((entry) => entry.id),
      );
      const records = new Map(
        (base[table] || []).filter((row) => !removed.has(key(row))).map((row) => [key(row), row]),
      );
      for (const row of rows) records.set(key(row), row);
      merged[table] = [...records.values()];
    }
    delete merged._record;
    delete merged._removed;
  }
  for (const table of ['contacts', 'attachments']) {
    const rows = new Map((base[table] || []).map((r) => [r.id, r]));
    for (const row of snapshot[table] || []) rows.set(row.id, { ...rows.get(row.id), ...row });
    merged[table] = [...rows.values()];
  }
  return merged;
}
export function productionCommands(client, { itemId, productionId, partId } = {}) {
  const scope = {
    ...(productionId ? { p_production: productionId } : {}),
    ...(partId ? { p_part: partId } : {}),
  };
  let query = { ...scope };
  const pending = new Map();
  async function rpc(name, args = {}) {
    const { data, error } = await client.rpc(name, args);
    if (error) throw Object.assign(Error(error.message), { code: error.code });
    if (data?._live) {
      for (const rows of Object.values(data))
        if (Array.isArray(rows))
          for (const row of rows)
            for (const [key, value] of Object.entries(row || {}))
              if (
                (key === 'id' || key.endsWith('_id')) &&
                value != null &&
                typeof value !== 'string'
              )
                throw Error(`Unsafe Production identifier: ${key}`);
    }
    return data;
  }
  const load = () =>
    itemId ? rpc('erp_item_qr_workspace', { p_item: itemId }) : rpc('erp_production_page', query);
  async function command(name, args) {
    const key = JSON.stringify([name, args]);
    const session = client.auth ? await client.auth.getSession() : null;
    const actor = session?.data?.session?.user?.id;
    const hash = [
      ...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))),
    ]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
    const storageKey = actor ? `erp.production.pending.${actor}.${hash}` : null;
    let stored;
    try {
      stored = storageKey && JSON.parse(sessionStorage.getItem(storageKey) || 'null')?.id;
    } catch {
      /* In-memory retry remains available. */
    }
    const id = pending.get(key) || stored || crypto.randomUUID();
    pending.set(key, id);
    try {
      if (storageKey)
        sessionStorage.setItem(storageKey, JSON.stringify({ id, command: name, args }));
    } catch {
      /* Storage may be disabled. */
    }
    const clear = () => {
      pending.delete(key);
      try {
        if (storageKey) sessionStorage.removeItem(storageKey);
      } catch {
        /* No storage. */
      }
    };
    try {
      const result = await rpc('erp_production_command', {
        p_request: id,
        p_command: name,
        p_args: args,
      });
      clear();
      return result;
    } catch (error) {
      if (/^[0-9A-Z]{5}$/.test(error.code || '') && !['PGRST', '57014'].includes(error.code)) {
        clear();
        throw error;
      }
      try {
        const status = await rpc('erp_production_request_status', { p_request: id });
        if (status.status === 'committed') {
          clear();
          return status.response;
        }
      } catch {
        /* Retain the request identity for safe retry. */
      }
      error.requestId = id;
      error.message += ` Submission outcome is uncertain (request ${id}). Retry the same reviewed values to check or complete this request safely.`;
      throw error;
    }
  }
  const mergeRecord = (base, snapshot) => {
    const merged = { ...base };
    for (const [table, rows] of Object.entries(snapshot)) {
      if (!Array.isArray(rows)) continue;
      const map = new Map(
        (base[table] || []).map((row) => [
          table === 'production_records' ? row.production.id : row.id,
          row,
        ]),
      );
      for (const row of rows)
        map.set(table === 'production_records' ? row.production.id : row.id, row);
      merged[table] = [...map.values()];
    }
    return merged;
  };
  return {
    load,
    async outstanding() {
      const session = await client.auth.getSession();
      const prefix = `erp.production.pending.${session.data.session?.user?.id}.`;
      try {
        return Object.keys(sessionStorage)
          .filter((key) => key.startsWith(prefix))
          .map((key) => ({ ...JSON.parse(sessionStorage.getItem(key)), key }));
      } catch {
        return [];
      }
    },
    async reconcile(request, retry = false) {
      const status = await rpc('erp_production_request_status', { p_request: request.id });
      if (status.status === 'committed') {
        try {
          sessionStorage.removeItem(request.key);
        } catch {
          /* No storage. */
        }
        return status;
      }
      if (!retry) return status;
      const response = await rpc('erp_production_command', {
        p_request: request.id,
        p_command: request.command,
        p_args: request.args,
      });
      try {
        sessionStorage.removeItem(request.key);
      } catch {
        /* No storage. */
      }
      return { status: 'committed', response };
    },
    setup: (args) => rpc('erp_production_setup_page', args),
    itemChoices: () => rpc('erp_production_item_choices'),
    searchStarts: (search) =>
      rpc('erp_production_page', {
        p_search: search,
        p_filters: [{ field: 'stage', operator: 'is', value: 'Not started' }],
      }),
    item: (id) => rpc('erp_item_qr_workspace', { p_item: id }),
    page: (next) => {
      query = { ...next, ...scope };
      return load();
    },
    async part(data, id, onSnapshot) {
      const snapshot = await rpc('erp_production_part_details', { p_part: id });
      await onSnapshot?.(snapshot);
      const task = productionTasks({ ...data, ...snapshot, _page: null }).find(
        (row) => row.id === id,
      );
      if (!task) throw Error('Item Part is no longer available.');
      return { ...task, details: snapshot.details };
    },
    async image(id) {
      const result = await liveFileCommands(client).store([]).open({ id });
      return URL.createObjectURL(result);
    },
    async saveSetup({ resource, before, after, id }) {
      const table = Object.keys(productionContract[resource])[0];
      const previous = (before[table] || []).find((r) => r.id === id);
      const root =
        previous ||
        (after[table] || []).find((r) => !(before[table] || []).some((p) => p.id === r.id));
      if (!root) throw Error('Reload and reopen this record.');
      const changes = productionChanges(before, after, resource);
      return changes.length
        ? rpc('erp_save_production_setup', {
            p_resource: resource,
            p_root: { table, id: root.id, before: previous || null },
            p_action: previous ? 'edit' : 'create',
            p_changes: changes,
          })
        : Promise.resolve(before);
    },
    async start(data, part, employee, lock) {
      const stage = [...data.stage].sort((a, b) => a.sort_order - b.sort_order)[0];
      const snapshot = await command('move', {
        p_payload: {
          action: 'start',
          item_part_id: part,
          to_stage_id: stage.id,
          verified_by: employee,
          ...(lock?.confirm_structure_lock === true
            ? {
                confirm_structure_lock: true,
                expected_structure_revision: lock.expected_structure_revision,
              }
            : {}),
          pieces: [],
        },
        p_proof: null,
      });
      return mergeRecord(data, snapshot);
    },
    async saveTask(data, before, after) {
      const record = data.production_records.find((r) => r.production.id === before.productionId);
      if (!record)
        throw Error('Production has not started. Use Start production for this Item Part.');
      const handover = after.handovers?.at(-1);
      if (handover && handover.visit !== before.visitId)
        throw Error('Current visit changed. Reload before handing over.');
      if (handover && handover.visit === before.visitId) {
        const target = data.stage.find((s) => s.name === handover.destination);
        const source = data.stage.find((s) => s.name === before.stage);
        const rectify = target.sort_order < source.sort_order;
        const employee = data.employee.find((e) => employeeLabel(e) === handover.employee);
        const targetJob = record.jobs.find(
          (j) => j.stage_id === target.id && before.path.includes(j.id),
        );
        const snapshot = await command('move', {
          p_payload: {
            action: rectify ? 'rectify' : 'advance',
            production_id: before.productionId,
            from_job_id: before.currentJobId,
            ...(rectify
              ? { to_job_id: targetJob?.id, reason: after.rectifyReason || '' }
              : { to_stage_id: target.id }),
            verified_by: employee?.id,
            expected_transition_id: before.visitId,
            ...(handover.confirmStructureLock
              ? {
                  confirm_structure_lock: true,
                  expected_structure_revision: before.structureRevision,
                }
              : {}),
            pieces: handover.pieces.map((p) => ({
              variant_item_id: p.variantItemId,
              item_size_list_id: p.itemSizeId,
              pieces_stock_out: Number(p.output),
            })),
          },
          p_proof: null,
        });
        return mergeRecord(data, snapshot);
      }
      if (after.priority !== before.priority)
        throw Error('Priority is unavailable in the live database.');
      const idFor = (table, label, field) =>
        data[table].find((r) => r[field] === label)?.id || null;
      const boardOnly = Object.keys(after).every(
        (key) =>
          ['assignees', 'flags', 'details', 'resolveImage'].includes(key) ||
          JSON.stringify(after[key]) === JSON.stringify(before[key]),
      );
      if (boardOnly) {
        const snapshot = await command('board', {
          p_id: before.productionId,
          p_expected: record.revision,
          p_assignees: after.assignees.map((label) => {
            const employee = data.employee.find((row) => employeeLabel(row) === label);
            if (!employee) throw Error('Reload employee choices.');
            return employee.id;
          }),
          p_flags: after.flags.map((label) => {
            const flag = data.flags_list.find((row) => row.name === label);
            if (!flag) throw Error('Reload flag choices.');
            return flag.id;
          }),
        });
        return mergeRecord(data, snapshot);
      }
      const snapshot = await command('task', {
        p_id: before.productionId,
        p_expected: record.revision,
        p_job: before.currentJobId,
        p_status: idFor('item_status_list', after.status, 'status'),
        p_due: after.due || null,
        p_assignees: after.assignees.map((label) => {
          const e = data.employee.find((r) => employeeLabel(r) === label);
          if (!e) throw Error('Reload employee choices.');
          return e.id;
        }),
        p_flags: after.flags.map((f) => idFor('flags_list', f, 'name')),
        p_checklist: Object.fromEntries(
          Object.entries(checklistColumns).map(([label, key]) => [
            key,
            idFor('item_status_list', after.checklist?.[label], 'status'),
          ]),
        ),
        p_expected_checklist:
          data.production_checklist.find((c) => c.item_id === before.itemId) || null,
      });
      return mergeRecord(data, snapshot);
    },
  };
}
