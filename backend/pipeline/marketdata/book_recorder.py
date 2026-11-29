"""Binance order books, recorded for the liquidity heatmap's history (market.book_1s): BTCUSDT and
ETHUSDT by default.

Each book is a REST snapshot plus the 100 ms diff stream (<symbol>@depth@100ms), kept in step as
Binance documents it: events at or before the snapshot are dropped, a gap in update ids starts it over.
Every second a column is written: the resting quantity (bids and asks together) in price bins within
±1.5% of the price. The bin is a round step near 1 basis point (BTC $5, ETH $0.2), the same one the
browser's own recorder (src/app/lib/liquidityBook.ts) uses, so history and live line up. The table
keeps 30 days (TTL).

  python -m pipeline.marketdata.book_recorder
  python -m pipeline.marketdata.book_recorder --symbols BTCUSDT --dry-run --seconds 30
"""
import argparse
import asyncio
import json
import logging
import math
import signal
import sys
import time

import requests
import websockets

from .store import open_store

log = logging.getLogger("pipeline.marketdata.book_recorder")
WS = "wss://stream.binance.com:9443/stream?streams="
REST = "https://api.binance.com/api/v3/depth"
RANGE = 0.015
FLUSH_S = 10.0
TTL_DAYS = 30
RECONNECT_AFTER = 23 * 3600


def nice_grain(price: float) -> float:
    """A round price step near 1 basis point: 1, 2 or 5 × 10^n (BTC ~$59k -> 5, ETH ~$1.6k -> 0.2)"""
    raw = price * 1e-4
    p = 10 ** math.floor(math.log10(raw))
    for m in (1, 2, 5, 10):
        if raw <= m * p * 1.5:
            return m * p
    return 10 * p


def schema(db: str) -> list[str]:
    return [
        f"""CREATE TABLE IF NOT EXISTS {db}.book_1s (
            symbol LowCardinality(String),
            ts     DateTime('UTC') CODEC(Delta, ZSTD(3)),
            grain  Float64,
            base   Int32,
            q      Array(Float32) CODEC(ZSTD(5))
        ) ENGINE = ReplacingMergeTree
        PARTITION BY toYYYYMMDD(ts)
        ORDER BY (symbol, ts)
        TTL ts + toIntervalDay({TTL_DAYS})""",
    ]


class Book:
    def __init__(self, sym: str, rest: requests.Session) -> None:
        self.sym, self.rest = sym, rest
        self.bids: dict[float, float] = {}
        self.asks: dict[float, float] = {}
        self.last_id = 0
        self.synced = False
        self.queue: list[dict] = []
        self.grain = 0.0

    def snapshot(self) -> None:
        r = self.rest.get(REST, params={"symbol": self.sym, "limit": 5000}, timeout=30)
        r.raise_for_status()
        s = r.json()
        self.bids = {float(p): float(q) for p, q in s["bids"]}
        self.asks = {float(p): float(q) for p, q in s["asks"]}
        self.last_id = int(s["lastUpdateId"])
        pending, self.queue = self.queue, []
        self.synced = True
        for d in pending:
            if d["u"] > self.last_id:
                self.apply(d)

    def apply(self, d: dict) -> bool:
        """False when the stream skipped an update (the book must be snapshotted again)"""
        if not self.synced:
            self.queue.append(d)
            self.queue = self.queue[-2000:]
            return True
        if d["u"] <= self.last_id:
            return True
        if d["U"] > self.last_id + 1:
            self.synced = False
            self.queue = [d]
            return False
        for p, q in d["b"]:
            p, q = float(p), float(q)
            if q == 0:
                self.bids.pop(p, None)
            else:
                self.bids[p] = q
        for p, q in d["a"]:
            p, q = float(p), float(q)
            if q == 0:
                self.asks.pop(p, None)
            else:
                self.asks[p] = q
        self.last_id = d["u"]
        return True

    def column(self, t: int):
        if not self.synced or not self.bids or not self.asks:
            return None
        mid = (max(self.bids) + min(self.asks)) / 2
        if not self.grain:
            self.grain = nice_grain(mid)
        g = self.grain
        lo, hi = math.floor(mid * (1 - RANGE) / g), math.ceil(mid * (1 + RANGE) / g)
        q = [0.0] * (hi - lo + 1)
        for book in (self.bids, self.asks):
            for p, qt in book.items():
                k = math.floor(p / g) - lo
                if 0 <= k < len(q):
                    q[k] += qt
        # (4 significant digits: smaller and better compressed, far finer than a colour step)
        return (t, g, lo, [float(f"{v:.4g}") if v else 0.0 for v in q])


class Recorder:
    def __init__(self, store, symbols: list[str]) -> None:
        self.store, self.symbols = store, symbols
        self.rest = requests.Session()
        self.books = {s: Book(s, self.rest) for s in symbols}
        self.rows: list[tuple] = []
        self.stop = False

    async def resync(self, book: Book) -> None:
        for attempt in range(10):
            try:
                await asyncio.to_thread(book.snapshot)
                log.info("%s: book in step (update %d)", book.sym, book.last_id)
                return
            except Exception as e:  # noqa: BLE001
                log.warning("%s: snapshot failed (%s), retrying", book.sym, e)
                await asyncio.sleep(min(60, 2 ** attempt))

    async def tick_loop(self) -> None:
        nxt = math.floor(time.time()) + 1
        while not self.stop:
            await asyncio.sleep(max(0, nxt - time.time()))
            for b in self.books.values():
                c = b.column(nxt - 1)
                if c:
                    self.rows.append((b.sym, *c))
            nxt += 1

    async def flush_loop(self, dry: bool) -> None:
        while not self.stop:
            await asyncio.sleep(FLUSH_S)
            self.flush(dry)

    def flush(self, dry: bool) -> None:
        rows, self.rows = self.rows, []
        if not rows:
            return
        if dry:
            log.info("would write %d columns, e.g. %s %d bins", len(rows), rows[-1][0], len(rows[-1][4]))
            return
        try:
            self.store._insert("book_1s", [
                f"{s}\t{t}\t{g!r}\t{base}\t[{','.join(repr(v) for v in q)}]" for s, t, g, base, q in rows
            ], columns="symbol, ts, grain, base, q")
        except Exception as e:  # noqa: BLE001
            log.error("couldn't write %d columns (%s): keeping them", len(rows), e)
            self.rows = (rows + self.rows)[-20000:]

    async def run(self, seconds: float | None, dry: bool) -> None:
        url = WS + "/".join(f"{s.lower()}@depth@100ms" for s in self.symbols)
        until = time.time() + seconds if seconds else None
        tasks = [asyncio.create_task(self.tick_loop()), asyncio.create_task(self.flush_loop(dry))]
        backoff = 1
        try:
            while not self.stop and (until is None or time.time() < until):
                try:
                    async with websockets.connect(url, ping_interval=20, ping_timeout=60, max_queue=8192) as ws:
                        log.info("connected: %s", ", ".join(self.symbols))
                        backoff, opened = 1, time.time()
                        for b in self.books.values():
                            b.synced, b.queue = False, []
                            asyncio.create_task(self.resync(b))
                        while not self.stop and (until is None or time.time() < until) and time.time() - opened < RECONNECT_AFTER:
                            try:
                                msg = await asyncio.wait_for(ws.recv(), timeout=5)
                            except asyncio.TimeoutError:
                                continue
                            d = json.loads(msg).get("data") or {}
                            if d.get("e") != "depthUpdate":
                                continue
                            b = self.books.get(d["s"])
                            if b and not b.apply(d):
                                log.warning("%s: update gap, snapshotting again", b.sym)
                                asyncio.create_task(self.resync(b))
                except (websockets.ConnectionClosed, OSError, asyncio.TimeoutError) as e:
                    log.warning("connection lost (%s): reconnecting in %ds", e, backoff)
                    await asyncio.sleep(backoff)
                    backoff = min(backoff * 2, 60)
        finally:
            for t in tasks:
                t.cancel()
            self.flush(dry)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--symbols", default="BTCUSDT,ETHUSDT")
    ap.add_argument("--seconds", type=float, default=None, help="stop after this long (testing)")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    store = open_store(a.dry_run)
    if not a.dry_run:
        for stmt in schema(store.db):
            store._sql(stmt)
    rec = Recorder(store, [s.strip().upper() for s in a.symbols.split(",") if s.strip()])

    def _stop(*_):
        rec.stop = True
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            signal.signal(sig, _stop)
        except (ValueError, OSError):
            pass
    asyncio.run(rec.run(a.seconds, a.dry_run))
    log.info("stopped")
    return 0


if __name__ == "__main__":
    sys.exit(main())
