# Production readiness

Status: **NO-GO for public launch pending the acceptance gaps below.** This is an evidence ledger, not a security certification. Audit started 4 December 2026 from `dev` commit `38f097e66928cb511e69b74d3fbe6c84538f8115` in an isolated checkout. The shared working tree was preserved.

## Targeted performance remediation — 5 December 2026

Candidate source replaces live Production full-workspace reads with bounded screen queries and saved-record write responses. Task Board search/filter/multi-sort, matched counts and planning aggregates run on the server; details load on demand. Setup lists avoid the transaction graph. Fabric reference pages are bounded; Fabric document/review writes return their aggregate. Billing keeps its existing server list/detail/stock/value contracts, avoids duplicate initial invoice-choice requests and retains request identities on retry. No business stock/cost/billing formula or global Auth setting changes.

Production command receipts bind an actor, UUID, exact command digest and owning Part in the same existing business transaction. Receipt inspection/retry uses current permissions and fresh record data; it does not store duplicate graph payloads. Unresolved confirmed browser submissions retain exact retry identity and never execute automatically. Tests cover concurrent identical replay, rejected changed payloads and a deliberately lost HTTP response after confirmed commit. Legacy Production snapshot identities remain, with explicit safe transport refusal above 200 Parts or 5,000 Jobs; the excluded Job History prototype no longer starts an unused snapshot request.

Initial bounded-source [HTTP run #15](https://github.com/iamsudiptasaha/garments_erp/actions/runs/47534141620), source `819fa216e279014fbe282274c46fccdd2cd0f89b` (tested integration `62fbfea19f718bd6d57682fb3522a092c54ac800`), used dedicated Ubuntu runners with distinct real Auth/TOTP employees, unchanged relational datasets, 75/25 business HTTP mix, 30-second 15/30/50 phases and five-minute sustained-15. Read/write thresholds remain 1/2 seconds. All four profiles completed with **zero business request failures, timeouts, unexplained states, unresolved in-flight requests or reload failures**. The real post-commit response-loss drill reconciled one receipt and concurrent exact retries without a duplicate in every profile.

| SKUs / think time | Production read/write p95 at 15 users, ms | 30 users | 50 users | Sustained 15 | Outcome |
| --- | --- | --- | --- | --- | --- |
| 1,000 / 1 s | 247 / 120 | 358 / 236 | 452 / 230 | 177 / 84 | All operation thresholds pass |
| 50,000 / 1 s | 232 / 93 | 304 / 127 | 469 / 169 | 166 / 51 | All operation thresholds pass |
| 1,000 / 100 ms | 315 / 164 | 805 / 625 | 1,373 / 1,743 | 285 / 140 | Read threshold fails at 50 |
| 50,000 / 100 ms | 469 / 140 | 1,045 / 831 | 1,699 / 2,089 | 510 / 149 | Read fails at 30/50; at 50 Fabric/Billing/Stock reads and Production write also miss thresholds |

Durable sanitized evidence: [control paced](audits/2026-12-05/http-control-paced-initial.json), [growth paced](audits/2026-12-05/http-growth-paced-initial.json), [control aggressive](audits/2026-12-05/http-control-aggressive-initial.json), [growth aggressive](audits/2026-12-05/http-growth-aggressive-initial.json). Historical run #14 had **no successful growth Production reads**, `57014`/`HTTP_TIMEOUT`/`PGRST003`, and paced growth writes p95 10,393/14,638/18,089/7,923 ms. The bounded repeat restores successful reads/writes at the approved paced workload. At 30 users growth-paced throughput is 27.77 business operations/s (includes think time); aggressive throughput is 72.16/s. This is an end-to-end throughput measure, not a maximum transaction-capacity claim.

Initial page responses average about 494–500 KB rather than the measured 1.40 MB legacy control response; Colour saves average 268–270 bytes and Production writes include about 58.5 KB for both their detail read and saved-record response. Growth full-snapshot comparison safely returns `54000` before serialization; it is **not** a successful full-graph performance measurement. The historical failed growth measurements remain the baseline. Growth diagnostics show 16–17/100 connections, zero deadlocks and **zero temporary bytes** (prior aggressive growth 11.06 GB); sampled lock waiters peak at one (control two). The expensive paged outer routine averages 357 ms in the aggressive growth run, the native matching query 163 ms; indexed Job lookup is 0.043 ms and document construction 1.947 ms in the captured isolated plans. No evidence supports enlarging connection pools or adding infrastructure.

The [projection repeat #16](https://github.com/iamsudiptasaha/garments_erp/actions/runs/47536133680), source `dfece665c127a4de357bc6bbc6e21ee28b433eb5`, retains every threshold/profile/phase. Both user-paced datasets pass all phases again; aggressive control now also passes. Growth-paced Production read/write p95 is **225/129, 364/146, 579/223 and 190/60 ms** at 15/30/50/sustained-15. Page transport is about **369 KB**, with complete server totals and detail-only quantities excluded. Aggressive growth remains **FAIL**: read/write p95 **962/363, 1,842/2,137, 2,963/3,884, 979/364 ms**. Every profile still has zero operation failures/timeouts, unexplained/unacknowledged states or in-flight requests, and passes the lost-response one-receipt drill. The 50-user stress workload degrades in latency and recovers at sustained 15; this does **not** turn its failed latency assertions into passes. Durable repeat evidence: [control paced](audits/2026-12-05/http-control-paced-projection-repeat.json), [growth paced](audits/2026-12-05/http-growth-paced-projection-repeat.json), [control aggressive](audits/2026-12-05/http-control-aggressive-projection-repeat.json), [growth aggressive](audits/2026-12-05/http-growth-aggressive-projection-repeat.json).

This repeat checks detail-only quantity/fabric transport removal and document projection metadata resolved once when the forward migration runs. A 1,000-iteration identical local document diagnostic measured original/projected means 0.394/0.320 ms; this is not a capacity percentile. Exact JSON-text/revision parity is tested against the frozen original builder after handovers/rectification, including bigint identities. Source also pins complete Item editor baselines against late list responses; CI #396 caught this attachment regression and remains failed evidence until the corrective real-browser check passes. Local quality/coherence passes (194 unit tests and 20 coherence checks); 141 complete Production/QR browser checks and nine linked Contact/history/permission checks pass across three engines. CI #397 confirms the Item image lifecycle, then catches linked Contacts relying on removed eager data; the corrective source loads the existing Contact editor contract only when opened and is being verified in real CI. Exact-head CI and capacity acceptance remain required. **No failed check has been overridden and integration is not yet merged.** No threshold relaxation or deployment is implied. Production backup development remains explicitly disabled/deferred; production RTO/RPO and the complete application rollback target remain unproven. Complete Fabric balance/trace reports and transactional editor reference catalogues remain review limitations; bounded screen results must never be substituted into their complete business calculations.

## Targeted remediation update — 4 December 2026

This section supersedes the original queue and delivery status below; original measurements remain historical evidence. PRs [#117–#121](https://github.com/iamsudiptasaha/garments_erp/pull/117) were reviewed for overlapping workflow/docs changes and merged into `dev`, ending at `6dd2fca4fd95b17011f4263a34d69c0e6392765f`. [Combined dev CI #375 passed](https://github.com/iamsudiptasaha/garments_erp/actions/runs/47301897667). No production deployment, main merge or hosted migration was performed.

| Finding | Measured remediation | Current classification |
| --- | --- | --- |
| SEC-01 retired sandbox / OPS-04 files drift | Access-removal migration and managed `erp-files` adoption are merged into dev. Actual role-denial and existing file acceptance run in disposable CI. No retired objects/data dropped; no handler redesign. | Release prerequisites: hosted restrictions/source parity remain unverified until an authorized GitHub Actions release and read-only verification. |
| SEC-02 mutable paths | PR #122 pins only the two inspected legacy trigger routines to an empty search path; preserves invoker mode, bodies and ACLs. Before/after actor/timestamp tests and repeated application pass. | Compatible source fix; hosted release pending. Uncertain supasheet consumers retained. |
| SEC-05 CSP/frame policy | PR #122 enforces the documented policy, blocks external framing/script injection and tests allowed ERP operations/same-origin previews across Chromium, Firefox and WebKit (six tests passed). Inline styles remain necessary for existing components. | Compatible source fix with CI acceptance; native hosted header verification runs on release. See [browser policy](runbooks/browser-security-policy.md). |
| SEC-07 reporting dependency | Reporting SDK/lock/local runner updated together to 2.118.0; frozen types, real HTTP reporting contract and low-threshold Deno audit pass. | Low advisory remediated in source; no catalogue/authentication change. |
| SEC-06 reporting URL token | Preserve Google Sheets six-column CSV and existing URL token. Fixed approved read-only lab-dip projection only; no arbitrary relation or RPC selection. [Rotation procedure](runbooks/reporting-token-rotation.md) inventories consumers, coordinates maintenance and verifies old-token denial/new-token CSV. No real token read, logged or rotated here. | Non-blocking documented compatibility exposure: histories/upstream logs can retain URLs. Rotation needs the reporting operator; no breaking authentication change introduced. |
| TEST-01 three original browser failures | Standards-mode fixture and visible-control targeting resolve worksheet Firefox/WebKit and local prototype Firefox gestures. All affected scenarios: 87 cross-engine passes. The prototype is excluded from DEPLOY_BUILD. | Resolved test portability defects; prototype limitations alone do not block launch. |
| Shared-session logout | Combined testing found an additional Firefox logout redirect delay. Existing SIGNED_OUT event now clears the gate and redirects immediately, without another session read. Unchanged cross-tab ERP/QR logout passed 15 repetitions; PR #125 full CI #385 passed. | Confirmed product fix; Auth settings, employee checks, refresh and server permission boundaries preserved. |
| PERF-02 capacity | Dedicated distinct-user HTTP baseline replaces exploratory shared-identity results. Actual failures and targeted optimization/repeat are recorded below. | Genuine measured capacity gap until unchanged targets pass; no architectural rewrite or threshold relaxation. |
| OPS-01 recovery | Owner confirms no backup destination is available: backup module is **undeveloped and disabled**, prepared for a future provider. Supabase organization is Free, with no automatic daily backups. Encrypted synthetic database/object recovery drills pass. | Genuine operational launch gap: no production backup, 24-hour RPO or complete 4-hour RTO claim. No destination, scheduler, escrow key, operator or paid service invented. |

Security PR [#122](https://github.com/iamsudiptasaha/garments_erp/pull/122) CI #376, recovery preparation [#124](https://github.com/iamsudiptasaha/garments_erp/pull/124) CI #380 and browser/Auth corrections [#125](https://github.com/iamsudiptasaha/garments_erp/pull/125) CI #385 passed. [#123](https://github.com/iamsudiptasaha/garments_erp/pull/123) contains isolated HTTP diagnosis and targeted SQL changes. [#126](https://github.com/iamsudiptasaha/garments_erp/pull/126) is the combined review branch; its workflow conflict retains both security-policy and worksheet cross-engine tests. Earlier combined CI #383 failed the real logout test and remains failed evidence; the corrective test is unchanged, with no timeout increase. Combined runtime/security/database [CI #388 passed](https://github.com/iamsudiptasaha/garments_erp/actions/runs/47314489461) at integration head `5d93a8b1934d8d0551712276c93ba087f456277f`; deployment was skipped. Subsequent candidate changes still require their exact-head checks.

### Capacity evidence and limits

The dedicated runner performs no simultaneous browser/build work. Fifty distinct real Auth/password/TOTP users map to separate active verified Employees. Workload reads/writes cross PostgREST HTTP/RPC, with 75% Fabric/Production/Billing/paginated-stock reads and 25% Colour/production-assignee edits. Last acknowledged writes reconcile after every phase. A separate intentional shared-record stale review produces one success and one `40001`; worker errors are never excused as expected conflicts. The repeat matrix retains the original aggressive 100 ms pause and adds a separately labelled one-second user-paced approximation at both sizes; identical counts, mix, durations and latency targets apply, and comparisons must use the same profile. Sanitized evidence includes codes, percentiles, throughput, connection/lock/deadlock samples, query execution totals and selected actual plans.

Pre-optimization controlled run [#5](https://github.com/iamsudiptasaha/garments_erp/actions/runs/47311309444), 1,000 linked synthetic SKUs, had **zero unexpected operation errors** and reconciled all acknowledged writes, but failed latency:

| Users / duration | Production read p95 | Production write p95 | Outcome |
| --- | --- | --- | --- |
| 15 / 30 s | 1,499 ms | 631 ms | Read target failed |
| 30 / 30 s | 2,441 ms | 2,106 ms | Read/write targets failed; other reads also over 1 s |
| 50 / 30 s | 3,690 ms | 3,860 ms | All operation latency targets failed |
| 15 / 5 min | 1,385 ms | 587 ms | Production read target failed |

The fixed 100 ms inter-operation pause is an aggressive closed-loop diagnostic profile, not a validated estimate of human think time. Preserve it for before/after comparisons; it does not independently certify a realistic launch workload. Dataset controls are 100/5,000 styles, 1,000/50,000 linked size SKUs, two jobs/style and 60-month date distribution, with constraints enabled. Draft SKU state and limited billing/inventory amplification do not represent five years at 50,000 new SKUs/month. Do not infer hosted Free-tier capacity from GitHub runner hardware.

Confirmed cause: a deferred relationship trigger repeated four global graph checks for each changed row. Local full-graph diagnostics measured 732 calls of two predicates costing 248,557/138,393 ms total. These are diagnostic totals, not capacity percentiles. The forward migration prevalidates the old graph under a write-excluding lock, scopes the same invariants to both OLD/NEW affected Jobs and adds three reverse relationship indexes. Production snapshots also compute each document once for payload and revision. Signature, authorization, trigger bindings, exceptions, business rules and audit attribution remain intact. Targeted invalid-relationship/snapshot-parity and existing concurrency tests remain mandatory. The full local 50,000-SKU fixture now commits with constraints enabled; The first repeat still failed Production reads at p95 1,631/2,400/4,012/1,636 ms with zero unexpected operation errors. Connections stayed at 16–17 of 100, deadlocks zero, with 0–4 sampled lock waiters; this does not support connection exhaustion as the main control-run cause. Query totals additionally identify a per-contact stable permission call; evaluating that same permission once per request is the next narrow candidate, preserving contact visibility. Durable sanitized [baseline](audits/2026-12-04/http-control-before.json) and [initial repeat](audits/2026-12-04/http-control-initial-repeat.json) retain metrics/plans. The 50,000-SKU [growth repeat](audits/2026-12-04/http-growth-initial-repeat.json) confirms real `57014` statement timeouts, `HTTP_TIMEOUT` and `PGRST003` pool-acquisition failures. Connections stay 16–17/100, lock waiters 0–1, deadlocks zero; temporary bytes reach 4.86 GB. Whole item-cut-ratio/size JSON queries average 5,757/6,079 ms, versus 0.054/0.033 ms indexed Job/size probes. The candidate resolves bigint projection metadata once per table, with full reference-JSON parity tests, instead of per row. Large all-record responses remain an unresolved scaling boundary; no pagination or hosted capacity claim. HTTP repeats remain the acceptance criterion. See [controlled workload](runbooks/controlled-http-capacity.md).

The separately labelled one-second control profile in run `47316913265` completed all four phases with zero unexpected errors and reconciled acknowledged writes. Production read/write p95 (ms): 15 users **429/251**, 30 **844/489**, 50 **1,695/1,365**, sustained 15 **306/168**. Thus the small control meets the latency criteria at 15/30 and sustained 15, while the 50-user Production read fails. This new pacing profile is not an apples-to-apples optimization comparison with the aggressive baseline. The 50,000-SKU profile still times out at 15 users; a later reconciliation mismatch after request timeouts is not yet proof of lost acknowledged data. The diagnostic harness now waits for request quiescence, distinguishes known attempted-but-unacknowledged values from unexplained state and continues all phases. Both outcomes remain failed acceptance, alongside every timeout; no assert is weakened into a pass. Latest exact-head results are retained in PR #123/#126 Actions artifacts and review metadata.

Combined runtime/security/database [CI #392 passed](https://github.com/iamsudiptasaha/garments_erp/actions/runs/47317175794) at `2ac80ffd22db28127133abfb64a4cf3f4dbaae9d`, including complete JSON parity, both contact-permission scopes and real attachment workflows. Later harness-only reconciliation diagnostics require their own exact-head checks; they change no production RPC or UI.

### Final verified runtime results

Combined runtime head `653ab9e5b60ba222e40354a08fbc34ab03e27aa2`: [ERP CI #394 passed](https://github.com/iamsudiptasaha/garments_erp/actions/runs/47318908515), including critical browser engines, real Auth/Storage/attachments/reporting, exact JSON parity, contact-permission scopes, transaction/concurrency tests, dependency/secret checks and CodeQL. Production deployment was skipped. [Controlled HTTP #13 failed](https://github.com/iamsudiptasaha/garments_erp/actions/runs/47318908743) with all four phases retained in each matrix job; no threshold changed.

| Dataset / pause | 15-user Production read/write p95 | 30-user read/write p95 | 50-user read/write p95 | Sustained 15 read/write p95 |
| --- | --- | --- | --- | --- |
| 1,000 SKUs / 100 ms | 702 / 353 ms | 1,272 / 1,246 ms | 2,332 / 3,026 ms | 718 / 340 ms |
| 1,000 SKUs / 1,000 ms | 437 / 290 ms | 653 / 412 ms | 1,634 / 1,285 ms | 325 / 168 ms |
| 50,000 SKUs / either profile | No successful Production workspace read; SQL/client timeouts | Timeouts/pool acquisition failures | Timeouts/pool acquisition failures | Timeouts persist |

Both small-control profiles have zero unexpected operation errors, no unacknowledged observed commands, no unexplained persisted state and no requests left in flight. All six operations meet targets at 15/sustained 15; the one-second control also passes at 30. The 50-user Production read still fails. Compare within the same pacing profile and recognize runner variability; these figures do not certify hosted compute or the five-year volume target.

Both growth profiles fail at 15 users and beyond, with `57014`, `HTTP_TIMEOUT` and `PGRST003`; these are genuine application-boundary failures. The aggressive growth run observes 9/11 attempted-but-unacknowledged command states after the 30/50-user phases, respectively (phase observations, not a distinct-transaction total). It records zero unexplained states, reload failures or remaining in-flight requests; the user-paced growth run records zero in each reconciliation category but still fails requests/latency. This establishes lost-response ambiguity, not proven loss of acknowledged transactions. Neither ambiguity nor any timeout is waived.

Final aggressive growth statistics: 16–17 database connections out of 100, 0–2 sampled lock waiters, zero deadlocks, cumulative temporary bytes 11.06 GB. Size/cut-ratio JSON averages about 1,117/1,010 ms after bulk projection, while full Production snapshot construction averages 6,160 ms over 261 completed calls and nested document construction runs 1.31 million times. Cancellation means completed-query totals do not include every timed-out outer statement. These measurements support bounded workspace reads and record-scoped mutation responses as the next focused remediation; increasing pool sizes or buying compute is not established as the fix. This batch preserves the current complete-response API and does not claim that pagination is implemented.

### Recovery, rollback and practical launch decision

PR #124 provides a streaming authenticated encrypted-file envelope and a provider contract, with no production execution path enabled. Disposable CI restores 189 tables, 303 routines and 700 constraints in two seconds and restores the exact encrypted synthetic private attachment bytes to the same path in 44 ms, preserving its database reference. Wrong-key/tamper tests fail closed. These component timings exclude production retrieval, infrastructure, operator response and database/object snapshot consistency. CI #380 took 5 min 49 s; that is a gate duration, **not** a measured application rollback.

The [future backup provider contract](runbooks/backup-provider-contract.md) defines destination/retention, recovery owner, key custody, database-plus-object manifest, independent read-back and a full isolated rehearsal before enabling. Application rollback remains a reviewed Git revert/release retaining migration history; the 30-minute operator/release target is not yet demonstrated. No backup schedule or recurring cost is introduced.

**Revised assessment: NO-GO for production deployment.** Genuine outstanding gates are measured capacity, absent production backup/recovery coverage, authorized sandbox/file-handler release verification and the actual rollback rehearsal. Source fixes and green CI do not waive these. Branch/environment protection visibility and alert ownership remain operator confirmations. Physical-device spot checks should cover actual launch devices and QR/files; blanket enterprise-scale certification, perfect coverage, prototype polish, uncertain index/dead-code removal and optional paid password protection are not independently MVP launch blockers. No uncertain endpoint, historical migration or externally consumed schema was removed.

## Acceptance targets approved by the owner

- 10–15 concurrent launch users; capacity at 30; realistic mixed read/write stress at 50.
- Growth up to 50,000 SKUs/month and five years of transactions. Historical row distribution, transaction amplification and retention require measurement; SKU count alone is not a database sizing model.
- p95 standard reads ≤1 s, writes ≤2 s, normal page loads ≤3 s.
- Availability 99.5%; disaster RTO ≤4 h, RPO ≤24 h subject to actual backups; application rollback ≤30 min.
- No corruption, unauthorized successes, unintended duplicates or loss of committed transactions during ordinary application failures.
- Commercial MVP scope: proportionate common/moderately sophisticated threats, reuse existing tools, no new recurring costs without approval.

## Architecture and release boundary

React 18/Vite in `fabric-poc`, JavaScript plus selected TypeScript boundaries; shared ERP/Item QR Supabase Auth, MFA and employee/account checks; `garments_access` authorization and `garments_erp` business objects; private Storage and server-mediated files; reporting fixed read-only RPC catalogue. Cloudflare static Worker serves the portal; a separate mailer adapter exists. Live RPC workflows and browser-local prototypes coexist.

`AGENTS.md`, `database/contracts/ownership.json`, `docs/design-system.md`, `formulas.md`, `supabase-edge-function.md` and `supabase/functions/deployments.json` remain authoritative for their contracts. `.github/workflows/verify.yml` gates releases on quality, dependencies/secrets, CodeQL and disposable database checks. Only main-push release applies migrations, deploys managed functions and publishes/verifies the Worker. Preserve applied migration history. Roll back application code through a reviewed revert retaining applied migrations; use forward database fixes. Never deploy from a local CLI.

Read-only hosted baseline: project `kidvckaicclqvtlddeyz`, PostgreSQL 17.11.0.003, healthy. 111 migration ledger entries, latest `20261203190311` matches the repository's latest migration. This verifies version alignment, not full statement/schema equivalence. Managed `erp-accounts` v9 and `reporting` v2 active with gateway JWT verification disabled and application authentication required. Eight other deployed operational endpoints are unmanaged at the hosted baseline. Read-only source comparison confirms accounts/reporting source parity and all seven admin v4 endpoints match the repository’s 410 tombstones. The active `erp-files` v4 handler differs: it lacks the repository’s staged/idempotent upload and record-linked read branches, although its content-signature helper matches. See [source comparison metadata](audits/2026-12-04/function-source-comparison.json); no raw handler or credentials are stored.

Production release [ERP CI #355](https://github.com/iamsudiptasaha/garments_erp/actions/runs/47263284797), main `f410c2b8371396c48cdc58b16c9a3a378f1b426d`, succeeded including the actual deployment job. Independent existing deployment verifier passed HTTPS entry points, nosniff and exact release marker. This audit did not deploy.

## Original findings and remediation queue (historical baseline)

| ID | Severity | Evidence and status | Remediation and acceptance |
| --- | --- | --- | --- |
| SEC-01 | High | Hosted `erp_sandbox`: 12 tables, RLS disabled; authenticated schema USAGE and SELECT/INSERT/UPDATE/DELETE. anon table grants exist but schema USAGE is denied, so anonymous access is not established. Owner confirms retired. | Separate reviewed migration to remove browser access, retaining objects/data and documenting dependency/rollback. Test actual role denial in isolation. Never apply hosted during audit. |
| SEC-02 | Medium | Advisor: mutable search paths on `supasheet.set_updated_at` and `set_updated_by`. supasheet ownership/consumers not established. | Inspect definitions/dependencies and usage before narrowly fixing; do not drop schema. |
| SEC-03 | Medium | Three anon-executable definers flagged: two fixed PO-source ID lookups and event-trigger `public.rls_auto_enable`. The latter returns event_trigger, not an ordinary callable RPC. | Review intentional exposure and actual invocation semantics; no claim of authentication bypass from advisory alone. |
| SEC-06 | High | Reporting shared token accepted in URL query (`supabase/functions/reporting/gateway.js`); URL histories/access logs may retain credentials. No real token read or logged. | Preserve existing external reporting contract pending coordinated caller migration to headers and token rotation; requires explicit breaking-change approval. `no-store` does not redact upstream URLs. |
| SEC-07 | Low | Final locked reporting audit identifies [GHSA-8r88-6cj9-9fh5](https://github.com/advisories/GHSA-8r88-6cj9-9fh5), malformed-input path routing in `@supabase/auth-js <=2.69.1`, present through reporting SDK 2.49.4. The existing moderate-threshold CI gate remains green and does not suppress this low finding. | Review reachability: reporting exposes only registered service-role RPC reads, not caller-selected Auth user operations. A compatible reporting SDK update needs its own tests/catalogue maintenance; no dependency change or claim of remediation in this audit. |
| SEC-04 | Medium | Leaked-password protection disabled according to hosted advisor. | Confirm plan support/cost with owner; no global Auth setting change or paid service enabled. |
| SEC-05 | Medium | Static `_headers` sets nosniff/referrer/cache controls but no explicit CSP or frame policy. | Establish compatible policy against real ERP components; regression-test before enforcement. Avoid speculative blanket CSP. |
| OPS-04 | High | Confirmed hosted `erp-files` v4 source drift: missing reviewed `requestId`/`stage_file_upload` and `read_linked_file` branches. JWT verification remains enabled; no unauthorized hosted operation was attempted. | [PR #121](https://github.com/iamsudiptasaha/garments_erp/pull/121) adopts unchanged current source into guarded managed release, adds frozen lock/type/audit and attachment-runner checks. Pending review/release; local acceptance cannot establish hosted parity. |
| OPS-01 | High | No current restore-verified production backup evidence. Existing restore test covers synthetic application schemas, not Storage object bytes or complete hosted infrastructure. | Establish existing backup coverage/retention and isolated end-to-end recovery drill; prove RTO/RPO including attachments. |
| OPS-02 | Medium | Branch protection read returns integration 403; ruleset list empty. No proof of absent classic protection. | Owner verify required Release gate, main protections and production reviewers. |
| DOC-01 | Medium | README/architecture say no live backend/deployment; historical CI audit claims schedules/Pages not present in current workflow. | Establish active documentation index, archive explicit historical reports, preserve original paths and superseding links. |
| TEST-01 | High | Baseline covered Chromium only. New full Firefox/WebKit run and rechecks leave three reproducible failures: Firefox prototype stage drag, and ordered-kg worksheet entry in Firefox/WebKit. | PR #120 retains these enabled tests and fixes Safari image focus plus portable fixtures. Keep NO-GO until supported production workflow/platform acceptance is resolved. |
| PERF-02 | High | Extended local 15/30/50-user paced workload fails latency/error criteria even on a tiny fixture; shared identity/host make this exploratory, not production capacity certification. | Diagnose failure codes and per-user contention on a dedicated isolated HTTP workload; retain failed evidence and thresholds. Do not infer production scaling/cost changes from this run alone. |
| OPS-03 | Medium | File-upload cleanup is operator initiated; no cron catalogue exists in hosted database. | Document runbook/visibility; evaluate existing native scheduling only after ownership and failure semantics verified. |
| PERF-01 | Medium | Advisor reports 156 unindexed foreign keys, 94 unused indexes and 3 multiple-permissive-policy findings. Statistics reset 2 October 2026. | Measure critical query plans/workload before indexing or dropping. Unused statistics are not proof an index is redundant. |

Security advisor also reports 151 RLS-enabled/no-policy tables and 92 authenticated-executable definers. Default-deny tables and guarded RPCs are intentional architecture patterns, not automatically 243 vulnerabilities. Review guards, grants, search_path and call chains at the actual server boundary.

## Original test coverage and actual results (historical baseline)

Baseline local runtime is Node 26.9.0; authoritative CI uses pinned Node 22. Local runtime difference is disclosed, not a replacement for CI.

| Area | Evidence | Limit |
| --- | --- | --- |
| Unit/domain | 191 passed | Selected business rules, not exhaustive workflow proof |
| Coherence | 20 passed plus schema/ownership checker | Snapshot cannot detect all live drift |
| CI/release helper | 24 passed | External settings/actual rollback not proven |
| Quality | typecheck, lint, format, Knip, duplication and build passed | Legacy JS not fully typechecked; static reachability excludes external consumers |
| Dependencies | locked frontend install audited 437 packages, zero advisories | Point-in-time; other lockfiles covered by CI #355 |
| Browser | Chromium 180 passed/2 conditional skips after focus fix; initial full additional-engine run 344 passed/16 failed/4 conditional skips; rechecks cleared 13 failures, three remain reproducible | Browser fixtures distinguish mocked from persisted workflows; engine automation is not physical-device acceptance |
| Database/Auth/Storage | CI #355 database job passed schema replay, role/security, constraints, atomicity/concurrency, migration failure recovery, Auth/TOTP, private Storage, attachment UI, Administration and Transferable Materials | CI results observed, not a new local replay; no hosted intrusive testing |
| Reporting | CI #355 real local HTTP/service-role RPC and catalogue checks passed | External Google Sheets consumer acceptance remains manual |
| Secrets/SAST | CI #355 history secret scan and extended CodeQL passed | No proof of absence of every secret/vulnerability |
| Recovery | Expanded local synthetic backup/restore passes in 3 s: 191 tables, 303 routines and 700 constraints reconciled, including definitions/RLS/access metadata | Excludes backup retrieval, operator response, hosted data and attachment bytes; production RTO/RPO remains unproven |
| Performance | Three local measurement reports retained, including failed 15/30/50/sustained and diagnostic repeat; see measurements.json and table below | Tiny fixture, one identity, shared host and direct PostgreSQL; no production capacity claim |
| Physical devices / WCAG 2.2 AA | Not yet accepted | Browser-engine emulation is not OS/device certification |

Baseline hosted capacity snapshot: max_connections 60, shared_buffers 28,672 8-KiB blocks (224 MiB), work_mem 2,184 KiB; 13 connections, one active; database ~27.4 MB. These are a momentary snapshot, not measured sustainable capacity. Direct browser users do not correspond one-to-one to database connections. A schema without cron does not prove there are no external scheduled jobs.

## Dead-code and redundancy disposition

| Surface | Classification | Evidence / removal decision |
| --- | --- | --- |
| Main React/RPC workflow modules | Actively used | Vite entrypoints, imports, tests; retain |
| Fortune/Tabulator/Univer demo entrypoints | Actively referenced prototypes | Explicit Vite build inputs and test/library exploration; retain pending product decision |
| production-prototype | Actively referenced local prototype | Excluded by DEPLOY_BUILD, still tested locally; retain |
| Seven admin compatibility endpoints | Legacy, externally callable | Read-only source comparison confirms hosted v4 wrappers/shared handler match the 410 tombstones; no Auth admin calls. External compatibility consumers remain uncertain; retain |
| erp-files | Actively used, unmanaged hosted lifecycle | Attachments depend on endpoint; source drift confirmed. Retain; PR #121 proposes reviewed managed adoption with existing JWT/release guards |
| erp_sandbox | Retired per owner; access cleanup proposed | Retain data/objects; separate access-removal migration with rollback |
| supasheet | Uncertain usage | 38 routines, 6 tables, 5 materialized views, 58 routine dependency edges; retain until consumers known |
| Hosted indexes | Uncertain redundancy | Advisor statistics only; retain pending plans/observation window |
| Historical Markdown | Historical/redundant instructions | Archive only after link inventory and superseding document verified |

No application functions or hosted objects removed in baseline phase. PostgreSQL dependency edges do not capture all dynamic SQL or external RPC callers. Knip passing means no unused code under its declared entrypoints, not that every entrypoint is needed.

## Operational acceptance and launch checklist

- [ ] Resolve OPS-04 through reviewed managed-function release and read-only source/config parity plus separately authorized attachment acceptance.
- [ ] Resolve SEC-01 through reviewed Git/CI and a separately authorized release; verify read-only hosted denial after release.
- [ ] Verify production backup retention and restore including attachment bytes; measure RTO/RPO against 4 h/24 h.
- [ ] Measure 15/30/50-user mixed workloads, p50/p95/p99, throughput/errors, resource saturation and growth assumptions.
- [ ] Prove no corruption/duplicates/unauthorized successes during conflict, retry, timeout and interruption cases.
- [ ] Cross-engine critical workflow results; manual Windows/macOS/Android/iOS QR/camera, downloads/printing/PDF, touch/keyboard and WCAG 2.2 AA acceptance.
- [ ] Confirm API/resource limits, error redaction, public-bundle controls and private cache isolation; review OWASP ASVS 5.0, Top 10 and API Top 10 applicability with explicit evidence/status.
- [ ] Verify production environment reviewers/branch protections and successful release gates; rehearse code rollback ≤30 min without reverting migration history.
- [ ] Assign alert/incident ownership; native Supabase/Cloudflare logs and availability checks; validate alerts without logging credentials/records.
- [ ] Confirm all attachment slot operations/new-existing states using exact saved bytes and allowed/denied users; registry coverage alone is insufficient.

## Repository cleanup and retention manifest

The documentation phase moves five records into `docs/archive/2026-10/`: 27 October Fabric/Inventory checkpoints, 28 October checkpoint, historical CI audit and initial quality record. The active `docs/code-quality.md` is replaced with current commands; archive manifest records its original path. `docs/archive/README.md` indexes original paths, descriptions and superseding documents; historical records carry explicit non-authoritative banners. Root README/architecture and new `docs/README.md` provide active navigation. No runtime module, prototype, mockup, application function or migration is deleted. Git preserves original content and revertability.

Before: current instructions and historical checkpoints mixed directly in `docs/`, no active module index. After the documentation PR: active `docs/README.md` + architecture/quality/release contracts, historical records under indexed `docs/archive/2026-10/`, existing modules/reviews/runbooks in their established locations. Detailed original tracked paths are in `audits/2026-12-04/repository-inventory.json`; exact move/retention manifest is in PR #118. `.gitignore` already excludes dependencies, builds, reports, env secrets, dumps/backups and browser results; no evidence justified unrelated exclusion changes.

## Phased review plan

1. Baseline PR: this assessment, inventory/evidence and actionable queue; no runtime or hosted changes.
2. Repository/documentation PR: searchable archive manifest/index, canonical navigation and verified reference updates; avoid aesthetic module moves.
3. Security PR: retired sandbox access removal in migration/tests, separately review any other confirmed compatible fix. No hosted apply.
4. Testing/operations PR: extend existing Node/Playwright/GitHub Actions for practical workload, resilience, cross-engine and recovery evidence. Preserve existing gates; scheduled isolated extended checks, release critical checks and non-destructive post-deploy smoke.
5. File-release coverage PR: adopt unchanged existing private-file source into the established guarded lifecycle, preserve JWT policy and pin its tested Deno dependencies. No hosted release in this audit.

Every measurement must identify commit, environment, dataset, workload, duration and actual outcome. Pending manual acceptance or inaccessible configuration stays pending; passing CI alone never changes this verdict to GO.

References: [ASVS 5.0](https://asvs.owasp.org/), [OWASP API Top 10 2023](https://api-security.owasp.org/editions/2023/en/0x11-t10/), [RLS advisor](https://supabase.com/docs/guides/database/database-linter?lint=0013_rls_disabled_in_public), [password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).


## Original review delivery record (superseded above)

| Phase | PR | Commit / verification |
| --- | --- | --- |
| Baseline catalogue/readiness | [#117](https://github.com/iamsudiptasaha/garments_erp/pull/117) | Assessment/evidence branch; prior evidence commit `e0b9cf25e83a5fa6fecc71814d6f62759fc3442e` [CI #368 passed](https://github.com/iamsudiptasaha/garments_erp/actions/runs/47280657424). Final docs commit and exact-head CI are recorded in the PR |
| Documentation/archive | [#118](https://github.com/iamsudiptasaha/garments_erp/pull/118) | `a2bb1c49e94a20c766b4b5e56c5aabad0a006004`; [CI #362 passed](https://github.com/iamsudiptasaha/garments_erp/actions/runs/47265664685) |
| Retired sandbox browser boundary | [#119](https://github.com/iamsudiptasaha/garments_erp/pull/119) | `90f79b7ef4799f728b23b04da5109c78dd098229`; [CI #363 passed](https://github.com/iamsudiptasaha/garments_erp/actions/runs/47266248155); local actual-role regression passed |
| Test/operations framework | [#120](https://github.com/iamsudiptasaha/garments_erp/pull/120) | `e1c58c2f72339bc2905b7d9f9b49db7d565d93d4`; [exact-source CI #366 passed](https://github.com/iamsudiptasaha/garments_erp/actions/runs/47278905940); measured results below |
| Private-file managed release coverage | [#121](https://github.com/iamsudiptasaha/garments_erp/pull/121) | `f3f7f81a14242c35246b996f629f73fdebd0a255`; local quality/coherence, 191 unit and 26 helper tests pass; exact-head CI tracked in PR |

These are independent branches from dev, not a combined runtime/database/reorganization changeset. Source updates are not deployed remediation. The owner-retired sandbox migration remains unapplied to hosted Supabase. No PR merged, no deployment triggered and no hosted database mutation performed by this audit.

Additional critical Firefox/WebKit ERP/QR acceptance: 48 passed locally. Full additional-engine fixture run exposed test portability issues (Firefox constructor clipboard payload, fractional screenshot clipping and multi-page scenario timing); each is investigated without disabling assertions. Physical-device and full production capacity conclusions remain pending.

The new framework extends existing tools with guarded mixed RPC load, actual timeout/disconnect tests, public-schema-inclusive synthetic restore with counts/digests/definitions/role-access checks, weekly isolated extended checks and non-destructive native health visibility. It deliberately does not invent SKU transaction distributions or claim synthetic direct-database latency includes browser/Auth/network overhead.


## Measured capacity and recovery evidence

Full sanitized measurements, including unsuccessful runs, are in [measurements.json](audits/2026-12-04/measurements.json). Environment: task-owned local Supabase PostgreSQL 17.11.0.006, Node 26.9.0 on a shared macOS host, concurrent browser/build activity during portions of the experiment. Actual fixture: 14 Items, 21 Jobs, zero sellable products. Local max_connections is 100, whereas the hosted audit observed 60. This is not a production-equivalent sizing experiment.

| Local phase | Fabric read p95 | Production read p95 | Billing read p95 | Colour write p95 | Unexpected failures | Outcome |
| --- | --- | --- | --- | --- | --- | --- |
| Initial 4-worker smoke | 22 ms | 98 ms | 13 ms | 41 ms | 0 | PASS, tiny fixture only |
| 15 workers / 30 s | 145 ms | 373 ms | 149 ms | 2,208 ms | 0 | FAIL write threshold |
| 30 workers / 30 s requested | 1,000.02 ms | 3,729 ms | 2,233 ms | 11,144 ms | 26 writes | FAIL |
| 50 workers / 30 s | 3,872 ms | 3,117 ms | 3,765 ms | 8,020 ms | 68 writes | FAIL |
| 15 workers / 5 minutes | 492 ms | 894 ms | 273 ms | 1,620 ms | 50 across operations | FAIL zero-error criterion |
| 4-worker diagnostic repeat | 547 ms | 868 ms | 1,329 ms | 1,440 ms | 0 | FAIL Billing read threshold; shared-host variability |

Percentiles/throughput/resources and actual elapsed durations are preserved in JSON; the 30-worker phase also incurred connection/setup delay. Failures in the first exploratory harness were aggregated without SQLSTATE diagnostics; the final harness adds sanitized error-code counts and counts success only after persistence verification. That improvement does not retroactively identify the earlier errors or turn failed results into a pass. One account can serialize work differently from 15/30/50 distinct employees. Repeat with distinct synthetic identities, realistic SKU/transaction distributions and HTTP pooling before accepting capacity. Do not relax the owner's thresholds or substitute a green unit suite.

Recovery: enhanced isolated rehearsal completed its dump/create/restore/verify interval in 3 seconds. PostgreSQL's pretty deparser normalizes equivalent associative boolean parentheses so round-trip formatting is not confused with altered constraints. Routine definition digests and effective browser execute/read access, table RLS flags and row digests, and constraint definitions all match. This includes public ERP functions and grid preferences omitted from the previous synthetic backup. It does not prove production backup availability, a 24-hour recovery point, private object recovery, a 4-hour disaster response or a 30-minute reviewed release rollback.

The source changes follow Modern Web Guidance within the existing design contract. No library/theme change, global session setting change, hosted permission change, production data mutation or paid infrastructure expansion was made. The only retained product UI fix focuses the existing image trigger before its native dialog opens, preserving reliable Safari focus return on Escape and Close.

Final framework CI #366 independently passed the small four-worker smoke with zero failures (p95 Fabric 65 ms, Production 126 ms, Billing 11 ms, Colour write 115 ms). Its restore reconciled 189 tables, 303 routines and 700 constraints in 2 seconds; the local service-schema bootstrap contained two additional tables, so the local 191-table/3-second result is reported separately. Neither environment certifies production recovery or high-volume capacity. Required CI passing does not override the remaining failed extended acceptance criteria or the low reporting advisory.
