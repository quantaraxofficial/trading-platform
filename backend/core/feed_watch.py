"""Watches the live feeds: every minute, each symbol that had live bars in the last week is checked;
if its market is open (its trading hours, below) and its newest bar is older than STALE, a FeedOutage
is recorded (one per stoppage) and shows in the admin's notifications bell (core/admin_notices.py).
When its bars come back the outage is closed (resumed_at). One thread per server process; several
processes only ever keep one open outage per symbol."""
import logging
import os
import sys
import threading
import time
from datetime import datetime, timedelta, timezone as tz

log = logging.getLogger("core.feed_watch")
CHECK_S = 60
STALE = timedelta(minutes=5)
_thread = None

CRYPTO_QUOTES = ("USDT", "USDC", "BUSD", "FDUSD")


def market_open(symbol: str, now: datetime) -> bool:
    """Is the symbol's market trading now (UTC)? Crypto: always. Indian (Angel One) symbols: Mon-Fri
    03:45-10:00 UTC (09:15-15:30 IST). Everything else (forex, metals, oil, index CFDs): Sunday 23:10
    to Friday 20:55 UTC, less the daily break 20:55-23:10 UTC: the broker's break (server midnight, metals
    an hour) is 21:00-22:00 UTC in summer and 22:00-23:00 UTC in winter, so the window covers both."""
    s = symbol.upper()
    if s.endswith(CRYPTO_QUOTES) or s.startswith(("BTC", "ETH")):
        return True
    wd, minutes = now.weekday(), now.hour * 60 + now.minute
    if "NIFTY" in s or s.startswith(("SENSEX", "BANKEX")) or s.endswith((".NS", ".BO", "-EQ")):
        return wd < 5 and 3 * 60 + 45 <= minutes < 10 * 60
    # rupee pairs trade shorter hours at the broker: about 02:00-21:00 UTC in winter, 01:00-20:00 in
    # summer; closed 19:55-02:10 UTC covers both
    if "INR" in s and (minutes >= 19 * 60 + 55 or minutes < 2 * 60 + 10):
        return False
    if 20 * 60 + 55 <= minutes < 23 * 60 + 10:
        return False
    if wd == 5:
        return False
    if wd == 4:
        return minutes < 20 * 60 + 55
    if wd == 6:
        return minutes >= 23 * 60 + 10
    return True


def _last_bars() -> dict:
    from pipeline.clickhouse_client import ClickHouseClient
    from pipeline.config import CONFIG
    rows = ClickHouseClient().query(
        "SELECT symbol, toUnixTimestamp(max(ts)) AS t "
        f"FROM {CONFIG.CH_DATABASE}.tick_bars WHERE ts >= now() - toIntervalDay(7) GROUP BY symbol")
    return {r["symbol"]: datetime.fromtimestamp(int(r["t"]), tz.utc) for r in rows if r.get("t") not in (None, "")}


def check(now: datetime | None = None, last: dict | None = None):
    from .models import FeedOutage
    now = now or datetime.now(tz.utc)
    last = _last_bars() if last is None else last
    for sym, at in last.items():
        stale = now - at > STALE and market_open(sym, now) and market_open(sym, now - STALE)
        open_ = FeedOutage.objects.filter(symbol=sym, resumed_at__isnull=True)
        if stale and not open_.exists():
            FeedOutage.objects.create(symbol=sym, last_bar_at=at)
            log.warning("live feed stopped: %s (last bar %s)", sym, at)
        elif not stale and now - at <= STALE:
            open_.update(resumed_at=now)


def _loop():
    from django.db import close_old_connections
    time.sleep(CHECK_S)
    while True:
        try:
            close_old_connections()
            check()
        except Exception as e:   # (no ClickHouse here, e.g. a local run: try again next minute)
            log.debug("feed watch: %s", e)
        time.sleep(CHECK_S)


def start():
    global _thread
    if _thread or "test" in sys.argv or os.environ.get("FEED_WATCH") == "0":
        return
    _thread = threading.Thread(target=_loop, name="feed-watch", daemon=True)
    _thread.start()
