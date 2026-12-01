# Approved Item Creator integration

Baseline: `dev` commit `2502b39ff7b492248f4b8c587f216837e6a49b2e`, including PRs #93 and #94. Approved reference: `item-ui-review-2026-12-01/item-creator.html` (1 December 2026 revision). No schema, RPC, RLS, calculation, Task Board or downstream persistence changes.

## Audit and field/operation map

| Existing behavior / authoritative source | Approved interface / preservation |
| --- | --- |
| `pages.productionItems.header`: Style code, Brand, Story, Season, Product type, Description, Base price, Batch number | Same catalogue-driven fields, optionality and number input constraints in Item details. Image FK remains managed exclusively by Files. |
| `item_size_list` and `item_cut_ratio` | Vertical Size / Planned Pieces / Remove table. Stable draft keys, one appended row per Add Size; existing size and ratio identities retained by unchanged normalization. Whole safe nonnegative quantities and unique sizes remain validated. |
| Item-owned `variant` | Variant navigation and editable name in selected content. Names remain distinct/nonblank and share_weight remains 1. Empty Variants remain saveable; existing server eligibility rules remain authoritative. |
| `item_part` and `variant_item` | Expandable Part cards inside the selected Variant. Same Part master reusable in different Variants. Duplicate master choices excluded within one Variant; existing submit check and database unique constraint remain. Existing IDs and relationships remain unchanged. |
| `item_part_fabric.variant_item_id` | Zero, one or multiple Fabric Sub Parts within each Part card, independent Add action. No one-Part limitation; Sub Part master reused across cards. Shared `FabricRequirementFields` retains master, free name, fabric, Lab Dip, kg/piece and manual status fields. |
| `production_checklist`, five `checklistColumns` | Existing catalogue-backed statuses in the approved expandable shared checklist. |
| Private Item image | Actual `RecordAttachmentField` / `useRecordAttachments`, same registry target `itemImage`, permission, staging, file review, save receipt, retry and replacement/removal boundaries. No mockup file picker or parallel upload path. |
| Existing `ProductionItemEditor.submit` | Unchanged normalization and reviewed payload, `ReviewForm` / `useSaveReview`, repeated-confirmation guard, Back retains inputs, failed saves retain review. Discard draft restores initial editor state and clears staged image change. Close/Escape still dismiss the original native modal. |
| Production-linked Part | Existing job-count predicate disables changing/removing its Part identity. A Part with requirements cannot be removed before its requirements; a Variant with Parts cannot be removed. |
| Verified manufactured Item | Read-only structure and disabled Review; existing server triggers remain authoritative. |
| Create/edit entry points | Same live `ProductionItemEditor` from `fabric/app.js`, permission-controlled Overview/Sheet/Planner entry points. Frozen legacy local/demo editor is intentionally unchanged, as required by its ownership contract. |

## Integrity and downstream audit

The existing `productionCommands.saveSetup` computes differences against the loaded snapshot and calls `erp_save_production_setup`; no direct table writes or new persistence adapter were introduced. RPC root/child before-snapshot checks, temporary ID mapping, permission checks, ownership checks and transaction/deferred constraints remain unchanged.

`20261130060205_item_integrity_followup.sql` retains composite Part-type FK, deferred Variant × Part uniqueness, Item structure serialization and snapshot protections. The earlier hierarchy and Fabric migrations retain exclusive ownership, reusable masters, fabric consumption checks, Lab Dip Brand traceability, immutable manufactured/history/pricing records and Item Produced/costing eligibility. No historical snapshot is rebuilt by this UI.

Task Board projection/controls, QR handover links, Production/Jobs, Challans, Fabric Planner, Item Produced, costing, stock and reporting continue to consume the same records and IDs. Their code and database contracts are unchanged. The existing database CI suites cover actual authorization, transaction rollback, ownership, uniqueness, concurrent edits and immutable snapshots; synthetic browser transport is not evidence of database enforcement.

## Frozen visual integration

Creator CSS comes from the approved reference and is scoped under `.approved-item-editor`; no global theme or Board selectors changed. Native nonexclusive details/summary, labelled fields and semantic table follow Modern Web Guidance. The full-width native dialog retains the current ERP entry point while providing the approved page-like content width, spacing and responsive breakpoints.

Necessary integration differences: review-only navigation, sample roles and “Preview new Item” harness controls are omitted; real ERP permissions and create entry point supply those functions. The actual private Files control replaces the non-uploading mockup image placeholder, within Item details. Close/Escape remain available to return to the owning workspace. Sample names, quantities, status and row counts depend on saved data. Verified Items visibly disable mutation controls.

Desktop (1440px) and phone (390px) browser captures compare the size table, Variant navigation, Part cards and nested three-column / single-column Fabric fields with the approved screenshots. Screenshot-only styles expand the modal scrollport and neutralize the sticky footer for full-content capture; these styles are never shipped. Runtime checks separately verify no horizontal overflow and native keyboard expansion.

## Changed-file manifest

- `fabric-poc/src/production-task-board/item-editor.js`: retain state/submit, delegate presentation; draft discard.
- `fabric-poc/src/production-task-board/item-editor-view.js`: approved presentation using existing ERP components.
- `fabric-poc/src/production-task-board/item-editor.css`: scoped approved Creator styles.
- `fabric-poc/e2e/production-live.spec.js`: updated labels and targeted creation, ID preservation/reload, nesting, reused masters, removal, stale save, permission, lock and responsive/keyboard tests; synthetic save mapping.
- `fabric-poc/integration/attachment-browser.mjs`: update Item / Planner / attachment acceptance selectors to the replacement controls.
- `docs/reviews/item-creator-integration.md`: audit, mapping, differences and validation scope.
- `fabric-poc/package-lock.json`: only the transitive `cross-spawn` entry changes (7.0.6 → 7.1.2), resolving the critical audit failure discovered by CI; application dependency declarations are unchanged.

## Verification

Local full quality: coherence (18 tests), typecheck, lint, formatting, unused/duplicate checks, unit tests (173) and build. Local full Chromium suite: 143 passed, 2 intentionally skipped before final source-format-only conversion; the final focused browser rerun passed 16 tests. CI provides final-head database and full-suite results. Real private-Storage lifecycle and database authorization/concurrency checks run in the disposable GitHub Actions database job. Hosted schema/data were not modified or used for acceptance.

The first CI run identified the pre-existing critical cross-spawn advisory GHSA-ghv9-86vm-4v8m. A compatible transitive lock update removes that finding; no security gates are bypassed. The updated lock audits with zero vulnerabilities.

## Item image preview enhancement

Rechecked GitHub before this enhancement: dev `2502b39`, open/unmerged PR #95 head `1de5f03`, and successful ERP CI #287. The isolated PR worktree had no tracked edits; the unrelated main checkout is untouched.

Item's existing RecordAttachmentField now enables its existing opt-in local object-URL and authorized signed-URL previews. An additional opt-in native image dialog supplies zoom (100–400%), reset, Close and Escape with native focus return; aspect ratio is retained, and zoomed content scrolls inside the viewer. Other attachment slots keep their existing presentation. Object URLs are revoked on replacement/unmount; saved preview requests ignore stale results. Preview failure does not alter the saved attachment and the original View action remains available.

No new persistence or upload path: canWrite, route availability, validation, authorization, reviewed before-link, record receipt and retry all remain in the existing Files service. Selection, Undo, draft discard and dialog close do not upload/remove files. Failed replacement preserves the previous database link and bytes; only successful confirmation replaces the link.

Enhancement files: `src/files/record-attachments.js`, `src/files/styles.css`, `src/production-task-board/item-editor-view.js`, `e2e/production-live.spec.js`, `integration/attachment-browser.mjs` (all under fabric-poc), and this review document. No schema changes.

Verification: full local quality passed (18 coherence tests, 173 unit tests, typecheck, lint, formatting, unused/duplicate checks, build); full Chromium passed 144 tests with 2 intentional skips. Added browser checks for immediate local preview, no setup save on selection, zoom/reset, Escape closing only the viewer, focus return, Undo and phone fit. Disposable-database attachment acceptance additionally decodes selected/saved Item images, exercises the viewer before save and after reopen, checks undo retains the link, and injects a replacement upload failure before retry while asserting the saved link is unchanged. Existing acceptance verifies exact private Storage bytes and allowed/denied access. Final CI results are reported on the PR.
