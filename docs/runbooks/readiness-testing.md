# Production readiness verification

This framework extends existing Node, pg, Playwright and GitHub Actions tooling. It never targets hosted databases and adds no service or recurring subscription. Owner targets: 15 concurrent launch users, capacity 30, stress 50; standard read p95 ≤1 second, write ≤2 seconds, normal page load ≤3 seconds; availability 99.5%; RTO 4 hours, RPO 24 hours, code rollback 30 minutes.

## Execution frequency

- Every PR/push: existing quality, full Chromium, dependency/secret/CodeQL, disposable database, Auth/Storage/attachment and transaction gates remain. Critical existing ERP/QR fixtures also run Firefox and WebKit. New direct-RPC smoke runs four concurrent workers; resilience tests exercise actual guarded RPCs and database connection loss.
- Weekly Monday 03:17 UTC: the same workflow performs full Firefox/WebKit fixtures and additional paced 15/30/50/15-worker database phases: 30 seconds each, then five minutes at 15. Scheduled events cannot deploy; production job still requires a main push. GitHub failure notifications go to repository subscribers; verify an accountable owner receives them.
- Production release: existing complete gate, migration compatibility checks and managed function probes, then commit-verified HTTPS health. No gate is removed or bypassed.
- Post-deployment: existing verification covers public entry points, nosniff and exact release commit. It is not continuous uptime measurement.

## Capacity methodology and limitations

`fabric-poc/integration/readiness-load.mjs` first applies the existing local database guard. It measures full transaction wall time, including role/claim setup, guarded RPC, commit and result decoding. Closed-loop workload is 75% reads (Fabric snapshot, Production workspace, Billing summary) and 25% reviewed Colour edits using real optimistic revisions and per-worker independent records. Committed Colour values are checked through another connection. Only synthetic fixtures are created; teardown removes those exact record IDs. Audit evidence remains in the disposable database. One seeded account is used to avoid pretending test JWT claims exercise GoTrue concurrent authentication.

Reports contain operation-specific p50/p95/p99, successes/failures, successful throughput, dataset Item/Job/sellable-product counts and pass/fail against owner thresholds. No row content, URLs, credentials or raw exception messages are emitted. `/tmp/erp-readiness-load.json` is retained for seven days by Actions. Zero successful measurements is a failure, never a pass. All unexpected operation/infrastructure failures fail the gate. Percentiles use nearest rank.

This is a direct PostgreSQL RPC benchmark, **not** end-to-end HTTP/browser latency or overall production capacity proof. It is a synthetic small-dataset baseline, not five years of realistic transactions. 50 direct sessions plus platform/background sessions may exceed the hosted 60-connection limit; browser concurrency normally uses HTTP/PostgREST pooling and must not be equated to direct session count. Do not expand paid infrastructure based on this experiment alone.

For the 50,000 SKU/month envelope, identify authoritative SKU/Variant/Item semantics and transaction fanout before generating growth fixtures. Five years implies up to three million newly created SKUs before retention, but cannot determine Item/Job/Billing row counts without business distribution. Populate synthetic foreign-key-complete records with realistic stage/size/line distributions, then repeat 15/30/50 HTTP/browser tests. Record CPU, memory, connection headroom, query plans, API payload size, throughput and error-rate breakpoints. Do not claim the full target passed from this initial smoke. A five-minute sustained check is not a multi-hour soak. A later approved stress run must establish saturation and recovery instead of merely stopping at a green small workload.

Local commands after the normal isolated replay:

```sh
TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55422/postgres node fabric-poc/integration/readiness-resilience.mjs
TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55422/postgres node fabric-poc/integration/readiness-load.mjs
READINESS_EXTENDED=1 TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55422/postgres node fabric-poc/integration/readiness-load.mjs
E2E_EXTENDED=1 npm --prefix fabric-poc run e2e -- --workers=2 --project=firefox --project=webkit
```

Use the actual `test-database.sh` target guard/container configuration; never substitute a hosted URL or production credentials.

## Resilience and recovery

`readiness-resilience.mjs` uses actual `erp_grid_preferences` with its authenticated ownership boundary. It verifies rollback after server statement timeout, cross-account denial with no writes, duplicate retry retaining one keyed record, acknowledged commit surviving connection termination, and uncommitted changes rolling back after connection termination. It terminates only backend PIDs it created in the disposable database. Existing production/fabric/stock concurrency and atomicity suites remain necessary; preference writes alone do not prove manufacturing transaction correctness.

The existing schema backup/restore now prints elapsed seconds and fails beyond four hours. This measures the synthetic dump/create/restore/assert interval only. It excludes production backup retrieval, operator response, DNS/deployment, Storage object bytes and replay of external integrations. It cannot establish production RTO/RPO. The dump now includes public RPCs/preferences as well as application/Auth/Storage metadata schemas. Verification reconciles all synthetic table row counts/digests, routine signatures and constraints, including audit rows; actual Storage bytes still require a real recovery drill. No production dump is stored in Git/Actions artifacts.

## Remaining manual acceptance

Real Windows/macOS/Android/iOS devices, QR camera/scanner launch, touch/keyboard, file selection and exact saved-byte open/download/replacement/removal on new/existing records, print/PDF output, low-power devices and constrained networks still require results. Playwright Firefox/WebKit on a runner is engine emulation, not physical Safari/iOS or OS certification. Existing responsive screenshots are review evidence, not a WCAG 2.2 AA audit. Perform keyboard/focus, names/labels, contrast, zoom/reflow and screen-reader checks against the shared design contract.

Measure real browser navigation-to-usable-page p95 ≤3 seconds separately with authenticated synthetic accounts; API/database latency cannot substitute for it. Validate expired sessions, slow/offline retries, external mail/reporting errors and partial-release rollback using isolated services before launch. Record PASS/FAIL/NOT IMPLEMENTED/NOT TESTED per workflow rather than aggregate certification.

## Discovered compatibility findings

The first complete Firefox/WebKit fixture run had 344 passes, 4 conditional fixture skips and 16 failures; targeted rechecks cleared ten after portable clipboard data, computed visual comparison and workflow timing corrections. WebKit's middle-button automation, `<col>` computed width and pointer-button focus exposed three further issues: modified native link activation now covers the standard new-tab action, the grid test measures the visible header width, and image expansion explicitly focuses its native trigger before `showModal()` so Escape/Close restores it on Safari. All three passed focused WebKit verification; all 180 Chromium tests passed, with two conditional skips.

Follow-up diagnosis on 4 December resolved the remaining three failures as fixture hit-testing/scrolling problems, with no product code change. The Dyeing Program fixture clicked a data cell clipped by the native dialog; explicitly scrolling the grid into view and asserting the editor is in the viewport retains the actual quantity, protected identity and zero-save checks. The Firefox prototype drag began at a clipped card point that hit its lane header; scrolling/hover-hit-testing the visible card body gives the existing drag sensor the intended gesture. Both targeted scenarios pass Chromium/Firefox/WebKit (six passes total). The Program fixture also uses standards-mode HTML, matching production. Full affected-file regressions and CI remain required.

The prototype remains excluded from production builds and is not an independent public-launch blocker. These fixture fixes do not prove physical Safari/iOS, camera, printing or realistic browser-page latency acceptance. All old business assertions remain; no failed case is skipped, no protected-cell guard is bypassed, and no drag/grid library or save behavior is changed. Modern Web Guidance informed investigation within the existing UI contract.

Combined CI additionally exposed a Firefox shared-session logout redirect delay. WorkspaceGate now handles the provider's existing SIGNED_OUT event directly, invalidates pending access reads and returns to the existing sign-in route without reacquiring the Auth lock. Global session settings and server validation remain unchanged. The unchanged cross-tab ERP/QR logout case passed fifteen repetitions (five per engine) locally; full combined CI must confirm this head.
