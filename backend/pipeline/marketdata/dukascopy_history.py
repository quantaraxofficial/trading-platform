"""Dukascopy tick history (forex, metals, oil, index CFDs) as 1-second bars, into market.bars_1s with
source = "dukascopy".

Dukascopy publishes each instrument's ticks hour by hour as LZMA-compressed files
(datafeed.dukascopy.com/datafeed/<CODE>/<year>/<month 0-11>/<day>/<hour>h_ticks.bi5). Each tick is 20
bytes: milliseconds into the hour, ask, bid (whole numbers: divide by the instrument's scale), ask
volume, bid volume. A 1-second bar is the bid's open / high / low / close in that second (what
TradingView shows for these markets), its volume the sum of bid and ask volumes (Dukascopy's
liquidity, in millions of units, not traded volume), its "trades" the number of ticks.

Dukascopy limits how fast it can be read: a few quick requests in a row get "503 Service
Unavailable" for about a minute. This keeps to one request every --pace seconds (default 1.5) and,
on a 503, waits and slows down. It never tries to get round that limit.

Done hours are recorded in ingest_log (as whole days, once all 24 hours of a day are in), so a
rerun carries on where it stopped. --follow keeps going: every 15 minutes it fetches the hours that
have been published since (Dukascopy publishes an hour shortly after it ends).

  python -m pipeline.marketdata.dukascopy_history --from 2025-01-01
  python -m pipeline.marketdata.dukascopy_history --from 2025-01-01 --back-to 2015-01-01 --follow
  python -m pipeline.marketdata.dukascopy_history --symbols XAUUSD,USA500IDXUSD --from 2025-06-02 --to 2025-06-02 --dry-run
  python -m pipeline.marketdata.dukascopy_history --check            # each default instrument's price level
"""
import argparse
import logging
import lzma
import struct
import sys
import time
from datetime import date, datetime, timedelta, timezone

import requests

from .store import open_store
from .symbols import DUKASCOPY, DUKASCOPY_RANGE

log = logging.getLogger("pipeline.marketdata.dukascopy_history")
SOURCE, DATASET = "dukascopy", "ticks_1s"
URL = "https://datafeed.dukascopy.com/datafeed/{code}/{y}/{m:02d}/{d:02d}/{h:02d}h_ticks.bi5"
TICK = struct.Struct(">IIIff")


class Pacer:
    """One request at a time, at least `pace` seconds apart; a 503 means 'too fast': wait, then go
    slower for a while"""

    def __init__(self, pace: float) -> None:
        self.base = self.pace = pace
        self.last = 0.0
        self.s = requests.Session()
        self.s.headers["User-Agent"] = "tradepilot-marketdata/1.0"

    def get(self, url: str) -> bytes | None:
        """The file's bytes; b"" for an hour without ticks; None when there's no such file"""
        for attempt in range(12):
            wait = self.last + self.pace - time.time()
            if wait > 0:
                time.sleep(wait)
            self.last = time.time()
            try:
                r = self.s.get(url, timeout=60)
            except (requests.ConnectionError, requests.Timeout) as e:
                log.warning("%s: %s", url, e)
                time.sleep(15)
                continue
            if r.status_code == 200:
                self.pace = max(self.base, self.pace * 0.97)  # back towards the normal pace
                return r.content
            if r.status_code == 404:
                return None
            if r.status_code in (429, 503):
                self.pace = min(self.pace * 1.5, 20.0)
                pause = 60 * min(attempt + 1, 5)
                log.info("Dukascopy says slow down (%s): waiting %ds, then one request every %.1fs", r.status_code, pause, self.pace)
                time.sleep(pause)
                continue
            log.warning("%s: HTTP %s", url, r.status_code)
            time.sleep(10)
        raise RuntimeError(f"could not download {url}")


def decode(raw: bytes, hour_ms: int, scale: float):
    """Ticks (ts_ms, bid, ask, bid_vol, ask_vol) of one hour's file"""
    if not raw:
        return []
    data = lzma.decompress(raw)
    out = []
    for i in range(0, len(data) - len(data) % 20, 20):
        ms, ask, bid, av, bv = TICK.unpack_from(data, i)
        out.append((hour_ms + ms, bid / scale, ask / scale, bv, av))
    return out


def to_seconds(ticks):
    """1-second bars (ts_ms, open, high, low, close, volume, ticks) of the bid"""
    bars = []
    cur = None
    for t, bid, ask, bv, av in ticks:
        sec = t - t % 1000
        if cur is None or cur[0] != sec:
            if cur:
                bars.append(tuple(cur))
            cur = [sec, bid, bid, bid, bid, bv + av, 1]
        else:
            cur[2] = max(cur[2], bid)
            cur[3] = min(cur[3], bid)
            cur[4] = bid
            cur[5] += bv + av
            cur[6] += 1
    if cur:
        bars.append(tuple(cur))
    return bars


def import_day(store, pacer: Pacer, code: str, scale: float, day: date, first_hour: int = 0) -> tuple[int, int]:
    """(bars inserted, the next hour still to fetch: 24 once the whole day is in) from first_hour on"""
    rows, h = [], first_hour
    while h < 24:
        start = datetime(day.year, day.month, day.day, h, tzinfo=timezone.utc)
        if start + timedelta(hours=1) > datetime.now(timezone.utc):
            break  # (this hour isn't over)
        raw = pacer.get(URL.format(code=code, y=day.year, m=day.month - 1, d=day.day, h=h))
        if raw is None and start + timedelta(hours=3) > datetime.now(timezone.utc):
            break  # (no file yet: published a little after the hour; a closed market's hour is an empty file)
        if raw:
            rows.extend(to_seconds(decode(raw, int(start.timestamp() * 1000), scale)))
        h += 1
    if rows:
        store.insert_bars(SOURCE, code, rows, ver=2)
    return len(rows), h


def check(pacer: Pacer, codes: list[str]) -> int:
    """Each instrument's price on a recent weekday at 14:00 UTC, against its expected range"""
    day = datetime.now(timezone.utc).date() - timedelta(days=2)
    while day.weekday() >= 5:
        day -= timedelta(days=1)
    bad = 0
    for code in codes:
        scale = DUKASCOPY[code][0]
        raw = pacer.get(URL.format(code=code, y=day.year, m=day.month - 1, d=day.day, h=14))
        ticks = decode(raw or b"", 0, scale)
        if not ticks:
            print(f"{code:16} no ticks on {day} 14:00 UTC")
            continue
        bid = ticks[len(ticks) // 2][1]
        lo, hi = DUKASCOPY_RANGE.get(code, (0, float("inf")))
        ok = lo <= bid <= hi
        bad += not ok
        print(f"{code:16} {bid:>14.5f}  ({len(ticks)} ticks)  {'ok' if ok else f'OUT OF RANGE {lo}-{hi}: scale wrong?'}")
    return 1 if bad else 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--symbols", default=",".join(DUKASCOPY))
    ap.add_argument("--from", dest="start", default="2025-01-01")
    ap.add_argument("--to", dest="end", default=None, help="last day (default: today)")
    ap.add_argument("--scale", type=float, default=None, help="price scale for an instrument not in symbols.py")
    ap.add_argument("--pace", type=float, default=1.5, help="seconds between requests (default 1.5)")
    ap.add_argument("--follow", action="store_true", help="keep going: new hours every 15 minutes")
    ap.add_argument("--back-to", dest="back_to", default=None,
                    help="also fetch the days before --from back to this date, newest first, one day per instrument "
                         "between rounds (so --follow keeps the current hours up to date meanwhile)")
    ap.add_argument("--check", action="store_true", help="print each instrument's price to check its scale")
    ap.add_argument("--dry-run", action="store_true", help="no database: write samples to ./md_dryrun")
    a = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

    codes = [x.strip().upper() for x in a.symbols.split(",") if x.strip()]
    for c in codes:
        if c not in DUKASCOPY and a.scale is None:
            ap.error(f"{c}: its price scale isn't known; add it to symbols.py or give --scale")
    pacer = Pacer(a.pace)
    if a.check:
        return check(pacer, codes)

    store = open_store(a.dry_run)
    store.ensure_schema()
    start = date.fromisoformat(a.start)

    partial: dict[tuple[str, date], int] = {}  # the day in progress: its next hour, per instrument
    while True:
        today = datetime.now(timezone.utc).date()
        end = date.fromisoformat(a.end) if a.end else today
        for code in codes:
            scale = DUKASCOPY[code][0] if code in DUKASCOPY else a.scale
            done = store.done_periods(SOURCE, DATASET, code)
            day = start
            while day <= end:
                if day.isoformat() not in done:
                    t0 = time.time()
                    n, nxt = import_day(store, pacer, code, scale, day, partial.get((code, day), 0))
                    if nxt == 24:
                        store.mark_done(SOURCE, DATASET, code, day.isoformat(), n)
                        partial.pop((code, day), None)
                    else:
                        partial[(code, day)] = nxt
                    log.info("%s %s: %d seconds%s in %.0fs", code, day, n, "" if nxt == 24 else f" (hours to {nxt:02d}:00 so far)", time.time() - t0)
                day += timedelta(days=1)
        # older days, newest first: one per instrument per round
        older = 0
        if a.back_to:
            floor = date.fromisoformat(a.back_to)
            for code in codes:
                scale = DUKASCOPY[code][0] if code in DUKASCOPY else a.scale
                done = store.done_periods(SOURCE, DATASET, code)
                day = start - timedelta(days=1)
                while day >= floor and day.isoformat() in done:
                    day -= timedelta(days=1)
                if day < floor:
                    continue
                t0 = time.time()
                n, nxt = import_day(store, pacer, code, scale, day, 0)
                if nxt == 24:
                    store.mark_done(SOURCE, DATASET, code, day.isoformat(), n)
                log.info("%s %s (older): %d seconds in %.0fs", code, day, n, time.time() - t0)
                older += 1
        if older:
            continue          # more older days to do: straight on (the current hours are kept up first)
        if not a.follow:
            break
        time.sleep(900)
    if a.dry_run:
        log.info("dry run counts: %s", store.counts)
    return 0


if __name__ == "__main__":
    sys.exit(main())
