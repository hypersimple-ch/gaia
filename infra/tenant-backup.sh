#!/usr/bin/env bash
set -euo pipefail
umask 077
export PGCONNECT_TIMEOUT=8 LC_ALL=C

fail() { printf '%s\n' "$*" >&2; exit 1; }
[[ ${PROVISION_SECRET:-} =~ ^[0-9a-f]{64}$ ]] || fail 'Invalid tenant backup identity.'
namespace=$(printf 'gaia-backup-v1:%s' "$PROVISION_SECRET" | sha256sum)
namespace=${namespace%% *}
operation=${1:-}
if [[ $operation == namespace && $# == 1 ]]; then printf '%s\n' "$namespace"; exit; fi

# Shared by capture and restore. A pre-v3 schema or half-installed migration must not be archived.
purge_sql=$(cat <<'SQL'
DO $retention$
BEGIN
  IF to_regclass('public.gaia_schema_migration') IS NULL OR to_regclass('public.gaia_admin_event') IS NULL THEN
    RAISE EXCEPTION 'Journal migration v3 has not been applied';
  END IF;
  IF NOT EXISTS (SELECT FROM public.gaia_schema_migration WHERE version = 3) THEN
    RAISE EXCEPTION 'Journal migration v3 has not been applied';
  END IF;
  DELETE FROM public.gaia_admin_event WHERE occurred_at <= statement_timestamp() - interval '2160 hours';
END;
$retention$;
SQL
)

postgres_tool() {
  if [[ ${GAIA_BACKUP_STORE:-local} == s3 ]]; then
    docker compose --project-name gaia --project-directory /opt/gaia --env-file /opt/gaia/.env \
      -f /opt/gaia/compose.yaml -f /opt/gaia/public.yaml exec -T postgres "$@"
  else
    "$@"
  fi
}

db() {
  if [[ ${GAIA_BACKUP_STORE:-local} == s3 ]]; then
    postgres_tool "$@" -U gaia -d gaia
  else
    postgres_tool "$@"
  fi
}

purge() { db psql -Xq -v ON_ERROR_STOP=1 -c "$purge_sql"; }
cutoff=$((30 * 86400))
interval=$((23 * 3600))
shopt -s nullglob

archive_time() {
  [[ $1 =~ ^${namespace}-([1-9][0-9]{9})\.dump$ ]] || return 1
  printf '%s\n' "${BASH_REMATCH[1]}"
}

if [[ ${GAIA_BACKUP_STORE:-local} == s3 ]]; then
  s3() { python3 "$(dirname "$0")/tenant-backup-s3.py" "$1" "$namespace" "${@:2}"; }
  store_validate() { s3 validate; }
  store_remove() { s3 delete "$1"; }
  store_save() { s3 put "$2" "$1"; }
  store_get() { s3 get "$1" "$2"; }
  store_list() { s3 list; }
  if [[ $operation == verify && $# == 1 ]]; then store_validate; exit; fi
  # On a hosted VM, never allow a copied backup.env to point this database at another space.
  origin= expected_secret=
  while IFS='=' read -r key value; do
    case $key in
      PUBLIC_ORIGIN) origin=$value ;;
      PROVISION_SECRET) expected_secret=$value ;;
    esac
  done < /opt/gaia/.env
  origin_hash=$(printf '%s' "$origin" | sha256sum)
  [[ -n $origin && $expected_secret == "$PROVISION_SECRET" &&
    ${GAIA_BACKUP_BUCKET:-} == "gaia-backup-${origin_hash:0:32}" ]] || fail 'Backup configuration belongs to another tenant.'
elif [[ ${GAIA_BACKUP_STORE:-local} == local ]]; then
  store_validate() { :; }
  store_remove() { rm -- "$GAIA_BACKUP_DIR/$1"; }
  store_save() { mv -- "$1" "$GAIA_BACKUP_DIR/$2"; }
  store_get() {
    [[ -f $GAIA_BACKUP_DIR/$1 && ! -L $GAIA_BACKUP_DIR/$1 ]] || fail 'Archive not found.'
    cp -- "$GAIA_BACKUP_DIR/$1" "$2"
  }
  store_list() {
    local file
    for file in "$GAIA_BACKUP_DIR/$namespace-"*.dump; do printf '%s\n' "${file##*/}"; done
    return 0
  }
else
  fail 'Unknown backup storage mode.'
fi

: "${GAIA_BACKUP_DIR:?Missing private backup directory}"
mkdir -p -- "$GAIA_BACKUP_DIR"
[[ ! -L $GAIA_BACKUP_DIR ]] || fail 'Invalid backup directory.'
chmod 700 -- "$GAIA_BACKUP_DIR"

# All archive actions, including restores, share a tenant-local lock. The control interval also
# bounds cancellation of a partial capture; an unfinished dump is never published as an archive.
if [[ $operation == schedule && $# == 1 ]]; then
  while :; do
    if timeout -k 10 840 bash "$0" backup; then
      sleep 900
    else
      printf '%s\n' 'Gaia tenant backup maintenance failed.' >&2
      sleep 60
    fi
  done
fi
exec 9>"$GAIA_BACKUP_DIR/.lock"
flock -x -n 9 || fail 'Another tenant backup operation is running.'
now=$(date -u +%s)
latest=0
latest_name=

scan() {
  local names name captured
  # Interrupted captures and downloads are never kept in the repository.
  rm -f -- "$GAIA_BACKUP_DIR/.partial"
  store_validate
  names=$(store_list) || fail 'Could not list tenant backups.'
  while IFS= read -r name; do
    [[ -n $name ]] || continue
    captured=$(archive_time "$name") || fail 'Invalid tenant backup name.'
    (( captured <= now )) || fail 'Future backup timestamp; verify the VM clock.'
    if (( now - captured >= cutoff )); then
      store_remove "$name"
    elif (( captured > latest )); then
      latest=$captured
      latest_name=$name
    fi
  done <<< "$names"
}

stage="$GAIA_BACKUP_DIR/.partial"
trap 'rm -f -- "$stage"' EXIT
case $operation in
  backup)
    [[ $# == 1 ]] || fail 'Usage: backup'
    # Database purge still runs if object storage is unavailable, and cleanup still runs
    # if PostgreSQL is unavailable. No capture can succeed without both.
    purge_ok=0
    purge || purge_ok=$?
    scan
    (( purge_ok == 0 )) || fail 'Journal purge failed; backup not taken.'
    (( now - latest >= interval )) || exit 0
    archive="$namespace-$now.dump"
    # Record the tenant namespace inside the archive too, so a rename cannot cross tenants.
    { printf '%s\n' "$namespace"; db pg_dump --format=custom --schema=public --no-owner --no-privileges \
      --exclude-table-data=public.session; } > "$stage"
    store_save "$stage" "$archive"
    printf 'Gaia tenant backup saved: %s\n' "$archive"
    ;;
  status)
    [[ $# == 1 ]] || fail 'Usage: status'
    scan
    (( now - latest < 86400 )) || fail 'No successful tenant backup in the last 24 hours.'
    printf '%s\n' "$latest_name"
    ;;
  restore)
    [[ $# == 2 ]] || fail 'Usage: restore <archive-name>'
    captured=$(archive_time "$2") || fail 'Invalid tenant backup name.'
    (( captured <= now && now - captured < cutoff )) || fail 'Backup is expired or dated in the future.'
    scan
    store_get "$2" "$stage"
    {
      IFS= read -r stored || fail 'Unreadable tenant backup header.'
      [[ $stored == "$namespace" ]] || fail 'Backup belongs to another tenant.'
      # pg_restore emits SQL, never a COMMIT. If it fails, do not emit ours; psql then
      # rolls back on disconnect. The purge must succeed before any restored rows appear.
      printf '%s\n' 'BEGIN;' \
        "DO \$\$ BEGIN IF EXISTS (SELECT FROM pg_stat_activity WHERE datname = current_database() AND backend_type = 'client backend' AND pid <> pg_backend_pid()) THEN RAISE EXCEPTION 'Stop tenant DB clients before restore'; END IF; END \$\$;" \
        'DROP SCHEMA IF EXISTS public CASCADE;'
      postgres_tool pg_restore --no-owner --no-privileges --file=-
      printf '%s\n' "$purge_sql"
      cat <<'SQL'
ALTER SCHEMA public OWNER TO pg_database_owner;
GRANT USAGE ON SCHEMA public TO PUBLIC;
DO $$ BEGIN
  IF to_regclass('public.session') IS NOT NULL THEN DELETE FROM public.session; END IF;
END $$;
UPDATE public.gaia_invitation SET expires_at = LEAST(expires_at, statement_timestamp());
UPDATE public.gaia_workspace SET invitation_expires_at = LEAST(invitation_expires_at, statement_timestamp())
  WHERE invitation_consumed_at IS NULL;
COMMIT;
SQL
    } < "$stage" | db psql -Xq -v ON_ERROR_STOP=1 -f -
    printf 'Gaia tenant restored: %s\n' "$2"
    ;;
  *) fail 'Usage: tenant-backup.sh {schedule|backup|status|restore <archive-name>}' ;;
esac
