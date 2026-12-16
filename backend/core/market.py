"""Vantage market data for the chart: candles on any timeframe from ClickHouse's 30-second bars,
and the live feed (the MT5 collector posts ticks here; they are relayed to open charts over the
ticks WebSocket in consumers.py).

Bars start where TradingView's OANDA bars start: each trading day opens at 17:00 New York, which
is 00:00 on Vantage's server clock (New York + 7 h), so intraday bars count from there, daily
bars are labelled with the server date, weeks start on Monday (the Sunday-evening open) and
months are calendar months.

Intraday bars shorter than 4 hours that don't fit evenly into 4 hours (45m, 50m, 70m…) restart at
each 4-hour bar's start: the 4-hour window holds whole bars and then a short one up to its end
(45m: five, then 15 minutes), so they never cross a 4-hour candle's edge and a 4-hour candle's high
and low are always theirs (unlike TradingView, whose 45-minute bars run across it).

The bar being built right now (inside the current 30 seconds) lives in memory only: closed
30-second bars go to ClickHouse, and each candles reply adds the open one on top.

15 and 45 seconds can't be made from 30-second bars: the collector also stores 15-second bars, in
tick_bars_15s (from when it started doing so, plus the week it catches up on), and those charts
are built from them.
"""
import hmac
import json
import os
import re
import threading
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from rest_framework import status
from rest_framework.decorators import api_view, authentication_classes, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

NY = ZoneInfo("America/New_York")
SERVER_SHIFT = 7 * 3600          # Vantage server clock = New York + 7 h
# NSE indices (Angel One, pipeline/marketdata/angel_one.py) keep India's clock instead, shifted so their
# day starts at the 09:15 IST open: intraday bars from 09:15 (09:15, 10:15… as on TradingView), daily
# bars on the IST date
IST_SYMBOLS = {"NIFTY50", "BANKNIFTY", "FINNIFTY"}
# "XAUUSD.DUKAS": the same instrument's Dukascopy prices (pipeline/marketdata/dukascopy_history.py, in
# market.bars_1s / bars_1m, source "dukascopy"), on gold's sessions; a chart of its own, never mixed in
DUKAS_SUFFIX = ".DUKAS"
MD_DB = os.environ.get("MD_CLICKHOUSE_DATABASE", "market")
NSE_SHIFT = 19800 - (9 * 3600 + 15 * 60)
SYMBOL_RE = re.compile(r"^[A-Z0-9][A-Z0-9._-]{0,23}$")
INTERVAL_RE = re.compile(r"^(\d{1,4})(s|min|h|day|week|month)$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$")
MAX_BARS = 5000
MAX_TICKS_PER_POST = 5000
MAX_CLOSED_PER_POST = 20000

# symbol -> {"bar": [t_ms, o, h, l, c, n], "bid", "ask", "t": last tick ms (UTC), "rx": receive time}
LIVE: dict[str, dict] = {}
_lock = threading.Lock()
_cache: dict[tuple, tuple[float, list]] = {}
_KEY_LOCKS: dict[tuple, threading.Lock] = {}

# Raw ticks (bid / ask, to the millisecond), kept for the replay "like the live market": every tick
# the collector sends for TICKS_SYMBOLS (gold) is stored, in batches (ClickHouse wants few large
# inserts, not four small ones a second). Kept for ever (TICKS_TTL_DAYS 0); a number of days drops
# older ones. Other symbols are kept as bars only.
TICKS_TTL_DAYS = int(os.environ.get("TICKS_TTL_DAYS", "0"))
TICKS_SYMBOLS = {s.strip().upper() for s in os.environ.get("TICKS_SYMBOLS", "XAUUSD").split(",") if s.strip()}
TICK_FLUSH_S = 5.0
TICK_FLUSH_ROWS = 20000
MAX_TICKS_SERVED = 60000          # one /live/ticks/ answer
MAX_TICK_WINDOW_S = 4 * 3600
_tick_buf: list[str] = []
_tick_lock = threading.Lock()
_tick_flushed = 0.0
_ticks_ready = False


def group_of(symbol: str) -> str:
    return f"ticks.{symbol}"


def _ch():
    from pipeline.clickhouse_client import ClickHouseClient
    return ClickHouseClient()


def _db() -> str:
    from pipeline.config import CONFIG
    return CONFIG.CH_DATABASE


# ------------------------------------------------------------------ bar boundaries

def _server_secs(utc_s: float, symbol: str = "") -> int:
    """UTC seconds -> seconds on Vantage's server clock (New York + 7 h), or the NSE clock"""
    if symbol in IST_SYMBOLS:
        return int(utc_s + NSE_SHIFT)
    off = datetime.fromtimestamp(utc_s, NY).utcoffset().total_seconds()
    return int(utc_s + SERVER_SHIFT + off)


def parse_interval(interval: str):
    """("intraday", seconds) | ("day"|"week"|"month", n) | None"""
    m = INTERVAL_RE.match(interval or "")
    if not m:
        return None
    n, unit = int(m.group(1)), m.group(2)
    if n <= 0:
        return None
    if unit in ("s", "min", "h"):
        secs = n * {"s": 1, "min": 60, "h": 3600}[unit]
        # Built from 30-second bars, 15-second ones for 15 s / 45 s, 1-second ones for the rest (1 s, 3 s, 7 s…)
        if secs > 86400:
            return None
        return ("intraday", secs)
    return (unit, n)


BLOCK = 4 * 3600


def in_blocks(n: int) -> bool:
    """An intraday length that restarts at each 4-hour boundary: up to 2 hours, not fitting evenly into 4
    (45m, 50m, 90m…); 3h and longer keep counting from the day's start"""
    return n <= 7200 and BLOCK % n != 0


def _bucket_sql(kind: str, n: int) -> str:
    """ClickHouse expression for the bar label (unix seconds) of a 30-second row, given u (UTC
    seconds) and s (server-clock seconds). Intraday bars restart at each server midnight (and those
    that don't fit evenly into 4 hours, at each 4-hour boundary)."""
    if kind == "intraday" and in_blocks(n):
        return f"(intDiv(s, {BLOCK}) * {BLOCK} + intDiv(s % {BLOCK}, {n}) * {n}) - (s - u)"
    if kind == "intraday":
        return f"(intDiv(s, 86400) * 86400 + intDiv(s % 86400, {n}) * {n}) - (s - u)"
    day = "toDate(toDateTime(intDiv(s, 86400) * 86400, 'UTC'))"
    if kind == "day":
        date = day if n == 1 else f"toDate(toDateTime(intDiv(intDiv(s, 86400), {n}) * {n} * 86400, 'UTC'))"
    elif kind == "week":
        # Monday-based weeks (1970-01-05 was a Monday: day 4)
        date = f"toDate(toDateTime((4 + intDiv(intDiv(s, 86400) - 4, {7 * n}) * {7 * n}) * 86400, 'UTC'))"
    else:
        mon = f"(toYear({day}) * 12 + toMonth({day}) - 1)"
        date = f"makeDate(intDiv(intDiv({mon}, {n}) * {n}, 12), (intDiv({mon}, {n}) * {n}) % 12 + 1, 1)"
    return f"toUnixTimestamp(toDateTime({date}, 'UTC'))"


def bucket_of(kind: str, n: int, t_ms: int, symbol: str = "") -> int:
    """The same label in Python, for the live bar"""
    u = t_ms // 1000
    s = _server_secs(u, symbol)
    if kind == "intraday" and in_blocks(n):
        return (s // BLOCK * BLOCK + (s % BLOCK) // n * n) - (s - u)
    if kind == "intraday":
        return (s // 86400 * 86400 + (s % 86400) // n * n) - (s - u)
    d = s // 86400
    if kind == "day":
        return d // n * n * 86400
    if kind == "week":
        return (4 + (d - 4) // (7 * n) * (7 * n)) * 86400
    dt = datetime.fromtimestamp(d * 86400, timezone.utc)
    mon = (dt.year * 12 + dt.month - 1) // n * n
    return int(datetime(mon // 12, mon % 12 + 1, 1, tzinfo=timezone.utc).timestamp())


def _table(kind: str, n: int) -> str:
    """The stored bars a timeframe is built from"""
    if kind != "intraday" or n % 30 == 0:
        return "tick_bars"
    return "tick_bars_15s" if n % 15 == 0 else "tick_bars_1s"


_tables_ready: set = set()


def _ensure_bars(ch, table: str) -> None:
    """The 15- or 1-second bars' table (made the first time it's needed), like tick_bars"""
    if table == "tick_bars" or table in _tables_ready:
        return
    from pipeline.config import CONFIG
    sql = (f"CREATE TABLE IF NOT EXISTS {_db()}.{table} ("
           " symbol LowCardinality(String), ts DateTime64(3, 'UTC') CODEC(Delta, ZSTD(3)),"
           " open Float64, high Float64, low Float64, close Float64, ticks UInt32)"
           " ENGINE = ReplacingMergeTree() ORDER BY (symbol, ts)"
           f" TTL toDateTime(ts) + toIntervalDay({CONFIG.DATA_TTL_DAYS}) SETTINGS index_granularity = 8192")
    r = ch._session.post(f"{ch._base}/", params={"database": _db()}, data=sql.encode(), timeout=30)
    r.raise_for_status()
    _tables_ready.add(table)


def _ensure_ticks(ch) -> None:
    """The raw ticks' table (made the first time it's needed). Re-sent ticks (a backfill over what
    the collector already sent) fold into one row."""
    global _ticks_ready
    if _ticks_ready:
        return
    sql = (f"CREATE TABLE IF NOT EXISTS {_db()}.ticks_raw ("
           " symbol LowCardinality(String), ts DateTime64(3, 'UTC') CODEC(Delta, ZSTD(3)),"
           " bid Float64 CODEC(Gorilla, ZSTD(1)), ask Float64 CODEC(Gorilla, ZSTD(1)))"
           " ENGINE = ReplacingMergeTree() ORDER BY (symbol, ts, bid, ask)"
           + (f" TTL toDateTime(ts) + toIntervalDay({TICKS_TTL_DAYS})" if TICKS_TTL_DAYS > 0 else "")
           + " SETTINGS index_granularity = 8192")
    r = ch._session.post(f"{ch._base}/", params={"database": _db()}, data=sql.encode(), timeout=30)
    r.raise_for_status()
    _ticks_ready = True


def _store_ticks(sym: str, ticks: list, force: bool = False) -> None:
    """Adds ticks to the batch (TICKS_SYMBOLS only); writes the batch when it's big or old enough"""
    global _tick_flushed
    if sym.upper() not in TICKS_SYMBOLS:
        ticks = []
    with _tick_lock:
        _tick_buf.extend(f"{sym}\t{t / 1000:.3f}\t{b}\t{a}" for t, b, a in ticks if b and b > 0)
        now = time.time()
        if not _tick_buf or (not force and len(_tick_buf) < TICK_FLUSH_ROWS and now - _tick_flushed < TICK_FLUSH_S):
            return
        rows = _tick_buf[:]
        _tick_buf.clear()
        _tick_flushed = now
    try:
        ch = _ch()
        _ensure_ticks(ch)
        r = ch._session.post(f"{ch._base}/", params={"database": _db(), "query": f"INSERT INTO {_db()}.ticks_raw FORMAT TabSeparated"},
                             data=("\n".join(rows) + "\n").encode(), timeout=30)
        r.raise_for_status()
    except Exception as e:
        import logging
        logging.getLogger("core.market").warning("ticks not stored (%d): %s", len(rows), e)
        with _tick_lock:
            if len(_tick_buf) < 200000:       # try again with the next batch
                _tick_buf[:0] = rows


def _span(kind: str, n: int) -> int:
    return {"intraday": n, "day": 86400 * n, "week": 7 * 86400 * n, "month": 31 * 86400 * n}[kind]


def _parse_dt(value: str, end: bool) -> int | None:
    """'YYYY-MM-DD' (the whole day when it's an end) or 'YYYY-MM-DD HH:MM[:SS]', UTC -> unix s"""
    if not value or not DATE_RE.match(value):
        return None
    if len(value) == 10:
        t = int(datetime.fromisoformat(value).replace(tzinfo=timezone.utc).timestamp())
        return t + 86399 if end else t
    return int(datetime.fromisoformat(value).replace(tzinfo=timezone.utc).timestamp())


# ------------------------------------------------------------------ candles

def _clock_sql(symbol: str) -> str:
    """_server_secs in ClickHouse, given ts and u (its UTC seconds)"""
    if symbol in IST_SYMBOLS:
        return f"u + {NSE_SHIFT}"
    return f"u + {SERVER_SHIFT} + timeZoneOffset(toTimeZone(ts, 'America/New_York'))"


def query_bars(symbol: str, kind: str, n: int, end: int | None, start: int | None, limit: int) -> list:
    # Days, weeks and months from the stored daily bars (core/daybars); if those can't be had, as before
    if kind != "intraday" and not symbol.endswith(DUKAS_SUFFIX):
        from . import daybars
        try:
            daybars.refresh("live", symbol, lambda a, b: _query_bars_direct(symbol, "day", 1, b, a, 100000),
                            lambda: _first_bar(symbol))
            rows = daybars.read("live", symbol, _bucket_sql(kind, n), "d AS s, d AS u", end, start, limit)
            return [[int(k), float(o), float(h), float(l), float(c), int(v)] for k, o, h, l, c, v, _bv, _nb in rows]
        except Exception as e:  # noqa: BLE001
            import logging
            logging.getLogger("core.market").warning("day bars unavailable for %s, adding them up: %s", symbol, e)
    return _query_bars_direct(symbol, kind, n, end, start, limit)


def _first_bar(symbol: str) -> int | None:
    ch = _ch()
    sql = f"SELECT toUnixTimestamp(min(ts)) FROM {_db()}.tick_bars WHERE symbol = '{symbol}' FORMAT TabSeparated"
    r = ch._session.post(f"{ch._base}/", params={"database": _db()}, data=sql.encode(), timeout=20)
    r.raise_for_status()
    v = int(r.text.strip() or "0")
    return v or None


def _query_bars_direct(symbol: str, kind: str, n: int, end: int | None, start: int | None, limit: int) -> list:
    span = _span(kind, n)
    where = [f"symbol = '{symbol}'"]
    having = []
    source, ticks = f"{_db()}.{_table(kind, n)}", "ticks"
    if symbol.endswith(DUKAS_SUFFIX):
        # (minutes and longer from the 1-minute rollup; FINAL: a re-fetched hour counts once)
        source = f"{MD_DB}.{'bars_1s' if kind == 'intraday' and n % 60 else 'bars_1m'} FINAL"
        where = [f"source = 'dukascopy'", f"symbol = '{symbol[:-len(DUKAS_SUFFIX)]}'"]
        ticks = "trades AS ticks"
    if symbol in IST_SYMBOLS:
        # only NSE's session (09:15-15:30 IST: the clock's first 6 h 15 min), as on TradingView
        where.append(f"(toUnixTimestamp(ts) + {NSE_SHIFT}) % 86400 < {(6 * 60 + 15) * 60}")
    if end is not None:
        where.append(f"ts < toDateTime64({end + span + 86400}, 3, 'UTC')")
        having.append(f"k <= {end}")
    if start is not None:
        where.append(f"ts >= toDateTime64({start - span}, 3, 'UTC')")
        having.append(f"k >= {start}")
    elif kind == "intraday":
        # Enough raw rows for `limit` bars across weekends and holidays
        upto = end if end is not None else int(time.time())
        where.append(f"ts >= toDateTime64({upto - limit * n * 2 - 5 * 86400}, 3, 'UTC')")
    sql = (
        "SELECT k, argMin(open, ts) AS o, max(high) AS h, min(low) AS l, argMax(close, ts) AS c, "
        "sum(ticks) AS v FROM ("
        f"SELECT ts, open, high, low, close, {ticks}, toUnixTimestamp(ts) AS u, "
        f"{_clock_sql(symbol)} AS s, "
        f"{_bucket_sql(kind, n)} AS k FROM {source} WHERE {' AND '.join(where)}"
        f") GROUP BY k {'HAVING ' + ' AND '.join(having) if having else ''} "
        f"ORDER BY k DESC LIMIT {limit} FORMAT JSONCompact"
    )
    ch = _ch()
    if not symbol.endswith(DUKAS_SUFFIX):
        _ensure_bars(ch, _table(kind, n))
    r = ch._session.post(f"{ch._base}/", params={"database": _db()}, data=sql.encode(), timeout=20)
    r.raise_for_status()
    rows = json.loads(r.text)["data"]
    rows.reverse()
    return [[int(k), float(o), float(h), float(l), float(c), int(v)] for k, o, h, l, c, v in rows]


def _with_live(symbol: str, kind: str, n: int, bars: list) -> list:
    live = LIVE.get(symbol)
    # (the open 15-second bar for timeframes built from 15-second bars)
    open_bar = live and live.get({"tick_bars_15s": "bar15", "tick_bars_1s": "bar1"}.get(_table(kind, n), "bar"))
    if not open_bar:
        return bars
    t, o, h, l, c, cnt = open_bar
    k = bucket_of(kind, n, t, symbol)
    if bars and bars[-1][0] == k:
        last = bars[-1]
        bars[-1] = [k, last[1], max(last[2], h), min(last[3], l), c, last[5] + cnt]
    elif not bars or k > bars[-1][0]:
        bars.append([k, o, h, l, c, cnt])
    return bars


@api_view(["GET"])
@authentication_classes([])
@permission_classes([AllowAny])
def candles(request):
    """?symbol=XAUUSD&interval=4h[&end_date=…][&start_date=…][&limit=5000]
    -> {"bars": [[unix_s, o, h, l, c, ticks], …] oldest first, "meta": {…}}. Daily and longer
    bars are labelled with their date at 00:00 UTC, as the chart's other feed does."""
    sym = (request.query_params.get("symbol") or "").strip().upper().replace("/", "")
    if not SYMBOL_RE.match(sym):
        return Response({"error": "bad symbol"}, status=status.HTTP_400_BAD_REQUEST)
    spec = parse_interval(request.query_params.get("interval") or "30s")
    if not spec:
        return Response({"error": "unsupported interval"}, status=status.HTTP_400_BAD_REQUEST)
    kind, n = spec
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
        end = None    # "up to the future" is the latest window

    key = (sym, kind, n, end, start, limit)
    hit = _cache.get(key)
    if hit and hit[0] > time.time():
        bars = [b[:] for b in hit[1]]
    else:
        # One query per window at a time: the others wait for it and take its answer (daily bars are
        # built from millions of second bars; several charts asking at once overloaded ClickHouse)
        with _KEY_LOCKS.setdefault(key, threading.Lock()):
            hit = _cache.get(key)
            if hit and hit[0] > time.time():
                bars = [b[:] for b in hit[1]]
            else:
                try:
                    bars = query_bars(sym, kind, n, end, start, limit)
                except Exception as e:
                    import logging
                    logging.getLogger("core.market").warning("candles unavailable for %s: %s", sym, e)
                    # A failure, not "no bars": the chart retries instead of taking it as an empty store
                    return Response({"error": "candles unavailable", "meta": {"symbol": sym, "source": "unavailable"}},
                                    status=status.HTTP_503_SERVICE_UNAVAILABLE)
                if len(_cache) > 300:
                    _cache.clear()
                if len(_KEY_LOCKS) > 600:
                    _KEY_LOCKS.clear()
                # The latest window is re-read every few seconds (hourly and longer bars once a minute: the
                # live price still moves their last bar, _with_live below); older windows don't change
                big = kind != "intraday" or n >= 3600
                _cache[key] = (time.time() + ((60 if big else 5) if end is None else 600), [b[:] for b in bars])
    if end is None:
        bars = _with_live(sym, kind, n, bars)
    return Response({"bars": bars, "meta": {"symbol": sym, "interval": request.query_params.get("interval") or "30s",
                                            "source": "dukascopy" if sym.endswith(DUKAS_SUFFIX) else "vantage", "live": live_age(sym) is not None}})


def live_age(symbol: str) -> float | None:
    """Seconds since the collector last posted for the symbol, None when it isn't streaming"""
    live = LIVE.get(symbol)
    if not live:
        return None
    age = time.time() - live["rx"]
    return age if age < 120 else None


def live_snapshot(symbol: str) -> dict | None:
    live = LIVE.get(symbol)
    if not live or live_age(symbol) is None:
        return None
    return {"type": "tick", "s": symbol, "t": live["t"], "p": live["bid"], "a": live["ask"],
            "h": live["bid"], "l": live["bid"], "n": 0}


# ------------------------------------------------------------------ ingest (from the collector)

def _authorized(request) -> bool:
    token = os.environ.get("LIVE_INGEST_TOKEN", "")
    given = request.headers.get("X-Ingest-Token", "")
    return len(token) >= 32 and hmac.compare_digest(token.encode(), given.encode())


def _num(x) -> float:
    v = float(x)
    if v != v or v in (float("inf"), float("-inf")):
        raise ValueError("not a number")
    return v


def _bar(row) -> list:
    t, o, h, l, c, n = row
    return [int(t), _num(o), _num(h), _num(l), _num(c), int(n)]


@api_view(["GET", "POST"])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([])
def ingest(request):
    """The MT5 collector's endpoint (header X-Ingest-Token).
    GET ?symbol=[&res=15] -> {"last_ts": ms of the newest stored 30-second (15-second) bar}
    (where to resume from).
    POST {"symbol", "ticks": [[t_ms, bid, ask], …], "bar": [t_ms, o, h, l, c, n] (open bar),
          "closed": [[t_ms, o, h, l, c, n], …], "bar15", "closed15", "bar1", "closed1" (the same for 15- and
          1-second bars)}
    -> closed bars to ClickHouse, ticks to the charts and to the raw ticks' table.
    POST {"symbol", "ticks", "backfill": true} -> past ticks to the raw ticks' table only."""
    if not _authorized(request):
        return Response({"error": "forbidden"}, status=status.HTTP_403_FORBIDDEN)
    if request.method == "GET":
        sym = (request.query_params.get("symbol") or "").upper()
        if not SYMBOL_RE.match(sym):
            return Response({"error": "bad symbol"}, status=status.HTTP_400_BAD_REQUEST)
        ch = _ch()
        table = {"15": "tick_bars_15s", "1": "tick_bars_1s"}.get(request.query_params.get("res") or "", "tick_bars")
        _ensure_bars(ch, table)
        rows = ch.query(f"SELECT toUnixTimestamp64Milli(max(ts)) AS t FROM {_db()}.{table} WHERE symbol = '{sym}'")
        return Response({"last_ts": int(rows[0]["t"]) if rows and rows[0].get("t") not in (None, "") else 0})

    d = request.data if isinstance(request.data, dict) else {}
    sym = str(d.get("symbol") or "").upper()
    if not SYMBOL_RE.match(sym):
        return Response({"error": "bad symbol"}, status=status.HTTP_400_BAD_REQUEST)
    try:
        ticks = [(int(t), _num(b), _num(a)) for t, b, a in (d.get("ticks") or [])[:MAX_TICKS_PER_POST]]
        closed = [_bar(r) for r in (d.get("closed") or [])[:MAX_CLOSED_PER_POST]]
        bar = _bar(d["bar"]) if d.get("bar") else None
        closed15 = [_bar(r) for r in (d.get("closed15") or [])[:MAX_CLOSED_PER_POST]]
        bar15 = _bar(d["bar15"]) if d.get("bar15") else None
        closed1 = [_bar(r) for r in (d.get("closed1") or [])[:MAX_CLOSED_PER_POST]]
        bar1 = _bar(d["bar1"]) if d.get("bar1") else None
    except (TypeError, ValueError, KeyError):
        return Response({"error": "bad payload"}, status=status.HTTP_400_BAD_REQUEST)

    for table, rows in (("tick_bars", closed), ("tick_bars_15s", closed15), ("tick_bars_1s", closed1)):
        if not rows:
            continue
        body = "\n".join(f"{sym}\t{t / 1000:.3f}\t{o}\t{h}\t{l}\t{c}\t{n}" for t, o, h, l, c, n in rows) + "\n"
        ch = _ch()
        _ensure_bars(ch, table)
        r = ch._session.post(f"{ch._base}/", params={"database": _db(), "query": f"INSERT INTO {_db()}.{table} FORMAT TabSeparated"},
                             data=body.encode(), timeout=30)
        if r.status_code // 100 != 2:
            return Response({"error": "store failed"}, status=status.HTTP_502_BAD_GATEWAY)
        _cache.clear()

    # A backfill of past ticks or 1-second bars (pipeline/tick_backfill.py): stored, not sent to the charts as live
    if d.get("backfill"):
        _store_ticks(sym, ticks, force=True)
        return Response({"ok": True, "ticks_stored": len(ticks)})
    if ticks:
        _store_ticks(sym, ticks)

    with _lock:
        live = LIVE.setdefault(sym, {"bar": None, "bid": None, "ask": None, "t": 0, "rx": 0})
        live["rx"] = time.time()
        if bar:
            live["bar"] = bar
        if bar15:
            live["bar15"] = bar15
        if bar1:
            live["bar1"] = bar1
        if ticks:
            t, bid, ask = ticks[-1]
            live.update(t=t, bid=bid, ask=ask)
    # The mobile terminal's stops and pending orders on this symbol (core/mobile.py)
    if ticks:
        from . import mobile
        mobile.check_symbol(sym, ticks[-1][1], ticks[-1][2] or ticks[-1][1])
    if ticks:
        bids = [b for _, b, _ in ticks]
        msg = {"type": "tick", "s": sym, "t": ticks[-1][0], "o": ticks[0][1], "p": ticks[-1][1], "a": ticks[-1][2],
               "h": max(bids), "l": min(bids), "n": len(ticks)}
        layer = get_channel_layer()
        if layer is not None:
            async_to_sync(layer.group_send)(group_of(sym), {"type": "tick.message", "data": msg})
    return Response({"ok": True, "stored": len(closed), "stored15": len(closed15)})


@api_view(["GET"])
@authentication_classes([])
@permission_classes([AllowAny])
def ticks(request):
    """?symbol=XAUUSD&start=<unix s>[&end=<unix s>][&ask=1] -> {"ticks": [[t_ms, bid(, ask)], …] oldest first, at most
    MAX_TICKS_SERVED and MAX_TICK_WINDOW_S from start; "to": unix s they cover up to (the next
    request starts there); "next": the first stored tick at or after start (null: none), so a
    replay knows where tick data begins}"""
    sym = (request.query_params.get("symbol") or "").strip().upper().replace("/", "")
    if not SYMBOL_RE.match(sym):
        return Response({"error": "bad symbol"}, status=status.HTTP_400_BAD_REQUEST)
    try:
        start = float(request.query_params["start"])
        end = float(request.query_params.get("end") or start + MAX_TICK_WINDOW_S)
    except (KeyError, ValueError):
        return Response({"error": "start (and end) are unix seconds"}, status=status.HTTP_400_BAD_REQUEST)
    end = min(end, start + MAX_TICK_WINDOW_S)
    if end <= start:
        return Response({"error": "end must be after start"}, status=status.HTTP_400_BAD_REQUEST)
    try:
        ch = _ch()
        _ensure_ticks(ch)
        _store_ticks(sym, [], force=True)          # what's waiting in the batch is servable too
        base = f"FROM {_db()}.ticks_raw FINAL WHERE symbol = '{sym}'"
        with_ask = request.query_params.get("ask") == "1"
        rows = ch.query(f"SELECT toUnixTimestamp64Milli(ts) AS t, bid{', ask' if with_ask else ''} {base} AND ts >= toDateTime64({start:.3f}, 3, 'UTC') "
                        f"AND ts < toDateTime64({end:.3f}, 3, 'UTC') ORDER BY ts LIMIT {MAX_TICKS_SERVED}")
        first = ch.query(f"SELECT toUnixTimestamp64Milli(min(ts)) AS t {base} AND ts >= toDateTime64({start:.3f}, 3, 'UTC')")
    except Exception as e:
        import logging
        logging.getLogger("core.market").warning("ticks unavailable for %s: %s", sym, e)
        return Response({"error": "ticks unavailable"}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    out = [[int(r["t"]), float(r["bid"]), max(float(r["ask"]), float(r["bid"]))] if with_ask else [int(r["t"]), float(r["bid"])] for r in rows]
    nxt = int(first[0]["t"]) if first and first[0].get("t") not in (None, "", 0, "0") else None
    # (a full answer stops at its last tick: the next request starts just after it)
    covered = out[-1][0] / 1000 + 0.001 if len(out) >= MAX_TICKS_SERVED else end
    return Response({"ticks": out, "to": covered, "next": nxt / 1000 if nxt else None})


# ---- NSE option chains (pipeline/marketdata/angel_one.py option-chain posts them from Angel One's
# market data: each strike's call and put last price, open interest and its change, volume, best bid /
# ask). The latest one per index is kept in memory and in MEDIA_ROOT/option_chains/<symbol>.json.
_OPTION_CHAINS: dict = {}
_OC_SYMBOLS = {"NIFTY", "BANKNIFTY", "FINNIFTY"}


def _oc_path(sym):
    from django.conf import settings
    d = os.path.join(settings.MEDIA_ROOT, "option_chains")
    os.makedirs(d, exist_ok=True)
    return os.path.join(d, f"{sym}.json")


@api_view(['GET', 'POST'])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([])
def option_chain(request):
    """GET ?symbol=NIFTY -> the latest chain {symbol, expiry, expiries, spot, t, rows: [{strike, ce, pe}]}.
    POST (X-Ingest-Token) the same -> kept as the latest."""
    import json as _json
    if request.method == 'POST':
        if not _authorized(request):
            return Response({"error": "forbidden"}, status=status.HTTP_403_FORBIDDEN)
        d = request.data if isinstance(request.data, dict) else {}
        sym = str(d.get("symbol") or "").upper()
        if sym not in _OC_SYMBOLS or not isinstance(d.get("rows"), list):
            return Response({"error": "bad chain"}, status=status.HTTP_400_BAD_REQUEST)
        _OPTION_CHAINS[sym] = d
        try:
            with open(_oc_path(sym), "w") as f:
                _json.dump(d, f)
        except OSError:
            pass
        return Response({"ok": True, "rows": len(d["rows"])})
    sym = (request.query_params.get("symbol") or "NIFTY").upper().replace("50", "")
    if sym not in _OC_SYMBOLS:
        return Response({"error": "Option chains are for NIFTY, BANKNIFTY and FINNIFTY"}, status=status.HTTP_400_BAD_REQUEST)
    d = _OPTION_CHAINS.get(sym)
    if d is None:
        try:
            with open(_oc_path(sym)) as f:
                d = _json.load(f)
            _OPTION_CHAINS[sym] = d
        except (OSError, ValueError):
            return Response({"error": "No option chain yet"}, status=status.HTTP_404_NOT_FOUND)
    return Response(d)


@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([])
def broker_status(request):
    """The MT5 collector (X-Ingest-Token) says whether its broker account signs in:
    POST {"login", "ok", "message"}. Refused: one open BrokerAlert (the admin's reminder, the site's
    maintenance notice); signed in: the open ones are closed."""
    if not _authorized(request):
        return Response({"error": "forbidden"}, status=status.HTTP_403_FORBIDDEN)
    from django.utils import timezone as djtz
    from .models import BrokerAlert
    d = request.data if isinstance(request.data, dict) else {}
    try:
        login = int(d.get("login") or 0)
    except (TypeError, ValueError):
        return Response({"error": "bad login"}, status=status.HTTP_400_BAD_REQUEST)
    open_ = BrokerAlert.objects.filter(resolved_at__isnull=True)
    if d.get("ok") is True:
        open_.update(resolved_at=djtz.now())
    elif not open_.filter(login=login).exists():
        BrokerAlert.objects.create(login=login, message=str(d.get("message") or "")[:200])
    return Response({"ok": True})


@api_view(["GET"])
@permission_classes([AllowAny])
def maintenance(request):
    """For the site's pages: {"on": bool, "message"} (the maintenance notice, core/models.Maintenance)"""
    from .models import Maintenance
    m = Maintenance.current()
    on = m.is_on()
    return Response({"on": on, "message": m.message if on else ""})
