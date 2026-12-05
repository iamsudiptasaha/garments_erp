# Quality and verification

Use `.nvmrc` and the locked dependency manifests. The current executable source of truth is [ERP CI](../.github/workflows/verify.yml), not historical test counts.

```sh
npm --prefix fabric-poc ci
npm --prefix fabric-poc run quality
node database/test-access-catalogue.mjs
node --test scripts/ci/*.test.mjs
node scripts/ci/check-reporting-docs.mjs
npm --prefix fabric-poc run e2e
```

`quality` checks database/UI coherence and ownership, TypeScript, ESLint, Prettier, Knip, duplication, domain tests and Vite build. Every UI/backend change requires coherence. Shared UI changes also require the design reference's visual/interaction checks. Reporting changes require catalogue documentation and tests in the same changeset. Do not suppress failures or weaken gates.

Default browser tests run Chromium against local synthetic fixtures. Use CI's explicit demo Vite environment before building the fixture bundle. Tests requiring the local Challan/Billing runners skip without their isolated prerequisites; a skip is not live workflow acceptance. Real authenticated browser/HTTP persistence tests run separately in the disposable database job.

The database job replays a schema baseline and later immutable migrations; tests grants/RLS/guarded RPCs, constraints, atomicity, concurrency, Auth/TOTP, private Storage and selected browser workflows; rehearses migration recovery and synthetic backup restoration; and lints functions. `scripts/ci/assert-test-db.mjs` rejects hosted targets. Never use a production database or real attachments as test fixtures.

Dependencies/secrets checks audit all three npm lockfiles, locked Deno service dependencies and redacted full Git history. Extended CodeQL findings feed the release gate. Tests use no paid scanning service. Known advisory status must be measured from the current lockfiles; the old FortuneSheet/uuid finding is historical evidence, not a current unresolved advisory without a new scan.

The production job runs only after all required jobs succeed on a push to main, with production environment credentials, project/commit allowlists, migration handling and hosted verification. Branch protection/environment reviewers require independent configuration verification; successful YAML checks cannot prove those settings.

[Historical quality implementation evidence](archive/2026-10/code-quality.md) retains initial counts, probes and design context. It is not current status. Type checks do not fully cover legacy JavaScript, Knip cannot identify external consumers, and passing CI does not prove production readiness.
