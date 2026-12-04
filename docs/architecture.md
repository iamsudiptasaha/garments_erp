# ERP architecture

## Runtime and entrypoints

`fabric-poc/` contains React 18/Vite, predominantly JavaScript with selected TypeScript/TSX boundaries. `vite.config.js` declares actual HTML inputs. `/access.html` and `/fabric.html` share Supabase Auth identity/session, employee mapping and MFA. Item QR URLs identify an Item, never a user; they reuse the Item Viewer and Update Tasks. Normal permissions, active employee/account checks, session revocation and server validation apply to both entries. See [QR contract](item-qr-access.md).

Supabase Postgres is authoritative for business data. `garments_erp` owns business records; `garments_access` owns permission/account internals. Public wrappers and guarded internal commands provide the RPC boundary; browser-hidden controls are not authorization. Server operations retain audit actor identity, optimistic revision checks, transaction atomicity and explicit Review → Confirm. Private Storage attachments use the registered owner/slot and server-mediated file operations, not arbitrary bucket/path inputs.

Cloudflare Workers serves static production assets. Supabase Edge Functions provide account operations, private file handling and fixed read-only reporting. [Function lifecycle registry](../supabase/functions/deployments.json) distinguishes managed and unmanaged hosted endpoints; source deletion does not imply retirement. The [reporting catalogue](../supabase-edge-function.md) excludes operational endpoints.

## Module boundaries

Fabric purchasing/knitting/dyeing/receipts and Planner, Colours/Lab Dip, Contacts, Employees, Administration/Files, Items/Production, Challans/Worker Bills, raw-material stock/movements, Finished Goods/costing and Billing each keep domain rules, adapters and presentation in their established source directories. Do not rename working modules for visual consistency.

Contacts owns contact people, bank accounts and their documents; Employee links primary/emergency Contacts through foreign keys. Item owns Variants; Variant owns its flat Parts. Production belongs to Part, Jobs to Production/stage; shared completion eligibility, manufacturing locks and historical evidence must remain consistent. Detailed save/ownership boundaries are in [ownership.json](../database/contracts/ownership.json). Read [formulas.md](../formulas.md) before changing calculations.

Overview tables and protected worksheets project records. Business writes use reviewed forms, not direct Sheet cell editing. Persist presentation by stable record and account identity; sorting moves complete records. The [design system](design-system.md) governs UI, density, navigation and selection behavior.

## Local prototypes and test boundaries

FortuneSheet, Univer and Tabulator comparison inputs remain explicitly built/referenced. `production-prototype.html` is excluded from DEPLOY_BUILD but remains a local test/demo input. Browser storage in a preview is not production persistence. Static reachability cannot establish that externally callable RPCs/functions are unused.

Quality/Chromium tests include synthetic/mocked browser fixtures. Disposable Supabase CI separately validates actual Auth/TOTP, Storage bytes/access, browser persistence in selected workflows, schema constraints, role denial, transactions, concurrent updates and synthetic restore. Neither fixture tests nor schema coherence alone establish all-module acceptance or hosted backup recovery.

## Release and recovery

[ERP CI](secure-ci-setup.md) is the current release authority. A main-push release after successful gates applies pending immutable migration files, deploys managed functions, publishes the Worker and verifies its public release commit. Failed or partial deployment must preserve database compatibility. Use reviewed forward database fixes and application reverts retaining applied migration history. No local production CLI deployment, direct hosted SQL mutation or history rewrite is allowed.

Production backup, attachment-byte recovery, capacity, physical devices and manual business acceptance require explicit evidence. Historical checkpoints are preserved under [archive](archive/README.md) and do not describe current runtime capabilities.
