#!/bin/bash
# Hourly backup of ClickHouse (gold ticks, 1-second bars, crypto) to Cloud Storage. A full backup each
# Sunday at 00:xx UTC (or when there's none yet), otherwise an incremental one on top of the previous
# backup: only the parts that changed. Everything is copied to the bucket and kept there for ever; the
# VM keeps the last 8 days locally (enough for this week's chain of incrementals).
set -euo pipefail
cd /opt/tradepilot-data
set -a; . ./.env; set +a
DIR=/srv/ch-backups
BUCKET=gs://tradepilot-backups-8dcc304c/clickhouse
ch() { docker compose exec -T clickhouse clickhouse-client --user tradepilot --password "$CLICKHOUSE_PASSWORD" -q "$1"; }

now=$(date -u +%Y%m%dT%H%M)
last=$(ls -1 "$DIR" 2>/dev/null | sort | tail -1 || true)
dbs=$(ch "SELECT arrayStringConcat(groupArray('DATABASE ' || name), ', ') FROM system.databases WHERE name NOT IN ('system', 'default', 'INFORMATION_SCHEMA', 'information_schema')")
if [ -z "$last" ] || { [ "$(date -u +%u)" = 7 ] && [ "$(date -u +%H)" = 00 ]; }; then
  ch "BACKUP $dbs TO Disk('backups', 'full-$now')" >/dev/null
  echo "full backup full-$now"
else
  ch "BACKUP $dbs TO Disk('backups', 'incr-$now') SETTINGS base_backup = Disk('backups', '$last')" >/dev/null
  echo "incremental backup incr-$now (on $last)"
fi
gcloud storage rsync --recursive --quiet "$DIR" "$BUCKET"
# local copies older than 8 days: the bucket has them
find "$DIR" -mindepth 1 -maxdepth 1 -type d -mtime +8 -exec rm -rf {} +
