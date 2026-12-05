# Production operations and incident acceptance

Use native Cloudflare request/error analytics, Supabase logs/database metrics and GitHub Actions run notifications. This change configures no paid service, rotates no credential, changes no hosted setting and appoints no assumed incident owner. An owner must verify access, recipients and retention before launch.

## Visibility and alerts

| Signal | Existing/native source | Required acceptance |
| --- | --- | --- |
| Portal availability and release identity | Post-deploy verifier; added weekly non-destructive public smoke | Confirm failure notification delivery. Weekly samples cannot measure 99.5% availability; establish native dashboard measurement window and appropriate alert frequency within current plan. |
| Account/reporting/file failures | Supabase Edge Function logs/metrics | Inspect counts/status/latency; do not export Authorization, recovery links, reporting query tokens, signed attachment URLs or business payloads. |
| Query latency/connections/locks | Supabase database metrics and pg_stat_statements | p95 reads 1 s/writes 2 s target; watch connection headroom, timeouts, temp spill and long lock waits. Current measured max_connections 60 is a hard resource constraint, not 60 browser users. |
| Failed release/migration | GitHub ERP CI gate/deployment job | Named operator receives failure, reads exact failed step, preserves immutable migration ledger and verifies actual hosted commit before retry. |
| Interrupted uploads | Files administration cleanup ledger | Operator checks pending/cleanup-required records and uses existing cleanup action; no direct Storage metadata deletion. No automatic cleanup job is represented as installed. |
| Backup health | Existing Supabase backup capabilities/retention | Confirm schedule, age ≤24 h, retrieval, Storage-byte coverage and isolated restore. A schema-only CI backup does not satisfy this. |

Do not log raw errors/payloads as a monitoring shortcut. Server-owned activity records identify authorized business actions; security/reliability telemetry should use event name, bounded status/code, duration and non-secret request correlation. Review the existing endpoint logs before claiming redaction coverage. Failed credential/account requests should retain generic user-facing responses.

## Incident procedure

1. Record UTC start, affected workflow, observed status and hosted release commit without copying credentials or record content.
2. Use native metrics to distinguish Auth/API/database/Storage/mailer/reporting failures and identify the failed Actions run. Stop retry storms through the existing UI's review/failure behavior; never bypass MFA, role guards, RLS, constraints or CI gates.
3. For code regression, prepare a reviewed revert retaining all applied migrations. Target restoration within 30 minutes through the same dev/main release process; measure actual approval/build/deploy/verification time during a rehearsal. No local/dashboard deployment shortcut.
4. For database regression, preserve transaction/audit evidence and migration ledger; use a reviewed compatible forward fix. A migration failure stops publication but earlier successful migrations may remain; validate old-portal compatibility. Never reset/repair hosted history to force green.
5. For disaster recovery, obtain the last verified backup and restore into an authorized isolated target first, including private object bytes and references. Validate constraints, inventory/quantity reconciliation, audit actors, Auth bindings and attachment digests. Target RTO ≤4 h and RPO ≤24 h; record measured backup timestamp/restore point and loss window. Authorize any production cutover separately.
6. Verify non-destructive health and commit marker, account/permission behavior and affected business workflows. Record incident resolution time, reconciled data, remaining limitations and follow-up.

## Outstanding owner acceptance

Verify production environment reviewers and branch protection via an administrator (audit integration lacks permission). Confirm who handles alerts, which existing backup plan meets RPO, actual retention/offsite coverage, physical recovery rehearsal, and native availability reporting. No recurring cost or infrastructure expansion is authorized by this runbook. The 4-hour/24-hour/30-minute goals remain unmet until measured under these operational conditions.
