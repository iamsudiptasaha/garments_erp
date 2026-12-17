# Session Monitor audit and verification — 16–17 December 2026

Phase 1 visual approval was received before backend work. Phase 2 audit passed for the supported native multi-session architecture; engineering confidence is at least 95% for that scoped design, based on source/schema inspection and real signed-token, refresh-race, RLS/RBAC and file-read tests. This is an engineering assessment, not a statistical security guarantee or proof of hosted configuration parity. Implementation and local verification are complete. GitHub checks are authoritative for the PR; no merge, migration or deployment is authorized.

## Accepted boundary and architecture

- Each login is identified by native auth.sessions.id / JWT session_id. Refresh preserves this identity; tabs sharing Auth storage share a session. No parallel authentication, hardware fingerprint, stored bearer token or new application dependency was introduced. The existing Vite development dependency was minimally patched from 8.3.5 to 8.3.7 after the required audit found [GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7); its lockfile now audits cleanly.
- Existing session_ready/has_screen_permission checks remain authoritative: native session existence/user ownership, password/AAL2/TOTP, enabled employee/account and setup. Revocation deletes only the selected native UUID, with native refresh-token cascade; previously issued JWTs fail subsequent ERP authorization. Account-wide revocation includes hidden sessions. Self-revocation uses local client cleanup.
- The admin-only adminSessions resource has independently checked View/Edit operations under existing system-administrator semantics. User metadata never authorizes access. Private history has RLS and no direct browser grants; public invoker RPCs call guarded private definers. Native Auth internals, access/refresh tokens and HMAC material are never returned to the monitor.
- One metadata/history row per session retains original native login time, bounded generic browser metadata, last observed ERP use, last native IP and terminal actor/time/reason. Registration binds to the caller's live native session; it holds the native row during observation. Existing native sessions remain visible with unknown/unrecorded fields. Normal end, demonstrable expiry, explicit revocation and access disable are differentiated; setup/access-restricted sessions are excluded from valid counts.
- A final concurrent native-logout/account-disable probe reproduced SQLSTATE 40P01 from a history-to-Auth-user foreign key. History now retains the server-derived logical user UUID without that FK, avoiding the reverse lock dependency. RLS and guarded native-session binding are unchanged. A regression requires native logout to finish while the account operation holds the Auth-user lock.
- The server conditionally records activity once per five minutes. Client observations are workspace entry/navigation and return to a visible workspace, without interaction/page histories, keystrokes or continuous presence. No writes were added to the hot permission guard. Fifty repeated observations produced zero metadata updates; a later eligible update was tested. A local SQL batch took approximately 2–4 ms, not a production capacity benchmark.
- Existing employee/account-disable commands already delete native sessions. The deletion trigger retains the disable reason and authenticated actor. Account/employee ownership and Contacts remain unchanged. The unchanged last-administrator test passes on a fresh schema replay. The previous failure was caused by the old test database's 18 active administrator assignments, not a confirmed production guard defect.
- Every new protected file read uses the existing user/session and record guard, fetches private bytes, and rechecks authorization before delivery. The function issues no new signed Storage URL; responses are no-store/private. The binary adapter, file panels, owning previews, employee avatars and Production images preserve preview/download and release local object URLs.
- Spreadsheet reporting deliberately remains independent, using its existing shared credential and predefined read-only reporting RPCs. Reporting code, credentials and authentication are unchanged.

Implementation references: [architecture](../../modules/session-monitor.md), [migration](../../../supabase/migrations/20261216180145_session_monitor.sql), [screen](../../../fabric-poc/src/admin/session-monitor.js), [file handler](../../../supabase/functions/erp-files/index.ts), and the reviewed ownership/catalogue contracts.

## Verification evidence

| Check | Result |
| --- | --- |
| Full quality: coherence, types, lint, formatting, unused/duplicate checks, unit tests and production build | PASS; 22 coherence and 204 domain tests |
| CI/security/release script tests | PASS; 35 tests, including preservation of unrelated Auth security triggers in replay |
| Deterministic access catalogue and reporting documentation/registry | PASS; 74 resources, 481 mappings |
| Fresh schema replay and original account-security/last-administrator assertions | PASS |
| Private access/storage, file-route, reviewed-attachment, bucket and grid SQL contracts | PASS |
| Real password/TOTP, separate native sessions, stable refresh session ID, refresh/revoke race and unaffected sibling refresh | PASS |
| Old signed JWT and refresh-token reuse after revocation; individual/all revocation | PASS |
| Native expiry, setup-restricted status, disable through existing lifecycle API, actor/time and last-IP retention | PASS |
| Administrator/viewer/anonymous permissions and private-table/internal-trigger boundaries | PASS |
| Real-session desktop/tablet/mobile, current device, refresh, cancel, confirmed revocation and revoked filter | PASS |
| Broader Chromium regression | PASS; 188 passed; 2 existing dedicated Billing/Challan runners skipped without their prerequisite harness |
| Attachment operations and protected-file revocation | PASS; see separate operation matrix and focused real-token result below |
| Locked Deno type checks | PASS |
| Native logout/account-disable concurrency | PASS; deterministic lock-order regression after reproduced 40P01 fix |
| Database function lint | PASS for errors; existing ERP routine warnings remain, none attributed to new session functions |

[Native acceptance output](native-acceptance.txt), [file revocation output](file-revocation.txt), [owning-editor preview output](owner-preview-acceptance.txt), [attachment inventory and per-operation evidence](attachment-inventory.md), [desktop](desktop.png), [mobile](mobile.png).

FirstCry also validates shared Auth observation separately from document processing: exact origin/path/method and three closed-set labels only, with negative tests rejecting document fields, query payloads and arbitrary business writes. No document-processing state, data or ownership was added. Owning-editor preview checks match the exact saved attachment and verify bytes from the opened browser Blob, rather than a transport response body that Chromium can omit. Browser transport fixtures explicitly validate the auxiliary activity RPC; business assertions and authorization checks were preserved. Disposable database targets require a proven local Docker image/port and dedicated database name. The replay excludes only the exact new application session-end trigger before migrations recreate it, preserving unrelated native/session security triggers. No test credentials or bearer tokens are committed in evidence.

## Known limits and release requirements

- Exact hardware identity is unavailable. Category/OS/browser are best-effort client metadata, not security evidence. IP reflects Auth's last observation and proxy/NAT behavior. Activity is a lower-bound observation with up to five-minute write lag; no observation does not prove inactivity.
- Downloaded/delivered bytes cannot be recalled. Revoked clients discover denial on their next protected request/focus; cached content is not remotely erased. No push/logout infrastructure was added.
- Native not_after is enforced. Hosted Auth timebox/inactivity/single-session configuration could not be inspected with this session's credentials. The existing Actions release now fails closed before production changes on unknown/nondefault policies, requiring reviewed alignment rather than silently changing Auth policy. This is a release prerequisite, not a claim that hosted parity is verified.
- Actions waits 61 seconds after the authenticated file service is deployed and before session controls are published, allowing legacy 60-second signed links to age out. There is no production deployment in this work.
- Ordinary logout retains its existing global-scope semantics. Reporting's separate shared credential remains outside employee-session revocation by explicit owner instruction. Native history begins at rollout; already deleted pre-rollout sessions cannot be reconstructed.
- Tests use disposable local GoTrue/PostgREST/Storage and browser emulation, not physical hardware or a production load test. The two skipped dedicated browser runners are reported as skipped, not passed.

Modern Web Guidance informed the native confirmation dialog/accessibility implementation; the existing ERP design reference remains the visual authority.

## Vendor references

[Sessions](https://supabase.com/docs/guides/auth/sessions), [sign-out scopes and JWT lifetime](https://supabase.com/docs/guides/auth/signout), [Storage access control](https://supabase.com/docs/guides/storage/security/access-control), [Auth configuration reference](https://supabase.com/docs/reference/api/v1-get-auth-service-config), and [current changelog](https://supabase.com/changelog.md). Current installed SDK/native Auth schema and actual local acceptance remain the implementation evidence.
