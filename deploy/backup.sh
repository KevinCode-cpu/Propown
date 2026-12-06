#!/bin/sh
set -eu

umask 077
backup_dir=${1:?Usage: sh deploy/backup.sh /private/backup-directory}
: "${PGSERVICE:?Set PGSERVICE to a Supabase connection in your PostgreSQL service file}"
mkdir -p -- "$backup_dir"
timestamp=$(date -u +%Y%m%dT%H%M%SZ)
temp_file=$(mktemp "$backup_dir/.propown-$timestamp-XXXXXX")
trap 'rm -f -- "$temp_file"' EXIT HUP INT TERM

PGSSLMODE=${PGSSLMODE:-require} pg_dump --no-password --format=custom --schema=propown \
    --no-owner --no-acl --file="$temp_file"
test -s "$temp_file"
destination="$backup_dir/propown-$timestamp.dump"
mv -- "$temp_file" "$destination"
printf '%s\n' "$destination"
