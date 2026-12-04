# Private file handler managed release

## Confirmed deployed discrepancy

Read-only source inspection on 4 December 2026 found `erp-files` v4 ACTIVE with `verify_jwt=true`. Its content-signature helper matches Git byte for byte; its handler does not. The hosted handler supports the older `begin_file_upload` path but lacks the repository's reviewed `requestId`/`stage_file_upload` branch and record-scoped `read_linked_file` selection. The SDK is already 2.118.0 in both. This is confirmed source drift, not proof that an unauthorized upload succeeded. Local browser acceptance of current source cannot establish that the old hosted handler implements the same behavior.

The same source audit found managed `erp-accounts` v9 and `reporting` v2 byte-identical to their repository source/config files. All seven unmanaged admin v4 handlers and their shared implementation match the repository's 410 tombstones, with no Auth administration calls. Retain those compatibility responses; this change neither adopts nor deletes them.

## Reviewed lifecycle change

`supabase/functions/deployments.json` changes only `erp-files` from unmanaged to active, with JWT verification retained and an anonymous POST `{}` probe requiring 401. Existing main-only GitHub Actions release guards, environment credentials, project allowlist, current-commit check and migration-before-function-before-portal ordering remain authoritative. This PR is the explicit lifecycle adoption for review; it does not authorize or perform a hosted release by itself.

The existing `functionChanged` comparison includes the lifecycle manifest, so adoption triggers a release even when the handler already existed unchanged in the last published Git tree. A regression uses real temporary Git commits to prove this case. Manifest changes currently trigger the comparison for all active managed functions, so the first reviewed release may also republish unchanged accounts/reporting source under the existing policy. No JWT policy, global Auth/session setting, reporting registry, private bucket or business ownership boundary is changed.

The file handler's current source is deliberately unchanged. Reviewed upload request identity, retry/finalization and record-scoped read behavior already exist and are covered by the local authenticated attachment suite; this restores deployment coverage for that existing implementation. The new Deno lock/config pins its current SDK/dependencies. CI checks frozen types/audits and the attachment runner now uses this function's frozen lock instead of `--no-lock`.

## Release acceptance and recovery

Do not deploy from a local CLI or dashboard. After review through dev/main, the existing production job applies prerequisite migrations first, publishes the managed function, checks anonymous rejection and ACTIVE metadata with `verify_jwt=true`, then publishes/verifies the portal. No release is performed by this audit.

Before approving release, review the current file handler against the database upload ledger/route contracts and old-client compatibility. Run the existing disposable Auth/TOTP/private Storage browser acceptance: new/existing records, selection before Review, cancel, Confirm, exact saved-byte upload/open/download, replacement/removal, retries, ownership/RBAC denial and all registered slots. The standard CI job already executes these workflows; use its operation-by-state evidence rather than treating a 401 probe as full attachment acceptance.

After release, inspect hosted source/version/config and migration ledger read-only, then perform the separately authorized affected workflow acceptance. Do not use real confidential attachments as test fixtures. Generic `file_read` compatibility remains in current source when no linked target is supplied; no endpoint/parameter is removed.

For a regression, prepare a reviewed code revert or forward fix through the same Actions process, preserving database migration history and attachment associations. Do not delete buckets/objects or rewrite the upload ledger to roll back code. Returning the registry to unmanaged alone does not roll back a hosted function; a reviewed compatible source release is required. The production-readiness NO-GO remains until source parity is restored by an authorized release and outstanding acceptance criteria are met.
