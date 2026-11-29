"""Binance spot 1-second bars, live, into market.bars_1s with source = "binance" (the same table the
history job fills, so history and live join up), with each second's taker buy volume (buy_volume:
what aggressive buyers bought; the rest was sold into bids), the real order flow behind delta and CVD.

One WebSocket carries every symbol's 1-second candle stream (<symbol>@kline_1s); each second's bar is
written once Binance closes it. Bars are written in batches (every few seconds). After a disconnect,
or when the collector starts again, the seconds missed since the last stored bar are fetched from
Binance's 1-second candle history (the public /api/v3/klines) and written too, so there's no gap.
Like Binance's own files, a second without any trade has no bar.

Binance closes a connection after 24 hours: the collector reconnects before that, and after any
drop, waiting a little longer each time.

  python -m pipeline.marketdata.binance_live
  python -m pipeline.marketdata.binance_live --symbols BTCUSDT,ETHUSDT --dry-run --seconds 60
"""
import argparse
import asyncio
import json
import logging
import signal
import sys
import time

import requests
import websockets

from .store import open_store
from .symbols import BINANCE_DEFAULT

log = logging.getLogger("pipeline.marketdata.binance_live")
SOURCE = "binance"
WS = "wss://stream.binance.com:9443/stream?streams="
REST = "https://api.binance.com/api/v3/klines"
FLUSH_SECONDS = 3.0
MAX_BUFFER = 500_000            # bars held while the database is unreachable
RECONNECT_AFTER = 23 * 3600     # before Binance's 24-hour limit
MAX_FILL_S = 7 * 86400          # longest gap filled from Binance (older: the history job's files)


class Collector:
    def __init__(self, store, symbols: list[str]) -> None:
        self.store = store
        self.symbols = symbols
        self.buf: dict[str, list[tuple]] = {s: [] for s in symbols}
        self.last: dict[str, int] = {}      # the last bar written (or queued), per symbol: open time in ms
        self.count = 0
        self.filled = 0
        self.stop = False
        self.gaps: asyncio.Queue | None = None
        self.rest = requests.Session()
        self.rest.headers["User-Agent"] = "tradepilot-marketdata/1.0"

    # ------------------------------------------------------------------ bars
    def add(self, sym: str, t: int, bar: tuple | None) -> None:
        """A closed second (open time t, ms): its bar (open time, open, high, low, close, volume,
        trades), or None for a second without trades (nothing to store, but it isn't a gap)"""
        last = self.last.get(sym)
        if last is not None:
            if t <= last:
                return                # (already have it)
            if t > last + 1000 and self.gaps is not None:
                self.gaps.put_nowait((sym, last + 1000, t - 1000))
        self.last[sym] = t
        if bar is not None:
            self.buf[sym].append(bar)
            self.count += 1

    def fetch_gap(self, sym: str, start: int, end: int) -> list[tuple]:
        """Binance's 1-second bars of a symbol from start to end (open times, ms), seconds with trades
        only (run in a thread: the WebSocket keeps being read meanwhile)"""
        out: list[tuple] = []
        if end - start > MAX_FILL_S * 1000:
            log.warning("%s: %.1f days missed — longer than live fills, left to binance_history", sym, (end - start) / 86_400_000)
            start = end - MAX_FILL_S * 1000
        log.info("%s: filling %d missed seconds", sym, (end - start) // 1000 + 1)
        nxt = start
        while nxt <= end:
            try:
                r = self.rest.get(REST, params={"symbol": sym, "interval": "1s", "startTime": nxt, "endTime": end, "limit": 1000}, timeout=30)
                if r.status_code in (418, 429):
                    wait = int(r.headers.get("Retry-After", "60"))
                    log.warning("Binance rate limit: waiting %ds", wait)
                    time.sleep(wait)
                    continue
                r.raise_for_status()
                rows = r.json()
            except Exception as e:  # noqa: BLE001 (any failure: give up on the rest of this gap, keep collecting)
                log.warning("%s: couldn't fill from %d (%s)", sym, nxt, e)
                return out
            if not rows:
                break
            for k in rows:
                if int(k[8]):
                    out.append((int(k[0]), float(k[1]), float(k[2]), float(k[3]), float(k[4]), float(k[5]), int(k[8]), float(k[9])))
            nxt = int(rows[-1][0]) + 1000
            time.sleep(0.2)
        return out

    def flush(self) -> None:
        for sym, bars in self.buf.items():
            if not bars:
                continue
            batch, self.buf[sym] = bars, []
            try:
                self.store.insert_bars(SOURCE, sym, batch, ver=2)
            except Exception as e:  # noqa: BLE001
                log.error("couldn't write %d %s bars (%s): keeping them for the next try", len(batch), sym, e)
                self.buf[sym] = batch + self.buf[sym]
                if len(self.buf[sym]) > MAX_BUFFER:
                    # too many to hold: drop them and go back to before the first, to be filled from
                    # Binance once the database is back (none was written, so none is written twice)
                    self.last[sym] = self.buf[sym][0][0] - 1000
                    log.error("dropped %d unwritten %s bars from memory; they'll be filled from Binance", len(self.buf[sym]), sym)
                    self.buf[sym] = []

    # ------------------------------------------------------------------ websocket
    async def run(self, seconds: float | None) -> None:
        self.last.update(self.store.last_bar_times(SOURCE, self.symbols))
        url = WS + "/".join(f"{s.lower()}@kline_1s" for s in self.symbols)
        until = time.time() + seconds if seconds else None
        backoff = 1
        self.gaps = asyncio.Queue()
        tasks = [asyncio.create_task(c) for c in (self._flush_loop(), self._report_loop(), self._gap_loop())]
        try:
            while not self.stop and (until is None or time.time() < until):
                try:
                    async with websockets.connect(url, ping_interval=20, ping_timeout=60, max_queue=4096) as ws:
                        log.info("connected: %d symbols", len(self.symbols))
                        backoff = 1
                        opened = time.time()
                        while not self.stop:
                            if until and time.time() >= until:
                                break
                            if time.time() - opened > RECONNECT_AFTER:
                                log.info("reconnecting before Binance's 24-hour limit")
                                break
                            try:
                                msg = await asyncio.wait_for(ws.recv(), timeout=5)
                            except asyncio.TimeoutError:
                                continue
                            d = json.loads(msg).get("data") or {}
                            k = d.get("k")
                            # (a candle is sent while it forms: only the closed second counts, and only one
                            # with trades is stored)
                            if d.get("e") == "kline" and k and k.get("x"):
                                t = int(k["t"])
                                bar = (t, float(k["o"]), float(k["h"]), float(k["l"]), float(k["c"]), float(k["v"]), int(k["n"]), float(k.get("V") or 0)) if int(k.get("n", 0)) else None
                                self.add(d["s"], t, bar)
                except (websockets.ConnectionClosed, OSError, asyncio.TimeoutError) as e:
                    log.warning("connection lost (%s): reconnecting in %ds", e, backoff)
                    await asyncio.sleep(backoff)
                    backoff = min(backoff * 2, 60)
        finally:
            for t in tasks:
                t.cancel()
            self.flush()

    async def _gap_loop(self) -> None:
        while True:
            sym, start, end = await self.gaps.get()
            bars = await asyncio.to_thread(self.fetch_gap, sym, start, end)
            self.buf[sym].extend(bars)
            self.filled += len(bars)

    async def _flush_loop(self) -> None:
        while True:
            await asyncio.sleep(FLUSH_SECONDS)
            self.flush()

    async def _report_loop(self) -> None:
        while True:
            await asyncio.sleep(60)
            log.info("%d bars in the last minute (%d filled from Binance so far)", self.count, self.filled)
            self.count = 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--symbols", default=",".join(BINANCE_DEFAULT))
    ap.add_argument("--seconds", type=float, default=None, help="stop after this long (for a test)")
    ap.add_argument("--dry-run", action="store_true", help="no database: write samples to ./md_dryrun")
    a = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    store = open_store(a.dry_run)
    store.ensure_schema()
    c = Collector(store, [x.strip().upper() for x in a.symbols.split(",") if x.strip()])

    def _stop(*_):
        c.stop = True
    signal.signal(signal.SIGINT, _stop)
    signal.signal(signal.SIGTERM, _stop)
    asyncio.run(c.run(a.seconds))
    log.info("stopped")
    if a.dry_run:
        log.info("dry run counts: %s", store.counts)
    return 0


if __name__ == "__main__":
    sys.exit(main())
