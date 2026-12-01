# Item migration production incident — 1 December 2026

## State reconciled read-only

GitHub `main` was `f0e1bd53739b6a210d69a2e187f6a43bcb1ac26f` (PR #96),
`dev` was `79561a3` (PR #95). [Run 46679869380](https://github.com/iamsudiptasaha/garments_erp/actions/runs/46679869380)
passed all verification jobs, then failed at statement 37 of
`20261129143925_item_exclusive_hierarchy.sql`. Accounts/Worker deployment and
production health verification were skipped. This investigation never reran it.

Production `kidvckaicclqvtlddeyz`, inspected approximately 15:48 UTC:

- Latest ledger entry: `20261129143835_bank_account_types`. None of the four
  pending Item versions is recorded.
- The live relation-type CHECK permits exactly `primary`, `detail`, `lookup`,
  `report_source`. Its two operation CHECKs, uniqueness, FKs and RLS remain intact.
- `productionItems → variant`: `lookup`, view only; timestamp 6 November.
  `productionDesigns → variant`: `primary`, view/create/edit, no delete; timestamp null.
- `variant.item_id`, new hierarchy guard functions, `item_produced_variant` and
  `sellable_product_price_costing` are absent. `item_part.parent_item_part_id`
  remains. No orphan/shared Variant, nonexclusive Part or parent-Part preflight
  conflicts were found. No activity-log entry was recorded during the failed step.

The failed file encloses all its SQL in explicit BEGIN/COMMIT. Its backfill,
DDL and catalogue UPDATE therefore rolled back together when the CHECK failed;
live schema/mappings and missing ledger corroborate this. Later files never ran.
There are no independent SQL statements outside that transaction in the file.
This is not a claim that unrelated users made no writes: no pre-incident full
data snapshot exists, and sequences can advance despite rollback. Do not reset
sequences, repair history or infer deleted business records from gaps.

## Root cause and smallest repair

Change only `relation_type='owned'` to `relation_type='detail'` at the Item Variant
mapping UPDATE. Preserve create/edit/delete ceilings and the following
`productionDesigns` read-only lookup UPDATE. No CHECK, RLS, role assignment, RPC
authorization or production/history lock changes.

The generator uses `detail` for writable subordinate tables. Runtime consumers
use screen permissions and operation ceilings; Item saves independently enforce
Item ownership, revisions and identity locks. No consumer requires `owned`.
The `productionDesigns` save path explicitly rejects edits to owned Variants.
The delete ceiling permits the already-approved removal of unused Variants,
not arbitrary deletion of production-linked records or the Item root.

CI already had the production CHECK, but seeded the catalogue **after** replay.
Both mapping UPDATEs matched zero rows. The unsupported value was never checked.
The checked-in generator/catalogue still describes the pre-hierarchy Variant
mappings; it is used as the legacy replay fixture, not reapplied to production.
Full generator regeneration currently also fails on missing `billingSummary`
definitions. Neither issue is hidden by regenerating unrelated catalogue data.

## Migration history

[Release policy](../secure-ci-setup.md#release-order-and-recovery) makes **applied**
migrations immutable and forbids reset/history repair. The existing local CLI
release test already exercises correcting a failed, unrecorded file then retrying.
A later migration alone cannot repair this incident: execution stops at the
earlier invalid file before reaching it.

This PR explicitly corrects the unapplied file in place, preserving its version
and order. Original SHA-256:
`95ea18460959e4f9e9c47a425d797d8ab4ad22de9a79bec3c2ead7b9e65c2131`;
corrected SHA-256:
`e77d611df8e159a3a99d3b77ef69f13b7ba0e53e0448bb801d204bd2333dab1b`.
The other three migration files are unchanged. The connected account lists only
this hosted project and no development branches. Prior local CI databases are
disposable, not silently upgraded. Any additional, unlisted persistent environment
must have its ledger checked before rollout; if already applied there, retain
that history and review environment-specific reconciliation rather than replaying
or relabelling it. No ledger has been edited.

## Verification and release boundary

- Seed catalogue metadata before the four files, explicitly reproducing inspected
  legacy mappings under the unchanged production CHECK.
- Clone the populated pre-Item database locally, retaining object ownership;
  include an existing Item/Variant/Part and a nonempty role permission fixture.
- Reintroduce `owned` in the disposable copy; require the exact CHECK failure,
  no pending ledger entries and unchanged Variant rows/catalogue.
- Apply all four actual files through pinned CLI in exact order; assert preserved
  IDs, `detail`/`lookup` ceilings, all unrelated mappings and role grants; repeat
  CLI push and require no changes. Repeating raw non-idempotent DDL is not supported.
- Retain full production, costing, receipt, historical pricing, permission,
  concurrency and rollback suites. Add real authenticated Chromium Item Creator
  add/rename/remove persistence checks preserving the original Variant ID.
- Run full repository quality, coherence, browser and isolated database CI.
  The PR/run supplies final results; a green PR is not deployment evidence.

**No production writes, migration application, merge, deployment or failed-run
retry are authorized by this repair PR.** User review/merge and explicit retry
authorization remain required. Recheck live ledger/current `main` before any
future Actions-only release.
