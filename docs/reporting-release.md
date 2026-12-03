# Reporting Gateway source and release

Read-only hosted audit on 4 December 2026 found `reporting` v1 (`verify_jwt=false`) and `public.get_lab_dip_report()` outside Git-controlled source/history. The gateway uses `REPORTING_ACCESS_TOKEN`, a fixed RPC registration, six-column CSV and string formula protection. The SQL is STABLE, SECURITY INVOKER, empty search_path; owner and service_role alone can execute. Hosted source relations already grant service-role reads. No hosted changes or token rotation were performed.

The migration captures the exact query with CREATE OR REPLACE, preserving an existing function’s identity/dependants. It revokes PUBLIC/anon/authenticated execution, grants service-role execution and supplies SELECT on the eight source relations (including the current-version view) for fresh replay. Existing broader service-role grants remain unchanged; browser access is not expanded. Database tests cover both absent and independently captured manual definitions, OID/definition preservation, five synthetic rows across left joins, edition/version order, current status, nulls and actual SET ROLE denial.

`supabase-edge-function.md` is the reporting-only API catalogue. `supabase/functions/reporting/reports.json` is the closed registry: fixed RPC, typed parameter definitions and ordered output columns. Add a predefined read-only PostgreSQL function, register it, document and test it. Only registered parameter names are forwarded. Extra query keys retain the old ignored behaviour. The current Lab Dip query has no report-specific inputs.

The existing production `scripts/ci/deploy-accounts.mjs` now reads `supabase/functions/deployments.json`; its account compatibility export remains. `erp-accounts` and `reporting` are active managed entries. `erp-files` and the seven legacy admin endpoints remain explicitly unmanaged, retaining their hosted JWT verification and existing deployment scope. They are not automatically adopted or redeployed. Source removal requires a reviewed retirement record with reason and intended hosted action; the script never deletes functions. A retirement entry alone does not disable a hosted endpoint: retire through a separately reviewed tombstone/release action.

The existing protected main-push release job retains its gate, current-main check, project allowlist, secret handling and pinned CLI. It applies pending migrations first, deploys changed managed functions relative to the last published portal release, then publishes the Worker. Failed or partial releases therefore retry pending changes; a missing published marker conservatively deploys active functions. An unavailable referenced commit blocks retirement verification. After each managed deployment (or unchanged entry), verify an anonymous HTTP 401 and ACTIVE hosted metadata with the expected function-specific JWT setting. No reporting secret is required in Actions; the existing hosted secret persists.

CI validates all catalogue fields, registered-report coverage, removed-report status, and changes to reporting source, registry, reporting-specific deployment settings and SQL referencing registered RPCs. It compares both previous/current registries against the PR base (or previous push commit); operational-only changes do not require reporting documentation. Tests exercise real temporary Git changesets. These deterministic structural checks do not assess the prose’s business accuracy, which remains a review responsibility.

Verification commands:

```sh
npm --prefix fabric-poc run quality
node --test scripts/ci/*.test.mjs
node scripts/ci/check-reporting-docs.mjs
npx --yes deno@2.9.6 check --frozen --config supabase/functions/reporting/deno.json supabase/functions/reporting/index.ts scripts/ci/serve-reporting-local.ts
```

The normal isolated database job runs fresh schema replay, manual reconciliation and real HTTP -> service-role RPC -> CSV integration using synthetic local credentials. It also retains all existing database, Auth, Storage, concurrency and restore checks. Report unit tests cover token rejection, registry dispatch, typed inputs, exact CSV escaping/CRLF/nulls and formula protection.

Release only after review through dev and main via the established GitHub Actions job. No production merge, deployment, SQL mutation or token rotation is included in this PR. Production valid-token/Google Sheets verification remains a post-release read-only operator check using the existing secret; do not paste it into logs, Git or chat. The locked SDK matches hosted 2.49.4; audit currently reports one low advisory, with no moderate/high/critical advisories.
