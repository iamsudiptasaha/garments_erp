# Item QR access

Permanent URLs use `/fabric.html?live=1&qrItem=<immutable item.id>` on `VITE_ERP_ORIGIN`, or the current ERP origin when unset. They are available in the existing read-only Item Viewer immediately after creation. The separate `qrItem` parameter preserves the Task Board’s existing `item` viewer route. Printing and QR image generation remain outside scope.

The only new screen is the Item landing page. View Item reuses `ProductionItemEditor` in view mode; Update Tasks reuses `PortalTaskBoard`, `ProductionStudio` and `TaskHandover`. The shared Update Tasks component lists every Part, disables unstarted Parts, and refreshes authoritative context after handover. Ordinary ERP navigation uses these same components and responsive styles. The shared handover review lists every Variant/size output and preserves the existing irreversible Item lock confirmation. Confirmation rejects any changed current Job, visit or structure revision; stale handovers cannot fall through to ordinary task edits.

## Approved session boundary

The user selected session binding: once registered for QR access, all production handovers in that Supabase session require today’s authentication and the authenticated employee, including ordinary ERP tabs sharing that session. Unbound ERP sessions retain their existing session lifetime and manual verifier behavior. Starting production is unavailable in a bound session. Roles and production permissions are unchanged; QR access does not grant permissions.

`garments_access.qr_session` holds only an Auth session foreign key and binding timestamp. This private RLS-enabled table has no browser read/write grants and cascades on Auth session removal. It is authorization state, not a QR or Item identity registry. Registration and handovers serialize on the Auth session row. Stale registration returns `ready=false` while preserving the binding, preventing rollback from accidentally unbinding an expired session.

Freshness is checked against the original `auth.sessions.created_at` date in `Asia/Kolkata`, together with the existing live session, password AMR, active employee/account and verified TOTP/AAL2 requirements. Refresh timestamps and JWT `iat` do not extend validity. Expiry is midnight IST. The existing sign-in page accepts `fresh=1` to collect password authentication again while preserving the same-origin Item return URL and existing MFA flow. Browser checks improve navigation; database guards enforce reads and submission independently.

The migration extends existing production permission checks and the entry of `garments_erp.move_production`. It rejects identity tampering, derives `verified_by` from the active account mapping, and otherwise leaves the atomic production engine intact. Assigned job worker, costs, historical movement evidence, concurrency checks and Item structure locks retain their existing meanings.

`erp_item_qr_workspace` requires a bound, fresh session and existing Item or Production view permission. It selects only the requested Item, children and related production records; shared lookup masters supply labels. Each landing action retains its independent permission. No hosted database or Auth changes are performed by local development. Release the migration and portal only through reviewed GitHub Actions.

## Verification

`database/tests/item-qr-access.sql` runs in the existing isolated database gate and rolls back its fixtures/date changes. It checks binding, expiry despite refresh, direct shared-RPC denial, server employee attribution and tampering, unstarted Parts, advance/rectification, duplicate/stale movement, permissions, inactive employees, disabled accounts and unbound ERP session behavior. Existing production quantity/concurrency and structure-lock suites remain authoritative. The real local Auth/Storage integration also binds a password/TOTP session, ages its original sign-in date, refreshes it through GoTrue and verifies that QR access and direct production commands remain expired while ordinary account security stays ready.

`fabric-poc/e2e/item-qr.spec.js` exercises the actual shared components with deterministic API fixtures at 320, 360, 390, 768 and 1440px. These browser fixtures verify UI/navigation behavior; database tests separately establish security enforcement. Desktop and mobile captures are in `review-artifacts/item-qr/`. Modern Web Guidance informed the responsive layouts, touch controls and labelled numeric entry. Real floor-worker usability and hosted end-to-end sign-in require acceptance after the authorized release.
