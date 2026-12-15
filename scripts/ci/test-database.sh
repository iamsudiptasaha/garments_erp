#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
export TEST_DATABASE_URL="${TEST_DATABASE_URL:-postgresql://postgres:postgres@127.0.0.1:55422/postgres}"
node scripts/ci/assert-test-db.mjs
container=${ITEM_HIERARCHY_TEST_CONTAINER:-supabase_db_garments-erp-ci}
database=$(node -p "new URL(process.env.TEST_DATABASE_URL).pathname.slice(1)")
# Fixed container name and no remote flags. Production URLs/keys are never accepted.
node database/ci/seed.mjs /tmp/erp-ci-seed.sql
docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1 < database/ci/baseline.sql >/tmp/erp-ci-baseline.log
for migration in supabase/migrations/*.sql; do
  version=$(basename "$migration" | cut -d_ -f1)
  if [[ "$version" > 20261029201541 ]]; then
    if [[ "$version" == 20261108090000 ]]; then
      while IFS= read -r line; do
        if [[ "$line" == '\ir ../../supabase/migrations/20261108090000_sellable_product.sql' ]]; then
          cat "$migration"
        else
          printf '%s\n' "$line"
        fi
      done < database/tests/sellable-product-backfill.sql |
        docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1 >/tmp/erp-ci-migration.log
    else
      if [[ "$version" == 20261129143925 ]]; then
        node database/ci/seed.mjs /tmp/erp-ci-catalogue.sql --catalogue-only --before-item-hierarchy
        docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1 < /tmp/erp-ci-catalogue.sql >/tmp/erp-ci-catalogue.log
        bash scripts/ci/test-item-migration-release.sh
        docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1 < database/tests/item-hierarchy-conflict-before.sql >/tmp/erp-ci-hierarchy-conflict-before.log
        if docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1 < "$migration" >/tmp/erp-ci-hierarchy-conflict.log 2>&1; then
          echo 'FAIL: ambiguous Item hierarchy migration was accepted' >&2
          exit 1
        fi
        grep -q 'Resolve orphan/shared variants' /tmp/erp-ci-hierarchy-conflict.log
        docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1 < database/tests/item-hierarchy-conflict-after.sql >/tmp/erp-ci-hierarchy-conflict-after.log
      fi
      if [[ "$version" == 20261203191924 ]]; then
        bash scripts/ci/test-employee-document-migration.sh --correction
      fi
      if [[ "$version" == 20261203174759 ]]; then
        bash scripts/ci/test-employee-document-migration.sh
      fi
      if [[ "$version" == 20261202183445 ]]; then
        bash scripts/ci/test-shared-item-migration.sh
      fi
      if [[ "$version" == 20261129143927 ]]; then
        docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1 < database/tests/item-pricing-legacy-before.sql >/tmp/erp-ci-legacy-price-before.log
      fi
      if [[ "$version" == 20261203184107 ]]; then
        bash scripts/ci/test-reporting-migration.sh
      fi
      docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1 < "$migration" >/tmp/erp-ci-migration.log
      if [[ "$version" == 20261129143927 ]]; then
        docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1 < database/tests/item-pricing-legacy-after.sql >/tmp/erp-ci-legacy-price-after.log
      fi
      if [[ "$version" == 20261130060205 ]]; then
        docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1 < database/tests/item-access-catalogue-after.sql >/tmp/erp-ci-item-catalogue-after.log
      fi
    fi
  fi
done
docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1 < /tmp/erp-ci-seed.sql >/tmp/erp-ci-seed.log
bash scripts/ci/test-inventory-migration.sh
bash scripts/ci/test-sandbox-boundary.sh
bash scripts/ci/test-legacy-search-paths.sh
bash scripts/ci/test-edition-backfill.sh
node fabric-poc/integration/database-check.mjs
node fabric-poc/integration/dyeing-edition-concurrency.mjs
node fabric-poc/integration/fabric-er-concurrency.mjs
node fabric-poc/integration/account-security.mjs
node fabric-poc/integration/employee-security.mjs
node fabric-poc/integration/contact-primary.mjs
node fabric-poc/integration/bank-account-types-concurrency.mjs
# Existing contracts run in the isolated database only.
for sql in database/tests/access-schema-boundary.sql database/tests/grid-preferences.sql database/tests/raw-material-transactions.sql database/tests/inventory-approved.sql database/tests/dyed-bill-verification.sql database/tests/production-hub-and-review-ownership.sql database/tests/production-scoped-validation.sql database/tests/production-atomic-handover.sql database/tests/item-qr-access.sql database/tests/item-batch-number.sql database/tests/finished-products.sql database/tests/item-hierarchy-produced.sql database/tests/shared-item-lock.sql database/tests/billing-packing-dispatch.sql database/tests/production-workspace.sql database/tests/production-part-details.sql database/tests/bounded-workspaces.sql database/tests/lab-dip-status-items.sql database/tests/contact-primary.sql database/tests/contacts-workspace.sql database/tests/contact-purpose-workspace.sql database/tests/contact-purpose-contacts.sql database/tests/bank-account-types.sql database/tests/fabric-reference-contract.sql database/tests/dyeing-edition-groups.sql database/tests/fabric-er-remediation.sql database/tests/fabric-er-schema.sql database/tests/live-fabric-access.sql database/tests/fabric-validation-scope.sql database/tests/private-file-storage.sql database/tests/bucket-lifecycle.sql database/tests/file-upload-routes.sql database/tests/reviewed-attachments.sql; do
  { echo "select set_config('request.jwt.claims','{\"aal\":\"aal2\",\"amr\":[{\"method\":\"password\"}],\"session_id\":\"10000000-0000-4000-8000-000000000001\"}',false);"; cat "$sql"; } | docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1 >/tmp/erp-ci-contract.log
done
{ sed '/^\\ir transferable-materials-fixture.sql$/r database/tests/transferable-materials-fixture.sql' database/tests/transferable-materials.sql | sed '/^\\ir transferable-materials-fixture.sql$/d'; } |
  docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1 >/tmp/erp-ci-transferable.log
node fabric-poc/integration/transferable-materials.mjs
{ sed '/^\\ir challan-fixture.sql$/r database/tests/challan-fixture.sql' database/tests/challan-documents.sql | sed '/^\\ir challan-fixture.sql$/d'; } |
  docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1 >/tmp/erp-ci-challan.log
# Validate the real-browser prerequisites transactionally before Auth/Storage acceptance.
{ echo 'begin;'; cat database/tests/attachment-browser-fixture.sql database/tests/challan-fixture.sql database/tests/attachment-browser-workflow-fixture.sql; echo 'set constraints all immediate; rollback;'; } |
  docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1 >/tmp/erp-ci-attachment-prerequisites.log
node fabric-poc/integration/production-security.mjs
node fabric-poc/integration/item-hierarchy.mjs
node fabric-poc/integration/readiness-resilience.mjs
node fabric-poc/integration/readiness-load.mjs
bash scripts/ci/test-production-migration.sh
# Restore rehearsal for a synthetic application backup; never downloads production backups.
node fabric-poc/integration/readiness-recovery.mjs capture
recovery_started=$(date +%s)
docker exec "$container" pg_dump -U postgres -d "$database" -Fc -n auth -n storage -n garments_erp -n garments_access -n public > /tmp/erp-ci-backup.dump
docker exec "$container" createdb -U postgres --template=template0 erp_ci_restore
docker exec "$container" psql -U postgres -d erp_ci_restore -v ON_ERROR_STOP=1 -c 'drop schema public; create schema extensions; create extension if not exists pgcrypto with schema extensions; create extension if not exists "uuid-ossp" with schema extensions;' >/tmp/erp-ci-restore-reset.log 2>&1
docker exec -i "$container" pg_restore -U supabase_admin -d erp_ci_restore --no-owner --exit-on-error < /tmp/erp-ci-backup.dump >/tmp/erp-ci-restore.log 2>&1
docker exec "$container" psql -U postgres -d erp_ci_restore -v ON_ERROR_STOP=1 -c "do \$\$ begin if (select count(*) from garments_access.app_user)<>2 then raise exception 'Synthetic restore count mismatch';end if;end \$\$;" >/tmp/erp-ci-restore-check.log
node fabric-poc/integration/readiness-recovery.mjs verify
recovery_seconds=$(( $(date +%s) - recovery_started ))
printf 'Synthetic schema backup/restore rehearsal: %s seconds (excludes hosted backup retrieval and Storage bytes)\n' "$recovery_seconds"
if (( recovery_seconds > 14400 )); then echo 'Synthetic recovery exceeded the 4-hour RTO' >&2; exit 1; fi
echo 'PASS isolated schema replay, security/transactions/concurrency, and synthetic backup restore'
