#!/usr/bin/env bash
# Fresh local database + real GoTrue/PostgREST, separate from the running CI stack.
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
work=$(mktemp -d)
container=supabase_db_garments-erp-ci
database=session_monitor_test_$$
cleanup() {
 result=$?
 if [[ -n "${vite_pid:-}" ]]; then kill "$vite_pid" 2>/dev/null || true; fi
 for service in "${auth_id:-}" "${rest_id:-}"; do
  if [[ -n "$service" ]]; then docker rm -f "$service" >/dev/null 2>&1 || true; fi
 done
 if [[ "$result" != 0 ]]; then tail -c 8000 "$work/replay.log"; fi
 docker exec "$container" dropdb -U postgres --if-exists "$database" >/dev/null 2>&1 || true
 rm -rf "$work"
 exit "$result"
}
trap cleanup EXIT
query() { docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1 >>"$work/replay.log" 2>&1; }
docker exec "$container" pg_dump -U postgres -d postgres --schema-only -n auth -n storage -n extensions |
 awk '!(/^CREATE TRIGGER / && / ON auth.users / && /EXECUTE FUNCTION garments_access[.]/ || /^CREATE TRIGGER erp_session_end BEFORE DELETE ON auth[.]sessions FOR EACH ROW EXECUTE FUNCTION garments_access[.]capture_session_end[(][)];$/)' > "$work/auth.sql"
docker exec "$container" createdb -U postgres "$database"
docker exec -i "$container" psql -U supabase_admin -d "$database" -v ON_ERROR_STOP=1 < "$work/auth.sql" > "$work/replay.log" 2>&1
query <<'SQL'
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
SQL
query < database/ci/baseline.sql
for migration in supabase/migrations/*.sql; do
 version=${migration##*/}; version=${version%%_*}
 [[ "$version" > 20261029201541 ]] || continue
 query < "$migration"
done
node database/ci/seed.mjs "$work/seed.sql"
query < "$work/seed.sql"
# Exercise the existing assertions through their extended local-only target safeguard.
SESSION_TEST_DB="postgresql://postgres:postgres@127.0.0.1:55422/$database" node fabric-poc/integration/session-monitor-sql.mjs
for contract in access-schema-boundary private-file-storage file-upload-routes reviewed-attachments bucket-lifecycle grid-preferences; do
 { echo "select set_config('request.jwt.claims','{\"aal\":\"aal2\",\"amr\":[{\"method\":\"password\"}],\"session_id\":\"10000000-0000-4000-8000-000000000001\"}',false);"; cat "database/tests/$contract.sql"; } | query
 echo "PASS $contract SQL contract"
done
network=$(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{println $k}}{{end}}' "$container" | awk '$0!="bridge" && NF {print;exit}')
session_jwt_secret=$(openssl rand -hex 32)
session_password=$(openssl rand -hex 24)
query <<SQL
delete from auth.sessions;
delete from auth.mfa_factors where friendly_name='SQL fixture';
update auth.users set instance_id='00000000-0000-0000-0000-000000000000',aud='authenticated',role='authenticated',email_confirmed_at=now(),created_at=now(),updated_at=now(),confirmation_token='',recovery_token='',email_change_token_new='',email_change='',email_change_token_current='',reauthentication_token='',phone_change='',phone_change_token='',encrypted_password=extensions.crypt('$session_password',extensions.gen_salt('bf'));
insert into auth.identities(id,user_id,provider_id,provider,identity_data,created_at,updated_at) select gen_random_uuid(),id,id::text,'email',jsonb_build_object('sub',id,'email',email),now(),now() from auth.users;
SQL
docker exec "$container" pg_dump -U postgres -d postgres --data-only -t auth.schema_migrations |
 docker exec -i "$container" psql -U supabase_admin -d "$database" -v ON_ERROR_STOP=1 >> "$work/replay.log" 2>&1
rest_id=$(docker run -d --network "$network" -p 127.0.0.1::3000 -e "PGRST_DB_URI=postgres://authenticator:postgres@$container:5432/$database" -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon -e "PGRST_JWT_SECRET=$session_jwt_secret" public.ecr.aws/supabase/postgrest:v16.5)
auth_image=$(docker inspect -f '{{.Config.Image}}' supabase_auth_garments-erp-ci)
auth_id=$(docker run -d --network "$network" -p 127.0.0.1::9999 -e API_EXTERNAL_URL=http://localhost:9999 -e GOTRUE_SITE_URL=http://localhost:9999 -e GOTRUE_API_HOST=0.0.0.0 -e GOTRUE_API_PORT=9999 -e GOTRUE_DB_DRIVER=postgres -e GOTRUE_DB_MIGRATIONS_PATH=/usr/local/etc/auth/migrations -e "GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:postgres@$container:5432/$database" -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e "GOTRUE_JWT_SECRET=$session_jwt_secret" -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MFA_TOTP_ENROLL_ENABLED=true -e GOTRUE_MFA_TOTP_VERIFY_ENABLED=true "$auth_image")
rest_host=$(docker port "$rest_id" 3000/tcp)
auth_host=$(docker port "$auth_id" 9999/tcp)
for attempt in {1..30}; do
 if curl --silent --fail "http://$auth_host/health" >/dev/null && curl --silent --fail "http://$rest_host/" >/dev/null; then break; fi
 sleep 1
done
VITE_SUPABASE_URL=https://erp-session-local.invalid VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_session_fixture node fabric-poc/node_modules/vite/bin/vite.js fabric-poc --host 127.0.0.1 --port 18778 --strictPort > "$work/vite.log" 2>&1 &
vite_pid=$!
for attempt in {1..30}; do
 if curl --silent --fail http://127.0.0.1:18778/access.html >/dev/null; then break; fi
 sleep 1
done
SESSION_TEST_DB="postgresql://postgres:postgres@127.0.0.1:55422/$database" SESSION_AUTH_HOST="$auth_host" SESSION_REST_HOST="$rest_host" SESSION_PASSWORD="$session_password" node fabric-poc/integration/session-monitor-http.mjs
