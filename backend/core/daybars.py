"""Ready-made daily bars, so daily, weekly and monthly candles aren't added up from millions of
30-second / 1-minute bars on every request (several charts asking at once overloaded ClickHouse).

market.day_bars holds one row per feed ("live": the MT5 feed's symbols, core/market; "binance": crypto,
core/crypto), symbol and day. A symbol's days are built the first time they're asked for (the one slow
query, as every request used to be); after that, at most once a minute, only its last 3 days are built
again (today's bar keeps moving; a late correction to yesterday is picked up). Days, weeks, months and
n-day bars are then added up from the stored days: a few thousand rows.
"""
import json
import logging
import os
import threading
import time

log = logging.getLogger("core.daybars")

MD_DB = os.environ.get("MD_CLICKHOUSE_DATABASE", "market")
TABLE = f"{MD_DB}.day_bars"
REFRESH_S = 60
RECENT_DAYS = 3

_ready = False
_ready_lock = threading.Lock()
_locks: dict = {}
_refreshed: dict = {}


def _ch():
    from .market import _ch as ch
    return ch()


def _sql(sql: str, data: bytes | None = None, timeout: int = 30) -> str:
    ch = _ch()
    if data is None:
        r = ch._session.post(f"{ch._base}/", data=sql.encode(), timeout=timeout)
    else:
        r = ch._session.post(f"{ch._base}/", params={"query": sql}, data=data, timeout=timeout)
    if r.status_code >= 400:
        log.warning("day bars: ClickHouse %s: %s", r.status_code, r.text[:300])
    r.raise_for_status()
    return r.text


def _ensure() -> None:
    global _ready
    if _ready:
        return
    with _ready_lock:
        if _ready:
            return
        _sql(f"CREATE DATABASE IF NOT EXISTS {MD_DB}")
        _sql(f"CREATE TABLE IF NOT EXISTS {TABLE} ("
             " feed LowCardinality(String), symbol LowCardinality(String), d UInt32,"
             " open Float64, high Float64, low Float64, close Float64,"
             " volume Float64, buy_volume Float64, buys UInt32, ver UInt64)"
             " ENGINE = ReplacingMergeTree(ver) ORDER BY (feed, symbol, d)")
        _ready = True


def _store(feed: str, symbol: str, rows: list) -> None:
    """rows: [day label, o, h, l, c, volume, buy_volume or None]"""
    if not rows:
        return
    ver = time.time_ns()
    lines = []
    for r in rows:
        bv = r[6] if len(r) > 6 else None
        lines.append("\t".join(str(x) for x in (feed, symbol, int(r[0]), r[1], r[2], r[3], r[4], float(r[5] or 0),
                                                 float(bv or 0), 1 if bv is not None else 0, ver)))
    _sql(f"INSERT INTO {TABLE} FORMAT TabSeparated", ("\n".join(lines) + "\n").encode(), timeout=60)


CHUNK = 180 * 86400


def refresh(feed: str, symbol: str, compute, first) -> None:
    """Brings the stored days up to date: compute(start, end) -> the day rows between those times (end
    None: up to now); first() -> the symbol's oldest stored time (unix s) or None. Once a minute per
    symbol; other requests meanwhile read what's stored. The first build goes 180 days at a time (one
    query over years of bars ran past the timeouts)."""
    _ensure()
    key = (feed, symbol)
    if time.time() - _refreshed.get(key, 0) < REFRESH_S:
        return
    lock = _locks.setdefault(key, threading.Lock())
    have = _refreshed.get(key, 0) > 0
    # (a symbol already stored isn't held up by another request's refresh: it reads the stored days)
    if not lock.acquire(blocking=not have, timeout=-1 if have else 120):
        return
    try:
        if time.time() - _refreshed.get(key, 0) < REFRESH_S:
            return
        n = int((_sql(f"SELECT count() FROM {TABLE} WHERE feed = '{feed}' AND symbol = '{symbol}' FORMAT TabSeparated").strip() or "0"))
        if n:
            _store(feed, symbol, compute((int(time.time()) // 86400 - RECENT_DAYS) * 86400, None))
        else:
            t0 = first()
            if t0 is None:
                return
            t, total = int(t0) // 86400 * 86400, 0
            while t < time.time():
                rows = compute(t, t + CHUNK - 1)
                _store(feed, symbol, rows)
                total += len(rows)
                t += CHUNK
            log.info("day bars: %s %s built (%d days)", feed, symbol, total)
        _refreshed[key] = time.time()
    finally:
        lock.release()


def read(feed: str, symbol: str, bucket: str, inner: str, end: int | None, start: int | None, limit: int) -> list:
    """The stored days added up into bars: bucket is the bar label's expression over the inner select's
    columns (inner: extra columns the bucket needs, from d, the day's label)"""
    having = []
    if end is not None:
        having.append(f"k <= {end}")
    if start is not None:
        having.append(f"k >= {start}")
    sql = (f"SELECT {bucket} AS k, argMin(open, d), max(high), min(low), argMax(close, d), sum(volume), sum(buy_volume), sum(buys) "
           f"FROM (SELECT d, open, high, low, close, volume, buy_volume, buys, {inner} "
           f"FROM {TABLE} FINAL WHERE feed = '{feed}' AND symbol = '{symbol}') "
           f"GROUP BY k {'HAVING ' + ' AND '.join(having) if having else ''} ORDER BY k DESC LIMIT {limit} FORMAT JSONCompact")
    rows = json.loads(_sql(sql))["data"]
    rows.reverse()
    return rows
