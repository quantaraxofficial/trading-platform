#!/bin/bash
# Nightly full backup of Postgres to Cloud Storage (WAL-G). Between these, every change is already
# shipped within a minute by Postgres itself (archive_command), so a restore can reach any moment.
# Sunday's backup is marked permanent: kept for ever. Other full backups are kept 30 deep; older
# ones (never a permanent one) and the WAL only they needed are then removed.
set -euo pipefail
cd /opt/tradepilot-data
walg() { docker compose exec -T -u postgres postgres wal-g "$@"; }

walg backup-push /var/lib/postgresql/data
if [ "$(date -u +%u)" = 7 ]; then
  name=$(walg backup-list --json | python3 -c 'import json,sys; print(json.load(sys.stdin)[-1]["backup_name"])')
  walg backup-mark "$name"
  echo "kept for ever: $name"
fi
# (objects younger than the bucket's 30-day retention can't be deleted: that's fine, they stay)
walg delete retain FULL 30 --confirm || echo "pruning skipped (nothing old enough)"
walg backup-list | tail -3
