# Shared Item Parts and permanent structure lock

Implementation branch: `codex/shared-item-structure-lock`, based on `dev` commit `645226f`. UI direction approved in chat on 3 December 2026 before implementation; [review mockup](mockups/shared-item-lock.html). No hosted migration or deployment is performed by this work.

## Ownership and enforcement

`item` owns `variant` and `item_part`. Deferred server membership materialization retains existing association IDs and fills every Variant × Part pair. Fabric requirements remain independent under each `variant_item`; Jobs remain under the one Production per Part. Existing Variant × Part-type uniqueness implies one Part of each catalogue type per Item. No quantities are divided by `share_weight`, which remains 1.

`item.is_locked` is the single permanent structural lock. `structure_revision` changes on structural edits, including referenced catalogue design edits; it is not a consumption history or stock-accounting mechanism. The first movement into the stable `stage.locks_item_structure` boundary requires JSON boolean `confirm_structure_lock: true` and the reviewed `expected_structure_revision` string. The transaction locks the Item, verifies its revision, sets the lock and moves Production together. A stale or failed transition rolls back everything. Rectification retains the lock, and other Parts still enter Ready before progressing beyond it.

Field-specific guards compare actual old/new values, so existing complete-row RPCs may submit unchanged locked fields. Locked requirements cannot be inserted, deleted, replaced or reparented; consumption and manual supply status remain editable. Existing Item-size quantity values, prices and operational Job/checklist fields retain their permission and financial guards. Linked catalogue design, selected Lab Dip versions and design attachment identities cannot mutate indirectly. Approval progression remains in the existing review table/API. Catalogue design mutations require a fresh Read Committed transaction (the normal portal isolation); higher-isolation snapshots receive a retryable serialization error because their reference graph can predate a new locked Item. This restriction does not apply to estimate edits or operational approval progression.

Consumption remains only a current planning input. No revision-history table, order adjustment, material movement, commitment reallocation or costing rewrite is introduced. Existing planner reads continue using current estimates. Actual dyed-fabric consumption remains non-reconciliation stock-out grouped by Variant-Part association × fabric type; multiple Fabric Sub Parts sharing that type cannot be individually attributed. No allocation rule is invented.

Costing rates are summed only within the exact `variant_item_per_job` assignment and multiplied by that assignment's quantity before aggregation. Real bills retain their original assignments; rectification never copies bills. Immutable visits, receipts, finalized costing and price snapshots retain their existing identities. Completion and finished summaries use the common Variant × Part minimum per size. Size-only receipts and multi-item sellable recipes retain their existing workflows.

## Migration and rollout

The forward migration stops transactionally with Item/Part IDs when legacy Parts duplicate the same type or when filling missing membership would reinterpret production, stock, fabric commitments or a locked Item. It does not merge/delete protected identities, select an authoritative historical stage or fabricate missing quantities. Reconciliation conflicts require a separate explicit decision before rollout. Safe draft-only missing membership is generated without copying another Variant's fabric requirements. Existing Ready-or-later Job history permanently locks its Item even after rectification.

`test-shared-item-migration.sh` rehearses draft expansion, historical lock backfill, preserved Job/stock identities and rollback on conflicting exclusive Parts. The full database gate also covers security, transactions, concurrency and restore. SQL acceptance exercises the full-row estimate RPC, indirect design guards and permitted Lab Dip approval. Browser acceptance covers approved shared Parts, post-lock editing, strict first-Ready confirmation, cancellation and responsive layouts. Mock browser transport is separate from actual SQL/RPC/concurrency verification.

The ERP Files registry currently exposes Item image and Lab Dip swatch slots but no techpack document slot. The techpack-acquired checklist field remains operational. Introducing a new document slot is outside this change; existing design attachment mutation is guarded at the database record boundary.

## Verification recorded 3 December 2026

- `npm --prefix fabric-poc run quality`: PASS, including 182 unit tests and 18 coherence checks, typecheck, lint, formatting, unused/duplicate checks and build.
- `scripts/ci/test-database.sh`: PASS in the task-owned disposable PostgreSQL 17 container, including all forward migrations, populated release/conflict rehearsals, SQL contracts, RBAC/RLS, concurrent sessions and synthetic backup restore. Catalogue stale-snapshot tests cover Repeatable Read and Serializable; first-Ready/receipt races cover all three supported isolation levels.
- Full Chromium suite: 159 PASS, two existing skips; final focused Production suite: 27 PASS, including direct-at-Ready start confirmation. Approved Creator layout and irreversible confirmation checked at desktop and 390px phone widths. Planner permits only the reviewed estimate/status fields after locking.
- Supabase security advisors against the explicit localhost disposable database: no issues.
- CI policy unit tests: 12 PASS. Access catalogue, workflow policy and portability checks: PASS.
- Six effective hosted routine body hashes matched the audited `dev` definitions. Hosted migration ledger remained at `20261201193916`; hosted Items/Productions were empty. Inspection was read-only. No production writes, deployment or merge occurred.
