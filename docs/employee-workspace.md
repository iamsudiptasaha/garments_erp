# Employee / HR

The live Employee adapter and guarded database commands are released. Hosted business acceptance remains separate from release evidence. The document-type change below is pending review and deployment through GitHub Actions.

Employee owns its own fields only. The editor selects existing `contacts_id` and `contacts_emergency_id` records and their contact-purpose foreign keys. Contact names, phone/address details, bank accounts and bank supporting documents are maintained centrally in Contacts and its related screens. Employee commands cannot create, edit or delete those records. A read-only linked contact summary can be shown in the directory. Gender, blood group and employment type have separate, explicitly scoped reference-maintenance commands.

Employee saves retain generated codes, revision checks, contact links, private attachments, existing MFA/RBAC checks and automatic attribution to the logged-in operator. No extra verifier password is required for Employee saves. New employees are active and verified; editing preserves inactivity. Lifecycle state belongs to the linked `employee_status` record. Nested contact/bank payloads remain prohibited.

`employee_photo` and the two supporting-document upload fields already reference attachments and use the guarded Files workflow. Contact-bank documents remain owned by Contacts. This change does not alter those routes or controls.

## Supporting document types — 3 December 2026

The Add Employee Documents tab selects optional `supporting_document_type_id_1` and `supporting_document_type_id_2` values from the guarded Employee snapshot. Review shows the names; the save payload contains bigint IDs as strings. The existing Files controls still own `supporting_document_1_upload` and `supporting_document_2_upload`. Missing types block review with a reload message; an empty master leaves both optional selections available as Not set. Add and Edit Employee both select the nullable master FKs, preselect saved IDs and resolve current names from the master. Neither workflow exposes free-text document titles.

The Supporting Document Types page under Employee / HR reuses the existing reference Overview, Sheet, preference store and Review → Confirm editor. Employee View permits listing, Create permits adding, and Edit permits opening/editing the name. The guarded reference RPC enforces the same permissions, unique names and revision checks. IDs cannot be edited and no delete action is added. Renaming a master leaves employee and attachment associations unchanged.

Migration `20261203174759_employee_document_types.sql` creates the missing master and both nullable FKs. As explicitly approved, it seeds distinct nonblank historical title strings without trimming, case folding or fuzzy matching, then maps each document slot independently by exact equality. Null, empty and space-only titles remain unmapped and are retained verbatim in the legacy columns. Archived employees are included; their timestamps, lifecycle attribution and attachment IDs are preserved. Only the archive/operator/timestamp triggers are suspended for that transactional backfill and are restored before commit. The new create payload rejects arbitrary nonempty titles; the correction migration rejects legacy title keys on both create and edit.

Audit evidence: latest `dev` at `bb263de` and a read-only hosted metadata inspection on 3 December showed legacy text titles, existing attachment FKs, and no document-type master or new FK columns. The supplied `Fabric.drawio` misc page defines the two master links and unique `name`. The migration and portal must eventually release together through reviewed GitHub Actions. This change does not merge, deploy or apply hosted SQL.

Focused validation covers master loading, large IDs, review names, optional/invalid selections, exact historical backfill, archived-record preservation, permission/stale/duplicate denials, reference renaming and the existing authenticated Chromium attachment lifecycles. Modern Web Guidance informed native labelled selectors, keyboard checks and responsive grouping within the established ERP styles.

The existing catalogue generator currently fails on the unrelated missing `billingSummary` definition. Its Employee dependency list and the checked-in catalogue/registration SQL are updated narrowly; repairing the generator's other definitions is outside this change.

## Document-type correction

`20261203191924_employee_document_types_single_source.sql` makes the existing master authoritative for both create and edit. The dependency audit found the legacy titles in the historical baseline/migrations, migration fixtures, Employee model and save command; no other active screen reads them. Historical columns are retained verbatim, never updated by Employee saves and never used for type display. Existing linked IDs take precedence; only missing links with nonblank legacy titles are reconciled by exact equality, including archived records, preserving timestamps, status and attachment IDs. Blank titles remain optional. No tables, permissions or attachment save boundaries are added. Old clients submitting title keys receive Unsupported employee field and must reload. Master renames resolve through the snapshot without rewriting employees.
