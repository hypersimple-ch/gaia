#!/usr/bin/env bash
set -euo pipefail

if (($#)); then
  printf 'Usage: set PostgreSQL connection variables and run bash export-tenant-backup.sh with no arguments.\n' >&2
  exit 2
fi
: "${PGDATABASE:?Set PGDATABASE to the selected tenant database}"

# Never dump a legacy database with a journal in public, or an unmigrated database.
ready=$(psql -XAtq -v ON_ERROR_STOP=1 -c "SELECT to_regclass('gaia_journal.gaia_admin_event') IS NOT NULL AND to_regclass('public.gaia_admin_event') IS NULL")
if [[ $ready != t ]]; then
  printf 'Export refused: migrate the tenant journal out of public first.\n' >&2
  exit 1
fi

schemas=(--schema=public)
has_chat=$(psql -XAtq -v ON_ERROR_STOP=1 -c "SELECT EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'gaia_chat')")
if [[ $has_chat == t ]]; then
  schemas+=(--schema=gaia_chat)
fi

exec pg_dump --format=custom --no-owner --no-privileges "${schemas[@]}" --exclude-table-data=public.session
