#!/usr/bin/env bash
# Apply the 5 December 2026 security fixes to the existing hotel stack: the server-side
# temporary-password gate (202612050001) and offboarding-only Vault transfers (202612050002).
# Rollback: infra/rollback-password-change-gate.sql and infra/rollback-vault-offboarding-transfer.sql.
set -euo pipefail
umask 077
migrations_dir="${1:?Usage: bash apply-security-fixes.sh /path/to/supabase/migrations}"
files=(202612050001_password_change_gate.sql 202612050002_vault_offboarding_transfer.sql)
for file in "${files[@]}"; do
  [[ -f "$migrations_dir/$file" ]] || { printf 'ERROR: Missing migration %s.\n' "$file" >&2; exit 1; }
done
psql_query() { docker exec -u postgres workstel-db psql -X -At --dbname=postgres --set=ON_ERROR_STOP=1 -c "$1"; }
[[ "$(psql_query "select count(*) from workstel_private.schema_migrations where version in ('202611040007','202611040008','202611050002');")" == 3 ]] \
  || { printf 'ERROR: Migrations 202611040007, 202611040008 and 202611050002 are required first.\n' >&2; exit 1; }
# The gate and transfer decisions check the caller's Auth session, so the migration role must read it.
[[ "$(psql_query "select case when to_regclass('auth.sessions') is null then false else has_table_privilege('auth.sessions','select') end;")" == t ]] \
  || { printf 'ERROR: auth.sessions is missing or not readable by the migration role.\n' >&2; exit 1; }
# Another PostgREST pre-request function must be combined by hand; the migration also refuses it.
existing="$(psql_query "select coalesce(string_agg(c,','),'') from pg_db_role_setting s join pg_roles r on r.oid=s.setrole, unnest(s.setconfig) c where r.rolname='authenticator' and c like 'pgrst.db_pre_request=%' and c<>'pgrst.db_pre_request=public.workstel_pre_request';")"
[[ -z "$existing" ]] || { printf 'ERROR: authenticator already has %s. Combine it with public.workstel_pre_request first.\n' "$existing" >&2; exit 1; }
# The check lives in the in-database configuration. Stop when the running PostgREST ignores that
# configuration or already gets a pre-request or pre-config function from its environment.
rest="$(docker ps --format '{{.Names}} {{.Image}}' | awk '$2 ~ /postgrest/ {print $1; exit}')"
[[ -n "$rest" ]] || { printf 'ERROR: No running PostgREST container found.\n' >&2; exit 1; }
rest_env="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$rest")"
if grep -Eq '^PGRST_DB_CONFIG=(false|False|FALSE|0)$' <<< "$rest_env"; then
  printf 'ERROR: %s sets PGRST_DB_CONFIG=false, so it would ignore the pre-request check.\n' "$rest" >&2; exit 1
fi
conflict="$(grep -E '^PGRST_DB_PRE_(REQUEST|CONFIG)=.' <<< "$rest_env" | grep -v '^PGRST_DB_PRE_REQUEST=public.workstel_pre_request$' || true)"
[[ -z "$conflict" ]] || { printf 'ERROR: %s already sets %s. Combine it with public.workstel_pre_request first.\n' "$rest" "${conflict%%=*}" >&2; exit 1; }
if [[ "$(psql_query "select count(*) from workstel_private.schema_migrations where version in ('202612050001','202612050002');")" == 2 ]]; then
  printf 'Security fixes are already installed. Nothing to do.\n'
  exit 0
fi
install -d -m 700 /opt/workstel/backups
backup="/opt/workstel/backups/pre-security-fixes-$(date -u +%Y%m%dT%H%M%SZ).dump"
docker exec -u postgres workstel-db pg_dump --dbname=postgres --format=custom > "$backup"
test -s "$backup"
docker exec -i -u postgres workstel-db pg_restore --list < "$backup" > /dev/null
printf 'Restricted local backup created: %s\n' "$backup"
for file in "${files[@]}"; do
  version="${file%%_*}"
  if [[ "$(psql_query "select count(*) from workstel_private.schema_migrations where version='$version';")" == 1 ]]; then
    printf 'Skipping already applied %s.\n' "$file"
    continue
  fi
  docker exec -i -u postgres workstel-db psql -X --set=ON_ERROR_STOP=1 --dbname=postgres < "$migrations_dir/$file"
  printf 'Applied %s.\n' "$file"
done
printf 'Installed. Verify that PostgREST loaded the pre-request check (docs/DEPLOYMENT.md, "Security fixes").\n'
