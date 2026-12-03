# Item QR access

Permanent URLs use `/fabric.html?live=1&qrItem=<immutable item.id>` on `VITE_ERP_ORIGIN`, or the current ERP origin when unset. They are available in the existing read-only Item Viewer immediately after creation. The separate `qrItem` parameter preserves the Task Board's existing `item` viewer route. URLs contain only Item identity, never user identity or credentials. Printing and QR image generation remain outside scope.

## Shared ERP authentication

QR and ordinary ERP entry use the same `getAccessClient()` Supabase Auth client, persisted browser session, identity and `garments_access.app_user` employee mapping. `WorkspaceGate` restores the session and checks the existing account/MFA and activation rules before loading business records. An authenticated scan opens the existing Item Viewer immediately. Otherwise, the existing ERP sign-in page retains the same-origin Item URL and returns to it after password/MFA completion. No cross-browser session sharing is required.

Both entry points follow existing Supabase refresh, expiry and logout behavior. There is no QR session binding, midnight cutoff, fresh-password parameter, QR role or separate authorization registry. Scanning does not change the session's permissions or restrict other ERP tabs. Global Auth settings are unchanged. The follow-up migration removes the previous QR session table, registration endpoint and inserted guards while preserving migration history.

## Existing permissions and attribution

`erp_item_qr_workspace` requires the ordinary ready ERP session and existing Item or Production view permission. It reads only the selected Item and its production graph, with shared lookup masters for labels. Production records and active employee verifier choices require Production view permission. Each UI action retains its independent existing permission. Authentication through a QR link grants no Item, production or Storage access.

View Item reuses `ProductionItemEditor` in view mode; Update Tasks reuses `PortalTaskBoard`, `ProductionStudio` and `TaskHandover`. The same existing active-employee verifier selection and RPC validation apply through both entry points. This selected verifier is recorded separately from the authenticated actor: `actor_user_id` always comes from `auth.uid()` on the server and cannot be supplied through a URL or command payload. QR does not create another identity or employee mapping.

The shared handover retains Review → Confirm, every Variant/size quantity, duplicate/stale visit protection, server permissions, immutable movement evidence, Item structure locking and authoritative concurrency rules. Unstarted Parts remain visible but disabled in Update Tasks; ordinary ERP production-start permissions remain unchanged. Responsive layouts and touch controls are shared, with no parallel mobile transaction form.

## Verification and release

`database/tests/item-qr-access.sql` runs in the isolated database gate and rolls back fixtures. It verifies old but valid ERP sessions, scoped reads, ordinary production commands after QR entry, actor tampering, verifier validation, permissions, inactive employees, disabled accounts and revoked sessions. Existing production security, RLS, quantity, concurrency and structure-lock suites remain authoritative. The real local Auth/Storage integration verifies password/TOTP login, a real GoTrue refresh preserving session identity across a simulated IST date change, and both QR and normal ERP reads.

`fabric-poc/e2e/item-qr.spec.js` exercises ERP → QR, QR → login → Item, restoration, shared logout, activation/permission gates, failed and stale handovers and the shared screens at 320, 360, 390, 768 and 1440px. Browser fixtures establish navigation and UI behavior; SQL and real Auth tests establish server enforcement. Modern Web Guidance informed the origin-validation review and preservation of the existing same-origin return allowlist.

Release the follow-up migration and portal together only through reviewed GitHub Actions. No hosted migrations or deployments are part of this change. Hosted acceptance remains a release activity.
