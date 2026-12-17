# Session Monitor

Administration → Session Monitor uses the approved compact employee/session layout at `/access.html#adminSessions` (also routed by the shared ERP workspace). It is a live administrator-only screen, using the existing Supabase client and account readiness/RBAC checks.

## Authoritative identity and access

Native `auth.sessions.id`, carried in the JWT `session_id`, is the session identity. Token refresh preserves that identity. Separate logins have separate sessions; tabs sharing the SDK's storage share a session. “This device” means the caller's native session, not a hardware fingerprint. No access/refresh token, Auth HMAC key or raw Auth row is returned by the monitor.

The existing `session_ready()` checks native row existence/user ownership, AAL2/password authentication, a verified TOTP factor, employee/account enablement and completed setup. Deleting a selected native session invalidates subsequent guarded ERP requests made with an already-issued JWT. Its native refresh-token FK cascades deletion of the refresh chain. The JWT remains cryptographically signed; it no longer passes ERP authorization. No parallel authentication system or global sign-out is used for individual revocation.

`adminSessions` is an active, admin-only catalogue resource. `erp_session_monitor` checks View; `erp_revoke_sessions` checks Edit again at execution. Existing system-administrator permission semantics remain authoritative. Direct browser access to `session_history`, Auth sessions and refresh tokens remains denied. Public RPC wrappers are invokers; private definers have fixed empty search paths, guarded callers and explicit execution grants. The internal deletion trigger cannot be called by browser roles.

Revocation locks the target Auth user/native sessions consistently with account lifecycle operations, writes actor/time/history and app_activity_log records atomically, then deletes only the selected UUID or the employee's current set of sessions. Account-wide revocation includes sessions hidden by search/status/device filters. A new login after the operation is a new session; account disable is the existing mechanism for preventing further login. Self-revocation clears the caller's local client only. The existing account/employee disable operations already delete native sessions; the deletion trigger records `access_disabled` and the authenticated administrator. Re-enabling never recreates sessions.

## Metadata, activity and status

One private history row per native session stores its original Auth creation timestamp, user, generic category/OS/browser, last observed ERP activity and terminal actor/time/reason. History survives session deletion. Its user UUID is a server-derived logical link rather than an Auth-user FK: a FK from the native deletion trigger would invert native logout/account-disable lock order. Direct browser writes are denied; native sessions and ERP membership remain the authorization source. The existing ERP removal workflow preserves the Auth UUID shell for history. Existing sessions appear immediately with unknown/unrecorded metadata until observed. Pre-rollout deleted sessions cannot be reconstructed.

Device labels are bounded, best-effort user-agent categories supplied by that session. They are not authorization evidence. Exact device names/models are not inferred. IP comes from native Auth's last observation, including its proxy/NAT limitations. Login time is native session creation, not token issuance/refresh or first monitor registration.

Activity observes entry/navigation and return to a visible ERP workspace. It does not capture clicks, keystrokes, visited pages or continuous presence. Client throttling avoids redundant requests; the server conditionally updates at most once per five minutes per native session, including across tabs. Registration holds the native row while recording metadata, preventing registration from recreating a revoked session. No writes were added to the hot permission guard. “Recently active” means observed within 15 minutes, not online now. Idle use within one page may be unobserved; absence of activity never proves logout.

A future/absent native `not_after` and an existing eligible AAL2 session is valid under the supported Auth policy. Setup-incomplete, AAL1 and access-disabled residual sessions are shown as access restricted; they are not included in valid counts. A passed `not_after` is expired, not a single JWT's expiry. Explicit monitor/disable revocations are revoked; other native deletions are signed out/ended unless expiry is demonstrable. Expired, revoked and signed-out records are hidden by default. Refresh reloads authoritative state; errors never simulate success.

## Protected file boundary and reporting

Every new file network read checks the native user's existing guarded file/record command, fetches private bytes and checks authorization again before delivery. The function returns binary bytes, `no-store, private`, and a bounded MIME header for the SDK adapter. It never returns a signed Storage URL. File panels, record previews, employee avatars and Production images use local object URLs and release them at their lifecycle boundaries. Already delivered/downloaded bytes and an already authorized in-flight response cannot be erased or retroactively denied.

Spreadsheet reporting intentionally retains its independent shared credential and fixed read-only reporting RPCs. Employee session revocation does not revoke that separate credential. Its functionality, credentials and authentication design are unchanged.

## Release boundary and known limitations

No production mutation/deployment is authorized. The existing GitHub Actions release checks Auth configuration without changing session policies; it fails closed on unknown or nondefault timebox, inactivity or single-session policies. Those require a reviewed policy/SQL alignment before release. This session could not inspect hosted Auth policy credentials, so hosted parity is not claimed. Default multi-session policies were verified in real local GoTrue. Native `not_after` expiry was tested separately.

After deploying the authenticated file service, Actions waits 61 seconds before publishing the new session controls so previously issued 60-second links age out. Previously downloaded bytes are outside revocation. All deployments and production migrations must use the established reviewed GitHub Actions route. The gate does not grant deployment approval.

The last-administrator failure from the older shared test database was fixture contamination: it had 18 active administrator assignments. The unchanged account-security assertions pass against a fresh migration replay with the intended two-user fixture; no production guard was weakened.

See [audit evidence and acceptance](../reviews/session-monitor-2026-12-16/audit.md). The new local-only regression runner is `bash scripts/ci/test-session-monitor-local.sh`; it creates and discards a separate database and GoTrue/PostgREST services. It validates its fixed local Docker target before running the original account-security test. Ordinary default logout retains existing global-scope behavior; this change does not redesign logout.
