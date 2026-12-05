#!/bin/bash
# Hourly backup of ClickHouse (gold ticks, 1-second bars, crypto) to Cloud Storage. A full backup each
# Sunday at 00:xx UTC (or when there's none yet), otherwise an incremental one on top of the previous
# backup: only the parts that changed. Everything is copied to the bucket and kept there for ever; the
# VM keeps only the newest backup locally (the base of the next incremental), and only once the bucket
# has it. (Keeping 8 days locally filled the 96 GB disk on 24 Nov 2026: each hourly incremental is
# 5-8 GB, as ClickHouse rewrites the 1-second data as it merges, and Postgres stopped with no space.)
set -euo pipefail
cd /opt/tradepilot-data
set -a; . ./.env; set +a
DIR=/srv/ch-backups
BUCKET=gs://tradepilot-backups-8dcc304c/clickhouse
ch() { docker compose exec -T clickhouse clickhouse-client --user tradepilot --password "$CLICKHOUSE_PASSWORD" -q "$1"; }
# (the backup itself: one thread, at most 40 MB/s — session settings, not BACKUP ... SETTINGS, which
# takes only the backup's own; at full speed the 5-8 GB hourly backup starved the charts' queries, which
# timed out at :15-:19 on 3 Dec 2026, "candles unavailable")
ch_gentle() { docker compose exec -T clickhouse clickhouse-client --user tradepilot --password "$CLICKHOUSE_PASSWORD" --backup_threads 1 --max_backup_bandwidth 40000000 -q "$1"; }

now=$(date -u +%Y%m%dT%H%M)
# A backup is complete once ClickHouse wrote its .backup file; an attempt that failed (e.g. a full disk)
# leaves a folder without one, which can't be a base: it's removed, and the base is the newest complete one
for d in "$DIR"/full-* "$DIR"/incr-*; do
  [ -d "$d" ] || continue
  [ -f "$d/.backup" ] || rm -rf -- "$d"
done
last=$(for d in "$DIR"/full-* "$DIR"/incr-*; do [ -f "$d/.backup" ] && basename "$d"; done 2>/dev/null | sort | tail -1 || true)
# (this run's folder goes if the backup fails)
trap '[ -f "$DIR/full-$now/.backup" ] || rm -rf -- "$DIR/full-$now"; [ -f "$DIR/incr-$now/.backup" ] || rm -rf -- "$DIR/incr-$now"' ERR
dbs=$(ch "SELECT arrayStringConcat(groupArray('DATABASE ' || name), ', ') FROM system.databases WHERE name NOT IN ('system', 'default', 'INFORMATION_SCHEMA', 'information_schema')")
if [ -z "$last" ] || { [ "$(date -u +%u)" = 7 ] && [ "$(date -u +%H)" = 00 ]; }; then
  ch_gentle "BACKUP $dbs TO Disk('backups', 'full-$now')" >/dev/null
  echo "full backup full-$now"
else
  ch_gentle "BACKUP $dbs TO Disk('backups', 'incr-$now') SETTINGS base_backup = Disk('backups', '$last')" >/dev/null
  echo "incremental backup incr-$now (on $last)"
fi
nice -n 19 ionice -c3 gcloud storage rsync --recursive --quiet "$DIR" "$BUCKET"
# (set -e: reached only when the upload worked) every local backup but the newest goes: the bucket has
# them all, and the newest is the next incremental's base
newest=$(ls -1 "$DIR" | sort | tail -1)
for d in "$DIR"/full-* "$DIR"/incr-*; do
  [ -d "$d" ] || continue
  [ "$(basename "$d")" = "$newest" ] && continue
  gcloud storage ls "$BUCKET/$(basename "$d")/" >/dev/null 2>&1 && rm -rf -- "$d"
done
# Low on space anyway (under 15 % free): say so in the journal
free=$(df --output=pcent / | tail -1 | tr -dc 0-9)
[ "$free" -gt 85 ] && echo "WARNING: disk ${free}% full" >&2 || true
