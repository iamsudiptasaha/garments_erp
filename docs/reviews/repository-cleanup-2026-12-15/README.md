# Repository cleanup — 15 December 2026

Scope: cleanup before Inventory feature work, from current `dev` at `51fc581`. This record is review evidence, not release authorization. No Inventory development or hosted operation is part of this change.

## Removed

Seven `database/drafts/` files duplicate immutable migration SQL exactly after removing blank lines and whole-line comments. [The replacement map](removed-draft-copies.json) records each path, original SHA-256 and retained migration. Repository-wide reference checks found no executable consumer of these draft paths; database replay reads migrations. Historical audit inventories remain unchanged as dated evidence. Git history preserves the removed copies and their comments. No migration was removed or rewritten.

Pruned 16 invalid local worktree registrations, after confirming every recorded head is reachable from `dev`. Five directories were absent; eleven held only residual directory/cache contents with no `.git` file or non-dependency files. Registration pruning removes neither branches nor residual directory contents. Both actual working trees remain registered.

## Archived

The initial `docs/setup.md` claimed live adapters and deployment were future work and described the first repository upload. Those assumptions conflict with current architecture and CI. Its complete original text is retained in [the archive](../../archive/2026-10/setup.md), with a historical banner. Its original URL now links to current architecture, quality and release docs. The archive index and manifest include the move.

Before cleanup, a private ignored preservation bundle was created at `/Users/user/Documents/Work/Garments/cleanup-2026-12-15.local/`: binary staged/unstaged patches, the stash patch, status, per-file hashes and an archive of all 399 changed/untracked file states. It is local recovery material, not committed or uploaded. The original shared files were retained in place. The archive is additional preservation, not a substitute for retaining valid unfinished work.

## Retained

- Shared checkout: 94 tracked changes (including deletions), 305 untracked files, no staged changes. It remains on local `dev` at `d044cdd`, behind current remote `dev`. UI/attachment work, SQL additions, historical handovers, local review material and a substantial documentation reorganization are mixed together. No safe blanket redundancy conclusion follows from newer remote code; the [file inventory](inventory.json) records exact initial states. No reset, clean, stash application or bulk commit was used.
- One stash, `Approved Contact Purpose modal revisions`, retained because merged branch ancestry does not prove the stash changes are redundant.
- All local/remote branches retained. The inventory records ancestry against the audited dev head and actual remote existence. Twelve existing local topic branches and 26 remote `codex/` topic branches have no commits outside dev: eligible for later branch housekeeping, not proof all local state may be discarded. `origin/main` has 66 commits outside dev and is protected release history. Two missing remote React branches still have unique local tracking history and are retained. Other Dependabot histories and the 12 open dependency PRs remain untouched: #5, #6, #7, #8, #18, #19, #59, #60, #61, #64, #91 and #132 (verified via GitHub on the audit date).
- Distinct SQL drafts (`admin-rbac.sql`, `private-file-storage.sql`, `stock-receipt-order-item.sql`): historical or pending review, with an explicit draft index. In particular the Inventory receipt proposal remains unapproved; cleanup does not reconcile its schema.
- FortuneSheet/Univer/Tabulator, production prototypes and PR99 preview launcher: declared build/test inputs or explicit review references. Review screenshots and benchmarks remain evidence. No unreferenced runtime source was assumed safe to remove solely from static reachability; external RPCs and handlers require a separate retirement decision.
- Business source, migrations, deployment configurations, contracts and active module documentation are retained. The documentation index gains a link to this review. Existing business regression tests are unchanged.

## Required validator correction

The reporting documentation checker treated SQL paths removed from the index as new untracked files, then tried to read a missing file. It now reads extra working-file content only when that file exists; the Git diff still supplies removed SQL for reporting dependency detection. Real-Git regression coverage checks staged and committed unrelated draft deletion and continued documentation enforcement for reporting SQL deletion. Reporting runtime and catalogue behavior are unchanged.

## Ignore rules

Preservation bundles, Vim swap files, editor backups and patch conflict leftovers are ignored. Existing environment, dependency, build, coverage, log, database dump, CI runtime, Playwright and Wrangler rules remain intact. No broad exclusion hides source mockups or review evidence.

## Verification and next steps

Validation results are recorded in the cleanup PR. Full quality includes Knip unused-code analysis, duplicate detection, coherence, types, lint/format, domain tests and build; CI retains database replay, real authenticated workflows, security and browser gates. Runtime source and deployment manifests are unchanged. The retained historical RBAC draft header points to its canonical migration.

The cleanup branch must be reviewed before Inventory work begins. The shared checkout intentionally remains dirty; its unfinished work needs a separate, focused reconciliation against current dev. Branch deletion and disposition of distinct SQL proposals are deferred. No production deployment is requested.
