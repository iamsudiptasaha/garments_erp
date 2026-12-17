# Documentation index

Use current code, contracts and verified release evidence to interpret status. Older module documents sometimes preserve dated implementation sections; later dates and current contracts supersede preview-only claims. The archive is evidence, not instructions.

## Shared contracts

- [Repository policies](../AGENTS.md)
- [Architecture and data ownership](architecture.md)
- [ERP design system and Sheet contract](design-system.md)
- [Business formula register](../formulas.md)
- [Database/UI ownership contract](../database/contracts/ownership.json)
- [Quality and testing](code-quality.md)
- [Production CI/deployment](secure-ci-setup.md)
- [Reporting catalogue](../supabase-edge-function.md) and [gateway lifecycle/release](reporting-release.md)

## Modules and security

- [Fabric mapping](fabric-data-map.md), [live Fabric](live-fabric-connection.md), [edition groups](dyeing-edition-groups.md)
- [Colours](colours-ui.md) and [Lab Dip editions](lab-dip-editions.md)
- [Contacts](contacts-workspace.md) and [Employees](employee-workspace.md)
- [Session Monitor architecture, boundaries and acceptance](modules/session-monitor.md)
- [Account lifecycle](account-lifecycle-rollout.md), [Administration/RBAC](admin-rbac.md), [live user management](live-user-management.md)
- [Production](modules/production.md), [Item lock](item-structure-lock.md), [ERP/QR access](item-qr-access.md)
- [Files](modules/files.md); [historical file implementation and activation](file-storage.md) contains superseded preview sections
- [Raw material inventory](raw-material-inventory.md), [Transferable Materials](transferable-materials.md), [approved Inventory changes and acceptance](reviews/inventory-approved-2026-12-15/README.md)
- [Billing Transporters master and acceptance](reviews/transporters-master-2026-12-15/README.md)
- [Source module boundaries](../fabric-poc/src/): Billing, Finished Goods/costing, production documents and other implemented modules. No comprehensive current module acceptance is implied by this index.

- [Firstcry PO Validator](modules/firstcry-validator.md): shared browser engine, access, stateless lifecycle, limits and acceptance.

## Operations and history

- [Cloudflare hosting](cloudflare-workers.md), [mailer setup](gmail-worker-setup.md)
- [Runbooks](runbooks/) are scoped to their named release/workflow, not blanket deployment authorization.
- [Reviews](reviews/) preserve implementation/incident evidence at their stated dates. See the [15 December repository cleanup](reviews/repository-cleanup-2026-12-15/README.md) for retained unfinished work and branch/draft disposition.
- [Searchable archive index](archive/README.md) and [move/retention manifest](archive/manifest.json)

The baseline audit and catalogue inventories are merged into `dev`. Read [production readiness](production-readiness.md) for measured remediation status and remaining launch blockers; source changes in `dev` do not establish hosted remediation.
