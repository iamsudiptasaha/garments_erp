# PR #99 revised modal preview

Open http://127.0.0.1:18766/pr99-preview.html and choose a scenario. This loopback-only preview uses actual PR #99 components (base commit 4a4fc66), locally revised for the requested modal behavior. The modal design is approved for PR #99. No merge, deployment or production writes are authorized.

Restart if needed:

```sh
sh /private/tmp/garments-contact-purpose/review-artifacts/pr99-preview/launch.sh
```

From another checkout, install dependencies with `npm --prefix fabric-poc ci`, then run `sh review-artifacts/pr99-preview/launch.sh` from its root. The server stays running on port18766; stop its terminal with Ctrl-C.

## Review scenarios

- Full access: Supplier & employee network has 56 source role records, 57 relationship links and 55 unique Contacts. Atlas appears once in Contacts despite yarn/dyer/brand relationships. Employee EMP-001 has Meera Shah primary and Arjun Shah emergency; these are one role, two FK links and two Contacts. Next shows Contacts51–55.
- Future partner onboarding: zero roles/links/Contacts and disabled pagination.
- Supplier-only viewer: both purpose list and modal show54 authorized role records; modal has54 relationship links and53 unique Contacts. Purpose cannot be edited. Contact opens read-only. Hidden Brand/Employee roles do not contribute.
- Without Contacts access: count actions absent; direct modal URL denies access.

Click a purpose row to open its original editor. The count button opens Linked Records above the existing page. Search and presentation state of the underlying purpose table stay mounted. Click a Contact row or keyboard identity button to open the existing ContactEditor above the modal. Close/Escape affects only the topmost dialog. Back/Forward restores nested Contact context.

The modal and normal Contacts Overview call the same contactOverviewColumns factory, sourced from the existing miscellaneousPages/materialContacts catalogue. Both use actual OverviewTable row styling and controls; no Contact hyperlinks, copied table markup, toolbar or preference store. Modal preferences have a distinct stable key to avoid changing the general Contacts grid. Grouping is page-local. Counts follow authorization plus applied Contact search/AND filters.

## Simulated versus live behavior

The review launcher seeds synthetic browser-local data. Edits and preferences persist in this browser only. Permissions are the existing UI access-preview simulation, not live sessions. Search/filter/sort/page calculations use the sample adapter in this launcher. Live mode sends the same query to the existing erp_contact_purpose_contacts RPC with view=contacts; its SQL performs unique-Contact projection, search, AND filters, sorting and fixed50-Contact pagination before returning rows. That implementation was independently verified against disposable local PostgreSQL with authenticated-role/MFA claim fixtures, including denied roles. The authenticated acceptance workflow now covers the modal using real local Auth/MFA and PostgreSQL RPCs, separately from this browser-local launcher.

The preview-only VITE_PR99_PREVIEW flag retains synthetic Employee relationship fixtures; standard PR sample mode substitutes access-preview users. Files/mail/production integrations are not demonstrated. No production data is used.

## Tests performed

- Full synthetic Chromium suite on current dev:156 passed,2 intentional environment-dependent skips.
- Revised modal regressions:4 passed, covering purpose editor, keyboard count opening, Contact row and Back/Forward, nested Escape, retained purpose search, global search, paging, AND filters, grouping, multi-sort, saved columns and responsive bounds.
- Existing quality pipeline passed:coherence18, typecheck, lint, format, unused/duplicate checks, unit178, build.
- SQL regression transaction passed and rolled back:legacy relationship mode; unique Contacts projection; scope counts; server AND filters; ordered sorting;51 Contact page split50+1; supplier-only/missing-Contacts/anonymous denial; internal helper denied.
- Manual preview:56/57/55 full scope;54/54/53 restricted scope; Contact read-only restrictions; no count action without Contact permission; direct modal denial; nested table-control Escape; Contact Escape and Back/Forward; optional alias column/reordering/240px width saved across reload; no document overflow at1024/390; mobile Columns modal usable.
- Desktop/mobile screenshots:modal-desktop.jpg and modal-mobile.jpg. The authenticated acceptance screenshots are in ../contact-purpose/.

## Approval boundary

The user approved carrying this modal design into PR #99. Final merge approval remains required. No merge or deployment was performed.

## Latest acceptance and branch status

Authenticated local Chromium acceptance passed the revised modal, original purpose create/edit, nested Contact rows, Close/Escape/Back/Forward, server search/AND filters/sort/pagination, scoped totals, grouping, saved columns across reload/devices, account isolation, read-only Contact and matching restricted 54-role list/modal counts. Updated authenticated screenshots are in ../contact-purpose/.

PR #99 was externally merged into dev at eb62401 during the approved update task. The user approved a follow-up PR targeting dev. The original migration stays unchanged; 20261201193916_contact_purpose_contacts_modal.sql extends its existing RPC. Final merge approval remains required.
