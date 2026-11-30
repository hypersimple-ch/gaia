#!/usr/bin/env bash
set -euo pipefail

if (($#)); then
  printf 'Usage: set PostgreSQL connection variables and run bash export-tenant-public.sh with no arguments.\n' >&2
  exit 2
fi
: "${PGDATABASE:?Set PGDATABASE to the selected tenant database}"

# Never dump a legacy database with a journal in public, or an unmigrated database.
ready=$(psql -XAtq -v ON_ERROR_STOP=1 -c "SELECT to_regclass('gaia_journal.gaia_admin_event') IS NOT NULL AND to_regclass('public.gaia_admin_event') IS NULL")
if [[ $ready != t ]]; then
  printf 'Export refused: migrate the tenant journal out of public first.\n' >&2
  exit 1
fi

exec pg_dump --format=custom --schema=public --exclude-table-data=public.session
