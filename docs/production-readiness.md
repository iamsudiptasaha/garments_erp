# Production readiness

Status: **NO-GO for public launch pending the acceptance gaps below.** This is an evidence ledger, not a security certification. Audit started 4 December 2026 from `dev` commit `38f097e66928cb511e69b74d3fbe6c84538f8115` in an isolated checkout. The shared working tree was preserved.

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

## Findings and remediation queue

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

## Test coverage and actual results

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


## Review delivery record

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
