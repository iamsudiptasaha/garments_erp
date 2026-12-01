# Task Board V5 implementation

Implements the approved eight independent Overview disclosures in the existing drawer, retaining Overview, Job history, Activity and handover/rectification. No separate viewer or Task Board is introduced. Modern Web Guidance informed native disclosures, keyboard interaction and focus restoration; the ERP design reference controls all styling.

## Ownership and authorization

Assigned Employees and Flags belong to Production (`job_assignees.production_id` and `task_board_data_flag` through its board), not Job worker or the verifying employee. The existing `erp_save_production_board` is the immediate-save boundary: both complete arrays, current Production revision, Production row lock, active employees, maximum 100 and existing `productionJobs.edit`. Requests are serialized, optimistic state rolls back on error, and authoritative reads precede retry. An unconfirmed transport outcome is labelled accordingly. A failed refresh blocks further chip edits until reload. No new write grant, RLS policy, editor for Employee/Flag masters or review bypass for other forms. The design reference records the user's approved exception for these two chip controls.

The source audit found no separate read-only Item Viewer. The user approved extending the existing `ProductionItemEditor`: its genuine read mode presents records without disabled editing inputs, review, save or upload handlers. Existing edit mode and Review/Confirm remain unchanged. `productionItems.view` controls entry; edit permission independently selects edit mode. Style Code uses a real stable-ID URL and shared `followWorkspaceLink` navigation. The Board remains mounted; Item is a record parameter, rather than a second workspace. Back/Forward restores the same drawer, filters, search, grouping, sorting and scroll. Related Item Parts use stable IDs with readable part catalogue labels.

Job status, due date and Item checklist edits in the drawer stage in per-Part drafts and reuse the exported `useSaveReview`/`ReviewForm` before the existing atomic task-edit RPC. Review shows prior/proposed values, the owning Item/Job and shared-checklist scope. Back and failed saves retain inputs; Discard clears the draft. Drafts are bound to the original Job/visit and cannot silently apply to a replacement/reopened visit. Stage changes require reviewing or discarding those drafts first; the handover/rectification commands and forms are unchanged. This does not introduce a new Job/checklist write boundary.

## Read contract and history

`erp_production_part_details(p_part)` is a narrowly scoped, authenticated `productionJobs.view` read using the existing guarded-definer pattern, empty search path and revoked PUBLIC/anon execution. It returns one Part's current Production/quantity rows plus the complete owning Item hierarchy, independently of Board filters. Reference lists are reused from the existing workspace; the hierarchy read does not load another full Board. No direct table/view grants are added.

Fabric requirements retain `item_part_fabric.id`, through `variant_item.item_part_id`. Lab Dip is `item_part_fabric.lab_dip_id`; the authorized projection reads the existing `view_item_part_fabric_labdip_status` by `item_part_fabric_id`. It retains edition/latest version/derived status, no selection, no version, no review and redo semantics. Shared editions never combine requirements. Historical `variant_item.lab_dip_id` is not used.

The additive migration captures stock-in on each new immutable outgoing transition in the same transaction as existing submitted stock-out. It does not change the movement RPC, quantity rules, Job identity, rectification or costing. Legacy snapshots remain NULL; a mutable Job row cannot establish an earlier visit's stock-in. History selects individual visits, shows Planned / Stock In / Stock Out and displays uncleared/unrecorded values as 0 while preserving null internally. Overview shows stock-out only, one column per reached configured stage in production sequence. It uses the latest visit, explicitly labelled, never sums revisits. Initialized current Job output is uncleared, not a recorded zero. Historical visits remain selectable after rectification.

The forward-only `20261201191612_production_detail_snapshot_ids.sql` correction normalizes nested historical JSON IDs to text before browser decoding, including legacy numeric IDs beyond JavaScript's safe integer range. The regression uses `9007199254740997`, fails against the earlier projection, and passes after the correction. Quantity values and stored movement history are unchanged.

All previously applied migrations are unchanged. The earlier four-file Item incident rehearsal remains scoped to those four files; the normal full replay includes the new later migration.

## Verification

The test files cover projection/null/zero semantics, narrow RPC payloads, stale edits, rollback, actual concurrent chip replacement, per-visit stock-in/output snapshots, rectification, complete hierarchy, requirement-level Lab Dip cases and default-deny permissions. Chromium exercises desktop/tablet/phone, actual touch, keyboard, native disclosure independence, same-drawer tiles, Item read mode, Back/Forward, denied entry and Board presentation restoration. Existing production, costing, Item, attachment and workspace regressions remain required by the unchanged CI gates.

No production SQL, deployment or release workflow is run by this implementation. The new database contract is pending release through the existing reviewed main-branch Actions pipeline. Existing historical stock-in that was never captured cannot be recovered by this change; its unknown state is deliberately preserved.

The final CI security gate detected the existing `minimatch@11.0.1` override under newly published [GHSA-cf2h-pxjq-68xw](https://github.com/advisories/GHSA-cf2h-pxjq-68xw). The narrow repair pins the documented patched `11.0.7` and its required `@isaacs/nonrecursive-glob-match@1.1.0` lock entry. The Node 22 requirement remains satisfied; npm audit thresholds, security jobs and release gates are unchanged.
