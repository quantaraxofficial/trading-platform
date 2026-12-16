"""Crypto candles for the chart: Binance spot pairs, built from the 1-second bars the market-data
pipeline stores (pipeline/marketdata: market.bars_1s, source = "binance": history files and the live
1-second stream, written every few seconds). Bars are in UTC like TradingView's Binance charts: days
start at 00:00 UTC, weeks on Monday, months on the 1st. Crypto trades every day, so no sessions.

GET /api/users/crypto/candles/?symbol=BTCUSDT&interval=15min[&end_date=…][&start_date=…][&limit=5000]
-> {"bars": [[unix_s, o, h, l, c, volume, buy_volume], …] oldest first, "meta": {…}}. buy_volume: what
takers bought (aggressive buyers, from Binance's taker buy volume); volume - buy_volume was sold into
bids, so delta = 2 * buy_volume - volume (0 for seconds stored before it was kept)
"""
import json
import logging
import os
import re
import threading
import time

from rest_framework import status
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .market import DATE_RE, MAX_BARS, _ch, _parse_dt  # noqa: F401 (DATE_RE: same date rule)

log = logging.getLogger("core.crypto")

# The pairs the pipeline stores (pipeline/marketdata/symbols.py BINANCE_DEFAULT)
CRYPTO_SYMBOLS = {
    "BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT", "BNBUSDT", "DOGEUSDT", "ADAUSDT", "TRXUSDT", "LINKUSDT", "AVAXUSDT",
    "SUIUSDT", "LTCUSDT", "BCHUSDT", "NEARUSDT", "PEPEUSDT", "UNIUSDT", "ENAUSDT", "WLDUSDT", "HYPEUSDT", "ZECUSDT",
}
MD_DB = os.environ.get("MD_CLICKHOUSE_DATABASE", "market")
INTERVAL_RE = re.compile(r"^(\d{1,4})(s|min|h|day|week|month)$")
UNITS = {"s": ("SECOND", 1), "min": ("MINUTE", 60), "h": ("HOUR", 3600), "day": ("DAY", 86400),
         "week": ("WEEK", 7 * 86400), "month": ("MONTH", 31 * 86400)}
_cache: dict = {}


def parse(interval: str):
    """(ClickHouse unit, n, approximate seconds per bar) or None"""
    m = INTERVAL_RE.match(interval or "")
    if not m or int(m.group(1)) <= 0:
        return None
    unit, secs = UNITS[m.group(2)]
    n = int(m.group(1))
    return unit, n, n * secs


def bucket_sql(unit: str, n: int, span: int) -> str:
    """The bar label (unix s, UTC) of a row; the browser computes the same (lib/cryptoFeed cryptoBarTime):
    seconds to days count from 1970-01-01 00:00 UTC, weeks from a Monday, months from January"""
    u = "toUnixTimestamp(toDateTime(ts, 'UTC'))"
    if unit == "WEEK":
        # (1970-01-05 was a Monday: day 4)
        return f"(4 + intDiv(intDiv({u}, 86400) - 4, {7 * n}) * {7 * n}) * 86400"
    if unit == "MONTH":
        mon = "(toYear(ts) * 12 + toMonth(ts) - 1)"
        return (f"toUnixTimestamp(toDateTime(makeDate(intDiv(intDiv({mon}, {n}) * {n}, 12), "
                f"(intDiv({mon}, {n}) * {n}) % 12 + 1, 1), 'UTC'))")
    return f"intDiv({u}, {span}) * {span}"


_LONG_CACHE: dict = {}
_LOCKS: dict = {}


def query(symbol: str, unit: str, n: int, span: int, end: int | None, start: int | None, limit: int) -> list:
    # Days, weeks and months from the stored daily bars (core/daybars); if those can't be had, as before
    if span >= 86400:
        from . import daybars
        try:
            daybars.refresh("binance", symbol, lambda a, b: _query_direct(symbol, "DAY", 1, 86400, b, a, 100000),
                            lambda: _first_bar(symbol))
            rows = daybars.read("binance", symbol, bucket_sql(unit, n, span), "toDateTime(d, 'UTC') AS ts", end, start, limit)
            return [[int(k), float(o), float(h), float(l), float(c), float(v), float(bv) if int(nb) else None]
                    for k, o, h, l, c, v, bv, nb in rows]
        except Exception as e:  # noqa: BLE001
            log.warning("day bars unavailable for %s, adding them up: %s", symbol, e)
    return _query_direct(symbol, unit, n, span, end, start, limit)


def _first_bar(symbol: str) -> int | None:
    ch = _ch()
    sql = (f"SELECT toUnixTimestamp(min(ts)) FROM {MD_DB}.bars_1m WHERE source = 'binance' AND symbol = '{symbol}' "
           "FORMAT TabSeparated")
    r = ch._session.post(f"{ch._base}/", data=sql.encode(), timeout=30)
    r.raise_for_status()
    v = int(r.text.strip() or "0")
    return v or None


def _query_direct(symbol: str, unit: str, n: int, span: int, end: int | None, start: int | None, limit: int) -> list:
    upto = end if end is not None else int(time.time())
    lo = start - span if start is not None else upto - limit * span - span
    where = [f"source = 'binance'", f"symbol = '{symbol}'",
             f"ts >= toDateTime64({max(lo, 0)}, 3, 'UTC')", f"ts < toDateTime64({upto + span + 1}, 3, 'UTC')"]
    having = [f"k <= {end}"] if end is not None else []
    if start is not None:
        having.append(f"k >= {start}")
    # Bars of an hour and longer from the 1-minute bars (pipeline/marketdata/rollup.py, rebuilt every
    # minute), shorter ones from the seconds. FINAL: a row stored twice (history file and live stream,
    # or a rebuilt minute) counts once
    cols = "ts, open, high, low, close, volume, buy_volume"
    w = " AND ".join(where)
    if span >= 3600:
        source = f"{MD_DB}.bars_1m FINAL WHERE {w}"
    elif span >= 300 and span % 60 == 0:
        # 5 minutes to under an hour: the 1-minute bars too (60 times fewer rows: 5,000 half-hour bars were
        # 104 days of seconds, 2+ s alone and past the 30 s timeout when several came at once on the data
        # server's 2 cores), with the last minutes, which the rollup may not have built yet, from the seconds
        cut = f"toDateTime64(toStartOfMinute(now()) - 120, 3, 'UTC')"
        source = (f"(SELECT {cols} FROM {MD_DB}.bars_1m FINAL WHERE {w} AND ts < {cut} "
                  f"UNION ALL SELECT {cols} FROM {MD_DB}.bars_1s FINAL WHERE {w} AND ts >= {cut})")
    else:
        source = f"{MD_DB}.bars_1s FINAL WHERE {w}"
    sql = (
        f"SELECT {bucket_sql(unit, n, span)} AS k, "
        "argMin(open, ts), max(high), min(low), argMax(close, ts), sum(volume), sum(buy_volume), countIf(buy_volume > 0) "
        f"FROM {source} GROUP BY k "
        f"{'HAVING ' + ' AND '.join(having) if having else ''} ORDER BY k DESC LIMIT {limit} FORMAT JSONCompact"
    )
    # Daily and longer bars add up years of minutes (several seconds): the latest answer is kept two
    # minutes, so the chart's requests at the same moment (and other visitors') share one query
    key = sql if end is None and span >= 86400 else None
    if key is None:
        return _run(sql, symbol)
    hit = _LONG_CACHE.get(key)
    if hit and time.time() - hit[0] < 120:
        return hit[1]
    # One query per chart at a time (several identical 30 s scans at once on the 2 cores made them all
    # time out): while one runs, others get the last answer, or wait for it
    lock = _LOCKS.setdefault(key, threading.Lock())
    if hit and not lock.acquire(blocking=False):
        return hit[1]
    if not hit:
        lock.acquire(timeout=60)
        hit = _LONG_CACHE.get(key)
        if hit and time.time() - hit[0] < 120:
            lock.release()
            return hit[1]
    try:
        out = _run(sql, symbol)
    except Exception:
        if hit:
            return hit[1]
        raise
    finally:
        if lock.locked():
            lock.release()
    if len(_LONG_CACHE) > 200:
        _LONG_CACHE.clear()
    _LONG_CACHE[key] = (time.time(), out)
    return out


def _run(sql: str, symbol: str) -> list:
    ch = _ch()
    for attempt in (1, 2):   # (one retry: a busy moment, such as a backup or the minute rollup, passes)
        r = ch._session.post(f"{ch._base}/", data=sql.encode(), timeout=30)
        if r.status_code < 500 or attempt == 2:
            break
        log.warning("crypto candles: ClickHouse %s for %s (retrying): %s", r.status_code, symbol, r.text[:300])
        time.sleep(0.5)
    if r.status_code >= 400:
        log.warning("crypto candles: ClickHouse %s for %s: %s", r.status_code, symbol, r.text[:300])
    r.raise_for_status()
    rows = json.loads(r.text)["data"]
    rows.reverse()
    # (a bar none of whose seconds recorded a buy is unknown — stored before buy_volume was kept — not
    # "nobody bought": None, and the chart estimates it)
    return [[int(k), float(o), float(h), float(l), float(c), float(v), float(bv) if int(nb) else None] for k, o, h, l, c, v, bv, nb in rows]


@api_view(["GET"])
@authentication_classes([])
@permission_classes([AllowAny])
def candles(request):
    sym = (request.query_params.get("symbol") or "").strip().upper().replace("/", "").split(":")[-1]
    if sym not in CRYPTO_SYMBOLS:
        return Response({"error": "unknown symbol"}, status=status.HTTP_400_BAD_REQUEST)
    interval = request.query_params.get("interval") or "1min"
    spec = parse(interval)
    if not spec:
        return Response({"error": "unsupported interval"}, status=status.HTTP_400_BAD_REQUEST)
    unit, n, span = spec
    try:
        limit = max(1, min(int(request.query_params.get("limit") or MAX_BARS), MAX_BARS))
    except ValueError:
        limit = MAX_BARS
    end_raw = (request.query_params.get("end_date") or "").strip()
    start_raw = (request.query_params.get("start_date") or "").strip()
    end, start = _parse_dt(end_raw, True), _parse_dt(start_raw, False)
    if (end_raw and end is None) or (start_raw and start is None):
        return Response({"error": "dates are YYYY-MM-DD[ HH:MM[:SS]] (UTC)"}, status=status.HTTP_400_BAD_REQUEST)
    if end is not None and end > time.time():
        end = None

    key = (sym, unit, n, end, start, limit)
    now = time.time()
    hit = _cache.get(key)
    if hit and hit[0] > now:
        bars = hit[1]
    else:
        try:
            bars = query(sym, unit, n, span, end, start, limit)
        except Exception as e:  # noqa: BLE001
            log.warning("crypto candles unavailable for %s: %s", sym, e)
            return Response({"error": "candles unavailable"}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        if len(_cache) > 300:
            _cache.clear()
        # The latest window moves (the browser's live stream keeps its last bar current); older ones don't
        # (long bars read many seconds, so their latest window is kept a little longer)
        _cache[key] = (now + ((3 if span < 3600 else 30) if end is None else 600), bars)
    return Response({"bars": bars, "meta": {"symbol": sym, "interval": interval, "source": "binance"}})


# ---- the liquidity heatmap's history (pipeline/marketdata/book_recorder: market.book_1s)
BOOK_SYMBOLS = {"BTCUSDT", "ETHUSDT"}
BOOK_MAX_COLS = 800
BOOK_MAX_SPAN = 7 * 86400


@api_view(["GET"])
@authentication_classes([])
@permission_classes([AllowAny])
def book(request):
    """?symbol=BTCUSDT&from=<unix s>&to=<unix s>[&cols=600]: the recorded order book's columns in that
    window, at most `cols` of them evenly spread (a column = the resting quantity per price bin, bids and
    asks together). Premium accounts with live replay only.
    -> {"grain": price step, "cols": [[t, base bin, [quantities…]], …]} oldest first"""
    from .access import has_live_replay
    from .auth import session_owner
    if not has_live_replay(session_owner(request)):
        return Response({"error": "The liquidity heatmap's history is for premium accounts with live replay"}, status=status.HTTP_403_FORBIDDEN)
    sym = (request.query_params.get("symbol") or "").strip().upper().replace("/", "").split(":")[-1]
    if sym not in BOOK_SYMBOLS:
        return Response({"grain": 0, "cols": []})
    try:
        t0, t1 = int(request.query_params.get("from")), int(request.query_params.get("to"))
        cols = max(10, min(BOOK_MAX_COLS, int(request.query_params.get("cols") or BOOK_MAX_COLS)))
    except (TypeError, ValueError):
        return Response({"error": "from and to are unix seconds"}, status=status.HTTP_400_BAD_REQUEST)
    if t1 <= t0:
        return Response({"grain": 0, "cols": []})
    t0 = max(t0, t1 - BOOK_MAX_SPAN)
    step = max(1, -(-(t1 - t0) // cols))
    # (one column per step: the first second of each, evenly spread)
    sql = (f"SELECT toUnixTimestamp(ts), grain, base, q FROM {MD_DB}.book_1s WHERE symbol = '{sym}' "
           f"AND ts >= toDateTime({t0}, 'UTC') AND ts <= toDateTime({t1}, 'UTC') AND toUnixTimestamp(ts) % {step} = 0 "
           f"ORDER BY ts LIMIT {BOOK_MAX_COLS + 10} FORMAT JSONCompact")
    try:
        ch = _ch()
        r = ch._session.post(f"{ch._base}/", data=sql.encode(), timeout=30)
        r.raise_for_status()
        rows = json.loads(r.text)["data"]
    except Exception as e:  # noqa: BLE001
        log.warning("book history unavailable for %s: %s", sym, e)
        return Response({"error": "unavailable"}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    grain = float(rows[-1][1]) if rows else 0
    return Response({"grain": grain, "step": step, "cols": [[int(t), int(b), q] for t, g, b, q in rows if float(g) == grain]})
