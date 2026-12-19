#!/usr/bin/env bash
set -euo pipefail
# Explicit disposable LOCAL database only. No dotenv or migration application.
database=${1:?Usage: bash scripts/test-attendance-sql.sh disposable_database [localhost|socket_directory]}
host=${2:-localhost}
[[ "$database" =~ ^[A-Za-z0-9_]+$ ]] || { echo 'Use a local database name, not a connection URL.' >&2; exit 2; }
[[ "$host" == localhost || "$host" == 127.0.0.1 || "$host" == /* ]] || { echo 'Only local PostgreSQL is permitted.' >&2; exit 2; }
[[ "$database" == *test* || "$database" == *disposable* ]] || { echo 'Database name must identify a test/disposable database.' >&2; exit 2; }
command -v psql >/dev/null || { echo 'psql is required; no installation attempted.' >&2; exit 2; }
root=$(cd "$(dirname "$0")/.." && pwd)
for probe in event-attendance event-attendance-null-guards; do
  env -u PGHOST -u PGHOSTADDR -u PGSERVICE -u PGSERVICEFILE -u PGOPTIONS \
    psql -X --no-password --host="$host" --dbname="$database" --set=ON_ERROR_STOP=1 --file="$root/tests/sql/$probe.sql"
done
