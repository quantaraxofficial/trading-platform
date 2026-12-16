"""1-minute bars made from the 1-second bars (market.bars_1m), so charts of an hour and longer read 60
times fewer rows. Each run rebuilds:

  - the last few hours (the live stream's new seconds), and
  - every period a history job finished since the last run (market.ingest_log), and
  - with --all, everything (the first time).

Rebuilt minutes replace the old ones (ReplacingMergeTree on ver = the run's time); the 1-second table is
read with FINAL, so a second stored twice (history file and live stream) counts once.

  python -m pipeline.marketdata.rollup            # every minute (systemd timer)
  python -m pipeline.marketdata.rollup --all
"""
import os
import argparse
import logging
import sys
import time

from .store import Store

log = logging.getLogger("pipeline.marketdata.rollup")
RECENT_S = 3 * 3600



STATE = os.path.join(os.environ.get("MD_STATE_DIR", "/var/lib/tradepilot-md"), "rollup_last_ver")


def _last_ver() -> str | None:
    try:
        with open(STATE) as f:
            v = f.read().strip()
        return v if v.isdigit() else None
    except OSError:
        return None


def _save_ver(ver: int) -> None:
    try:
        os.makedirs(os.path.dirname(STATE), exist_ok=True)
        tmp = STATE + ".tmp"
        with open(tmp, "w") as f:
            f.write(str(ver))
        os.replace(tmp, STATE)
    except OSError:
        pass   # (next run finds it the slow way)

def schema(db: str) -> str:
    return f"""CREATE TABLE IF NOT EXISTS {db}.bars_1m (
        source LowCardinality(String),
        symbol LowCardinality(String),
        ts     DateTime('UTC') CODEC(Delta, ZSTD(3)),
        open   Float64 CODEC(Gorilla, ZSTD(3)),
        high   Float64 CODEC(Gorilla, ZSTD(3)),
        low    Float64 CODEC(Gorilla, ZSTD(3)),
        close  Float64 CODEC(Gorilla, ZSTD(3)),
        volume Float64 CODEC(Gorilla, ZSTD(3)),
        trades UInt32  CODEC(T64, ZSTD(3)),
        ver    UInt32,
        buy_volume Float64 DEFAULT 0 CODEC(Gorilla, ZSTD(3))
    ) ENGINE = ReplacingMergeTree(ver)
    PARTITION BY (source, toYYYYMM(ts))
    ORDER BY (source, symbol, ts)"""


def rebuild(st: Store, where: str, ver: int) -> None:
    st._sql(
        f"INSERT INTO {st.db}.bars_1m (source, symbol, ts, open, high, low, close, volume, trades, ver, buy_volume) "
        "SELECT source, symbol, toStartOfMinute(toDateTime(ts, 'UTC')) AS m, "
        "argMin(open, ts), max(high), min(low), argMax(close, ts), sum(volume), sum(trades), "
        f"{ver}, sum(buy_volume) FROM {st.db}.bars_1s FINAL WHERE {where} GROUP BY source, symbol, m")


def period_range(period: str) -> tuple[str, str] | None:
    """ingest_log period ('YYYY-MM' or 'YYYY-MM-DD', or a Dukascopy hour 'YYYY-MM-DD HH') -> SQL bounds"""
    if len(period) == 7:
        return f"toDateTime('{period}-01 00:00:00', 'UTC')", f"addMonths(toDateTime('{period}-01 00:00:00', 'UTC'), 1)"
    if len(period) == 10:
        return f"toDateTime('{period} 00:00:00', 'UTC')", f"addDays(toDateTime('{period} 00:00:00', 'UTC'), 1)"
    if len(period) >= 13:
        return f"toDateTime('{period[:13]}:00:00', 'UTC')", f"addHours(toDateTime('{period[:13]}:00:00', 'UTC'), 1)"
    return None


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--all", action="store_true", help="rebuild every stored minute")
    a = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    st = Store()
    st._sql(schema(st.db))
    st._sql(f"ALTER TABLE {st.db}.bars_1m ADD COLUMN IF NOT EXISTS buy_volume Float64 DEFAULT 0 CODEC(Gorilla, ZSTD(3))")
    ver = int(time.time())
    if a.all:
        for src in ("binance", "dukascopy"):
            months = [m for m in st._sql(f"SELECT DISTINCT toYYYYMM(ts) FROM {st.db}.bars_1s WHERE source = '{src}' "
                                         "ORDER BY 1 FORMAT TabSeparated").split("\n") if m]
            for m in months:
                lo = f"toDateTime('{m[:4]}-{m[4:]}-01 00:00:00', 'UTC')"
                rebuild(st, f"source = '{src}' AND ts >= {lo} AND ts < addMonths({lo}, 1)", ver)
                log.info("%s %s rebuilt", src, m)
        return 0

    # (from a whole minute: from `ver - 3 h` to the second, the minute at the edge was rebuilt from its last
    # seconds only and, being the newest version, replaced the whole one — every minute ended that way)
    start = (ver - RECENT_S) // 60 * 60
    rebuild(st, f"ts >= toDateTime64({start}, 3, 'UTC')", ver)
    # history periods finished since the last run (the newest minute version is that run)
    # (the last run's version is kept in a small file: finding it with max(ver) read every 1-minute bar,
    # tens of millions of rows, every minute)
    last = _last_ver()
    if last is None:
        last = st._sql(f"SELECT max(ver) FROM {st.db}.bars_1m WHERE ver < {ver} FORMAT TabSeparated").strip() or "0"
    _save_ver(ver)
    since = max(int(last) - 120, ver - 86400) if last != "0" else ver - 3600
    rows = st._sql(f"SELECT source, symbol, period FROM {st.db}.ingest_log WHERE done_at >= toDateTime({since}, 'UTC') "
                   "FORMAT TabSeparated").split("\n")
    n = 0
    for ln in rows:
        if not ln:
            continue
        src, sym, period = ln.split("\t")
        r = period_range(period)
        if not r:
            continue
        rebuild(st, f"source = '{src}' AND symbol = '{sym}' AND ts >= {r[0]} AND ts < {r[1]}", ver)
        n += 1
    if n:
        log.info("rebuilt %d history periods", n)
    return 0


if __name__ == "__main__":
    sys.exit(main())
