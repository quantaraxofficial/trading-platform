"""Binance spot 1-second bars, from the files Binance publishes (data.binance.vision), into
market.bars_1s with source = "binance".

Whole months come from the monthly file, the current month day by day (a day's file appears the day
after). Each file is checked against Binance's SHA-256 checksum, read straight from memory (nothing
is written to disk) and inserted in large batches. Seconds without a trade (Binance lists every
second) are left out. Done files are recorded in ingest_log, so a rerun only fetches what's missing.

  python -m pipeline.marketdata.binance_history --from 2025-01-01
  python -m pipeline.marketdata.binance_history --symbols BTCUSDT,ETHUSDT --from 2025-06-01 --to 2025-06-30
  python -m pipeline.marketdata.binance_history --from 2025-06-01 --to 2025-06-02 --dry-run
"""
import argparse
import hashlib
import io
import logging
import sys
import time
import zipfile
from datetime import date, datetime, timedelta, timezone

import requests

from .store import open_store
from .symbols import BINANCE_DEFAULT

log = logging.getLogger("pipeline.marketdata.binance_history")
SOURCE, DATASET = "binance", "klines_1s"
BASE = "https://data.binance.vision/data/spot"
BATCH = 250_000


def periods(start: date, end: date, today: date) -> list[tuple[str, str]]:
    """(kind, period) to fetch: whole months before today's month as monthly files, the rest day by day
    (up to yesterday: today's file doesn't exist yet)"""
    out = []
    month_start = today.replace(day=1)
    m = start.replace(day=1)
    while m < month_start and m <= end:
        nxt = (m.replace(day=28) + timedelta(days=4)).replace(day=1)
        # a month only partly wanted is fetched day by day
        if m >= start.replace(day=1) and start <= m and nxt - timedelta(days=1) <= end:
            out.append(("monthly", m.strftime("%Y-%m")))
        else:
            d = max(m, start)
            while d < nxt and d <= end:
                out.append(("daily", d.isoformat()))
                d += timedelta(days=1)
        m = nxt
    d = max(start, month_start)
    while d < today and d <= end:
        out.append(("daily", d.isoformat()))
        d += timedelta(days=1)
    return out


def fetch(s: requests.Session, url: str) -> bytes | None:
    """The file, or None when Binance has none (404: before the pair was listed, or not out yet)"""
    for attempt in range(6):
        try:
            r = s.get(url, timeout=300)
            if r.status_code == 404:
                return None
            if r.status_code == 200:
                return r.content
            log.warning("%s: HTTP %s", url, r.status_code)
        except (requests.ConnectionError, requests.Timeout) as e:
            log.warning("%s: %s", url, e)
        time.sleep(10 * (attempt + 1))
    raise RuntimeError(f"could not download {url}")


def parse_klines(raw: bytes):
    """Rows (ts_ms, open, high, low, close, volume, trades) of a 1s-kline zip, seconds with trades only.
    Binance's files give open times in milliseconds up to 2024 and in microseconds from 2025."""
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        with z.open(z.namelist()[0]) as f:
            for line in io.TextIOWrapper(f, encoding="ascii"):
                p = line.split(",")
                if len(p) < 9 or not p[0][:1].isdigit():
                    continue  # (a header line)
                n = int(p[8])
                if not n:
                    continue
                t = int(p[0])
                if t > 10**14:
                    t //= 1000
                yield (t, float(p[1]), float(p[2]), float(p[3]), float(p[4]), float(p[5]), n, float(p[9]) if len(p) > 9 and p[9].strip() else 0.0)


def import_file(store, s: requests.Session, symbol: str, kind: str, period: str) -> int | None:
    name = f"{symbol}-1s-{period}.zip"
    url = f"{BASE}/{kind}/klines/{symbol}/1s/{name}"
    raw = fetch(s, url)
    if raw is None:
        return None
    check = fetch(s, url + ".CHECKSUM")
    if check:
        want = check.decode().split()[0].lower()
        got = hashlib.sha256(raw).hexdigest()
        if want != got:
            raise RuntimeError(f"{name}: checksum mismatch ({got} != {want})")
    rows, batch = 0, []
    for row in parse_klines(raw):
        batch.append(row)
        if len(batch) >= BATCH:
            store.insert_bars(SOURCE, symbol, batch, ver=2)
            rows += len(batch)
            batch = []
    store.insert_bars(SOURCE, symbol, batch, ver=2)
    return rows + len(batch)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--symbols", default=",".join(BINANCE_DEFAULT))
    ap.add_argument("--from", dest="start", default="2025-01-01")
    ap.add_argument("--to", dest="end", default=None, help="last day (default: yesterday)")
    ap.add_argument("--dry-run", action="store_true", help="no database: write samples to ./md_dryrun")
    a = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

    today = datetime.now(timezone.utc).date()
    start = date.fromisoformat(a.start)
    end = date.fromisoformat(a.end) if a.end else today - timedelta(days=1)
    symbols = [x.strip().upper() for x in a.symbols.split(",") if x.strip()]
    store = open_store(a.dry_run)
    store.ensure_schema()
    s = requests.Session()
    s.headers["User-Agent"] = "tradepilot-marketdata/1.0"

    total = 0
    for symbol in symbols:
        done = store.done_periods(SOURCE, DATASET, symbol)
        for kind, period in periods(start, end, today):
            if period in done:
                continue
            t0 = time.time()
            rows = import_file(store, s, symbol, kind, period)
            if rows is None:
                # no file: before the pair was listed (record it, so it isn't asked again) — unless it's
                # recent enough that Binance may just not have published it yet
                recent = (today - date.fromisoformat(period + ("-01" if kind == "monthly" else ""))).days < 3
                if not recent:
                    store.mark_done(SOURCE, DATASET, symbol, period, 0)
                log.info("%s %s: no file%s", symbol, period, " (not published yet)" if recent else "")
                continue
            store.mark_done(SOURCE, DATASET, symbol, period, rows)
            total += rows
            log.info("%s %s: %d seconds with trades in %.1fs", symbol, period, rows, time.time() - t0)
    log.info("done: %d bars", total)
    if a.dry_run:
        log.info("dry run counts: %s", store.counts)
    return 0


if __name__ == "__main__":
    sys.exit(main())
