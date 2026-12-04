# Retired sandbox browser access

Owner confirmed `erp_sandbox` retired during the 4 December 2026 readiness audit and authorized preparation of a reviewed access-removal migration. **No hosted execution is authorized by this document.** Release only through reviewed dev/main and existing GitHub Actions.

## Evidence and scope

Read-only catalogue inspection found twelve postgres-owned tables with RLS disabled, anon/authenticated CRUD grants, authenticated schema USAGE and no anon schema USAGE. Therefore authenticated direct database operations are authorized by grants without RLS; anonymous exposure was not established. Schema is not part of canonical fresh replay. Repository reference absence does not prove lack of external consumers; owner retirement confirmation supplies that decision.

Migration `20261204041830_retire_sandbox_browser_access.sql` is a no-op when the schema is absent. When present it revokes PUBLIC/anon/authenticated schema, relation, sequence and routine privileges, enables table RLS, and removes postgres-owned schema-specific future grants. It preserves all rows, object identities, foreign keys, indexes, service/owner access and applied migrations. No schema/table/function is dropped. Do not change `supasheet`, whose consumers remain uncertain and whose browser boundary was already revoked by an earlier migration.

PostgreSQL functions inherit PUBLIC execute by default. A per-schema default-privilege revoke cannot override that global default. The schema USAGE denial is the forward fence; this migration deliberately does not globally change function defaults outside the retired schema. Future privileged owners must not regrant browser schema access. Existing definer routines are additionally revoked. A service role/owner remains privileged and is not a browser client.

## Verification

`bash scripts/ci/test-sandbox-boundary.sh` accepts only the existing disposable database guard. A transaction creates synthetic parent/child records, reproduces broad authenticated read/write access, applies the migration twice, verifies rows/relationships and actual anon/authenticated denial for reads, writes, sequence and routines (including future routines), checks future table/sequence grants and rolls back. The full database replay still covers normal ERP/QR/reporting/attachments. Test success does not apply the migration to production.

After a separately authorized Actions release, inspect catalogue privileges/RLS and migration ledger read-only. Do not probe writes or delete production records to prove denial. Check legitimate ERP and external reporting smoke results.

## Recovery

Use a reviewed forward fix if an unknown consumer is discovered; do not rewrite/delete the migration. Objects and data are retained so no data restore is required solely to reverse the access fence. Capture exact pre-release ACLs/default ACLs and RLS flags in a restricted operator record before release. Restore only the identified consumer's minimum permissions through a new migration and CI, rather than automatically reinstating broad anon/authenticated grants. If an exact full rollback is explicitly approved, use the captured ACL/RLS state; the audit summary alone is not an exact ACL backup. Do not disable RLS or grant PUBLIC access as an incident shortcut.
